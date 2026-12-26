#include "agents/agent_session_service.hpp"

#include "common/fs_atomic.hpp"
#include "common/utf_hash.hpp"
#include "common/uuid.hpp"

#include <algorithm>
#include <cctype>

namespace sunshine::agents {
namespace {

bool identifier(const std::string& value) {
  return !value.empty() && value.size() <= 160 && value != "." && value != ".." &&
         std::all_of(value.begin(), value.end(), [](unsigned char c) {
           return std::isalnum(c) || c == '-' || c == '_' || c == '.' || c == ':';
         });
}

json execution_options(const SessionMeta& turn) {
  json options{{"model", turn.model}, {"effort", turn.effort}};
  if (turn.provider != "antigravity") options["interactionMode"] = turn.planning ? "plan" : "default";
  return options;
}

bool capture_options(SessionMeta& turn, const json& params) {
  if (string_field(params, "optionsAgent", turn.provider) != turn.provider) return false;
  json options = params.value("options", json::object());
  if (!options.is_object()) return false;
  for (auto key : {"effort", "model"}) {
    if (params.contains(key)) options[key] = params.at(key);
  }
  if (params.contains("mode") && params["mode"] != turn.mode) {
    if (params["mode"] != "plan") return false;
    options["interactionMode"] = "plan";
  }
  const auto& target = params.value("targetSelection", json::object());
  if (target.contains("permissionMode") && target["permissionMode"] != turn.mode) return false;
  if (target.contains("options") || params.contains("selection")) {
    turn.model.clear();
    turn.effort.clear();
    options = target.contains("options") ? target["options"] : params["selection"];
  }
  if (!options.is_object()) return false;
  for (const auto& [key, item] : options.items()) {
    if (!item.is_string()) return false;
    const auto& value = item.get_ref<const std::string&>();
    if (value.size() > 512 || value.starts_with('-') ||
        std::any_of(value.begin(), value.end(), [](unsigned char c) { return std::iscntrl(c); })) return false;
    if (key == "model") turn.model = value;
    else if (key == "effort") turn.effort = value;
    else if (key == "interactionMode" && turn.provider != "antigravity" &&
             (value == "plan" || value == "default")) turn.planning = value == "plan";
    else if (key != "permissionMode" || value != turn.mode) return false;
  }
  return true;
}

json message(const std::string& text) {
  return {{"kind", "message"}, {"role", "user"},
          {"blocks", json::array({json{{"type", "text"}, {"text", trim_end(text)}}})}};
}

}  // namespace

json AgentSessionService::validate_message(const json& body, bool compact) {
  if (string_field(body, "kind") != "message" || string_field(body, "role") != "user" ||
      !body.contains("blocks") || !body["blocks"].is_array()) {
    return failure("invalid_params", "Expected a user message with content blocks");
  }
  constexpr size_t max_bytes = 256 * 1024;
  if (compact) {
    if (string_field(body.at("command"), "instructions").size() > max_bytes) {
      return failure("invalid_params", "Shorten the compaction instructions to 256 KiB or less.");
    }
    return nullptr;
  }
  const auto& blocks = body.at("blocks");
  if (blocks.empty() || blocks.size() > 64) return failure("invalid_params", "Expected 1 to 64 message blocks.");
  if (blocks.dump().size() > max_bytes) {
    return failure("invalid_params", "Message exceeds 256 KiB. Shorten it or split it into smaller messages.");
  }
  if (!body.contains("skills")) return nullptr;
  const auto& skills = body.at("skills");
  if (!skills.is_array() || skills.empty() || skills.size() > 16) {
    return failure("invalid_params", "Expected 1 to 16 selected skills.");
  }
  for (const auto& skill : skills) {
    auto name = string_field(skill, "name");
    auto path = string_field(skill, "path");
    if (skill.size() != 2 || name.empty() || path.empty() ||
        utf8_to_utf16(name).size() > 512 || utf8_to_utf16(path).size() > 4096) {
      return failure("invalid_params", "A selected skill needs a valid name and path.");
    }
  }
  return nullptr;
}

bool AgentSessionService::ensure_running(const SessionMeta& meta, std::string& err, bool* signed_out) {
  const auto& sid = meta.session_id;
  if (!fs::is_directory(meta.cwd)) {
    err = "Chat working directory no longer exists";
    return false;
  }
  if (meta.provider == "codex") return codex_.running(sid) || codex_.start_session(meta, err, chat_environment(launch_policy()));
  if (meta.provider == "claude") {
    bool missing_login = false;
    if (claude_.running(sid) || claude_.start_session(meta, err, missing_login, chat_environment(launch_policy()))) return true;
    if (!missing_login || !signed_out) return false;
    err.clear();
    return claude_.start_session(meta, err, *signed_out, chat_environment(launch_policy()));
  }
  if (meta.provider == "antigravity") return agy_.running(sid) || agy_.start_session(meta, meta.system_prompt, err, chat_environment(launch_policy()));
  err = "Unsupported chat provider";
  return false;
}

void AgentSessionService::stop_session(const SessionMeta& meta) {
  if (meta.provider == "codex") codex_.stop_session(meta.session_id);
  if (meta.provider == "claude") claude_.stop_session(meta.session_id);
  if (meta.provider == "antigravity") agy_.stop_session(meta.session_id);
  auto& state = gate(meta.session_id);
  state.partial_answers.erase(meta.session_id);
  state.overrides.erase(meta.session_id);
}

json AgentSessionService::create_session(const json& p) {
  const bool structured = p.contains("envelope");
  SessionMeta m;
  m.session_id = string_field(p, "sessionId", generate_uuid_v4());
  m.tab_id = string_field(p, "tabId", generate_uuid_v4());
  if (!identifier(m.session_id) || !identifier(m.tab_id)) {
    return failure("invalid_params", "Invalid session or tab ID");
  }
  m.provider = string_field(p, "agent", string_field(p, "provider", "claude"));
  if (m.provider == "agy") m.provider = "antigravity";
  if (m.provider == "claude-code") m.provider = "claude";
  if (m.provider != "antigravity" && m.provider != "codex" && m.provider != "claude") {
    return failure("unsupported", "Only antigravity, codex, and claude are supported");
  }
  if (journal_.get_session(m.session_id)) return failure("agent_session_conflict", "Session already exists");
  auto selector = string_field(p, "worktree", string_field(p, "worktreeId"));
  if (!selector.empty()) {
    auto worktree = catalog_.find_worktree(selector);
    if (!worktree) return failure("not_found", "Workspace not found");
    m.cwd = string_field(*worktree, "path");
    m.worktree_id = string_field(*worktree, "id");
  } else if (!structured) {
    m.cwd = string_field(p, "cwd", fs::home_dir());
  }
  if (!fs::is_directory(m.cwd)) return failure("invalid_params", "A valid working directory is required");
  m.title = string_field(p, "title", m.provider + " chat");
  auto choices = p.value("options", json::object());
  if (!choices.is_object()) return failure("invalid_params", "Invalid chat options");
  m.mode = string_field(choices, "permissionMode", string_field(p, "mode", "ask"));
  auto interaction = string_field(choices, "interactionMode", "default");
  if (m.mode == "plan" && !choices.contains("permissionMode")) {
    m.mode = "ask";
    interaction = "plan";
  }
  if (interaction != "default" && (interaction != "plan" || m.provider == "antigravity")) {
    return failure("invalid_params", "Unsupported interaction mode");
  }
  m.planning = interaction == "plan";
  if (!valid_mode(m.provider, m.mode)) return failure("invalid_params", "Unsupported permission mode");
  m.model = string_field(choices, "model", string_field(p, "model"));
  m.effort = string_field(choices, "effort", string_field(p, "effort"));
  m.system_prompt = string_field(p, "systemPrompt");
  m.created_at = m.updated_at = now_epoch_ms();
  if (p.contains("resumeFrom")) return failure("unsupported", "Importing an external conversation is unavailable");
  json fork = nullptr;
  int64_t source_epoch = 0;
  if (p.contains("forkFrom")) {
    auto source = string_field(p["forkFrom"], "sessionId");
    auto through = string_field(p["forkFrom"], "throughItemId");
    auto parent = journal_.get_session(source);
    if (!parent || parent->provider != m.provider || parent->cwd != m.cwd ||
        parent->worktree_id != m.worktree_id || parent->session_id == m.session_id) {
      return failure("unsupported", "Fork requires the same agent and workspace");
    }
    if (active(*parent)) return failure("agent_session_conflict", "Wait for the source chat to finish");
    auto row = journal_.get_item(source, through);
    if (!row.contains("sequence") || row["sequence"] <= journal_.context_floor(source)) {
      return failure("not_found", "Source message is unavailable in this conversation");
    }
    auto original = m.provider == "antigravity" ? source : journal_.original_source(source, row.at("sequence"));
    if (source != original) {
      source = original;
      parent = journal_.get_session(source);
      auto saved = journal_.get_item(source, through);
      if (!parent || parent->provider != m.provider || active(*parent) || parent->cwd != m.cwd || parent->worktree_id != m.worktree_id ||
          !saved.contains("body") || saved["body"] != row["body"] || saved["sequence"] <= journal_.context_floor(source)) {
        return failure("agent_session_conflict", "The original reply is unavailable");
      }
      row = std::move(saved);
    }
    auto scope = string_field(row.value("turnScope", json::object()), "turnItemId");
    auto turn = journal_.get_item(source, scope).value("body", json::object());
    if (turn.value("state", "") != "completed" ||
        string_field(row.value("body", json::object()), "role") != "assistant") {
      return failure("invalid_params", "Choose an assistant response from a completed turn");
    }
    source_epoch = parent->epoch;
    if (m.provider == "codex") {
      auto thread = string_field(parent->resume_cursor, "threadId");
      auto last = string_field(turn, "providerTurnId");
      if (thread.empty() || last.empty()) return failure("invalid_params", "Missing Codex checkpoint");
      m.resume_cursor = {{"forkThreadId", thread}, {"lastTurnId", last}};
    } else {
      m.resume_cursor = journal_.checkpoint_cursor(*parent, row.at("sequence"));
      if (m.resume_cursor.empty()) return failure("invalid_params", "The reply has no usable checkpoint");
    }
    m.mode = parent->mode;
    m.planning = parent->planning;
    m.model = parent->model;
    m.effort = parent->effort;
    m.system_prompt = parent->system_prompt;
    fork = {{"kind", "status"}, {"text", "Forked from " + parent->title}, {"presentation", "forked-from"},
            {"forkedFrom", {{"sessionId", source}, {"throughItemId", through}, {"agent", parent->provider},
                            {"worktreeId", parent->worktree_id}, {"title", parent->title}}}};
  }
  auto first = p.value("firstMessage", json::object());
  if (!string_field(p, "prompt").empty()) {
    first = {{"clientMessageId", generate_uuid_v4()}, {"body", message(string_field(p, "prompt"))}};
  }
  if (!first.is_object() || (p.contains("firstMessage") &&
      (!identifier(string_field(first, "clientMessageId")) || !first.contains("body")))) {
    return failure("invalid_params", "Invalid first message");
  }
  if (!first.empty()) {
    if (auto error = validate_message(first.at("body")); !error.is_null()) return error;
  }
  if (!journal_.upsert_session(m)) return failure("storage_error", "Cannot create chat");
  auto rollback = [&](json error) {
    stop_session(m);
    journal_.delete_session(m.session_id);
    return error;
  };
  bool started = !structured || !fork.is_null();
  std::string err;
  if (started && !ensure_running(m, err)) return rollback(failure("agent_session_owner_restart_failed", err));
  if (!fork.is_null()) {
    const auto& origin = fork.at("forkedFrom");
    if (!journal_.copy_history(origin.at("sessionId"), m.session_id, origin.at("throughItemId"), source_epoch)) {
      return rollback(failure("agent_session_conflict", "Source chat changed while forking"));
    }
    journal_.append_item(m.session_id, "fork_" + generate_uuid_v4(), fork);
  }
  json value{{"sessionId", m.session_id}, {"tabId", m.tab_id}};
  if (!first.empty()) {
    first["sessionId"] = m.session_id;
    auto result = send_message(first);
    if (result.contains("error")) return rollback(result);
    value["firstMessage"] = result.at("value");
    started = true;
  }
  if (!m.worktree_id.empty()) {
    tabs_.upsert_tab(m.worktree_id, {{"id", m.tab_id}, {"tabId", m.tab_id}, {"type", "agent-session"},
                                    {"agent", m.provider}, {"sessionId", m.session_id}, {"title", m.title}});
  }
  json result{{"ok", true}, {"value", value}, {"session", session_info(m)}, {"sessionId", m.session_id},
              {"tabId", m.tab_id}, {"started", started}, {"startError", nullptr}};
  if (started && !first.empty()) result["requestId"] = first.at("clientMessageId");
  return result;
}

json AgentSessionService::send_message(const json& p, bool from_queue, bool compact) {
  auto sid = string_field(p, "sessionId");
  auto meta = journal_.get_session(sid);
  if (!meta) return failure("not_found", "Agent session not found");
  auto id = string_field(p, "clientOperationId", string_field(p, "clientMessageId", generate_uuid_v4()));
  if (!identifier(id)) return failure("invalid_params", "Invalid client message ID");
  auto previous = journal_.request_status(id, sid);
  if ((!previous.is_null() && !(from_queue && previous["state"] == "queued")) ||
      journal_.get_item(sid, id).contains("itemId")) {
    return failure("agent_session_operation_conflict", "Message is already recorded");
  }
  json body = p.value("body", json(nullptr));
  if (!compact && body.is_null() && p.contains("text")) {
    auto command = trim_end(string_field(p, "text"));
    std::transform(command.begin(), command.end(), command.begin(), [](unsigned char c) { return std::tolower(c); });
    if (command == "/clear" || (command == "/new" && meta->provider != "claude")) {
      return failure("agent_unavailable", "Cannot send /clear as chat text. Clear the conversation in Sunshine.");
    }
    compact = command == "/compact" && string_field(p, "priority") != "now" && meta->provider != "antigravity";
  }
  if (compact) {
    auto instructions = string_field(p, "instructions");
    body = message(instructions.empty() ? "/compact" : "/compact " + instructions);
    body["command"] = {{"name", "compact"}};
    if (!instructions.empty()) body["command"]["instructions"] = instructions;
  } else if (body.contains("command")) {
    if (!from_queue || string_field(body["command"], "name") != "compact") {
      return failure("invalid_params", "Use the conversation command operation");
    }
    compact = true;
  }
  if (body.is_null() || body.is_string()) body = message(string_field(p, "text", string_field(p, "body")));
  if (auto error = validate_message(body, compact); !error.is_null()) return error;
  if (p.contains("targetSelection") && string_field(p["targetSelection"], "agent") != meta->provider) {
    return failure("unsupported", "Switching agents for an existing conversation is unavailable");
  }
  auto turn = *meta;
  if (!capture_options(turn, p)) {
    return failure("agent_session_operation_invalid", "Invalid message options. Change permissions on the chat itself.");
  }
  auto selected = execution_options(turn);
  std::vector<std::string> segments;
  bool has_text = false;
  size_t image_count = 0;
  json images = json::array();
  uint64_t image_bytes = 0;
  for (const auto& block : body.at("blocks")) {
    auto type = string_field(block, "type");
    if (type == "text") {
      auto part = string_field(block, "text");
      has_text = has_text || !trim(part).empty();
      if (meta->provider == "claude") segments.push_back(std::move(part));
    } else if (type == "image-ref") {
      auto path = string_field(block, "path");
      auto image = attachments_.read({{"sessionId", sid}, {"path", path}});
      auto mime = string_field(image, "mimeType");
      if (!mime.starts_with("image/")) return failure("invalid_params", "The attached image is missing or unsupported");
      image_bytes += image.at("size").get<uint64_t>();
      if (++image_count > AttachmentStore::kMaxImagesPerSession || image_bytes > AttachmentStore::kMaxTotalImageBytes) {
        return failure("invalid_params", "Too many attached images");
      }
      if (meta->provider == "codex") continue;
      if (meta->provider == "claude") {
        images.push_back({{"type", "image"}, {"source", {{"type", "base64"}, {"media_type", mime}, {"data", image["content"]}}}});
      } else {
        images.push_back({{"type", "image"}, {"mimeType", mime}, {"size", image.at("size")}});
        images.back()["data"] = std::move(image.at("content"));
      }
    } else {
      return failure("unsupported", "Unsupported chat content block");
    }
  }
  if (!has_text && !image_count) return failure("invalid_params", "Cannot send an empty message");
  if (meta->provider == "claude" &&
      std::any_of(segments.begin(), segments.end(), ClaudeStreamAdapter::is_blocked_slash_command)) {
    return failure("blocked_command", "Cannot send /clear, /reset, or /new");
  }
  bool busy = active(*meta);
  bool queue = string_field(p, "delivery") == "queue-if-active" ||
               (!p.contains("envelope") && string_field(p, "priority") != "now");
  if (!from_queue && queue && (busy || !journal_.list_queued_messages(sid).empty())) {
    json card{{"id", id}, {"body", body}, {"executionOptions", selected}};
    if (p.contains("targetSelection")) card["targetAgent"] = turn.provider;
    auto queued = journal_.enqueue_message(sid, card);
    if (queued.contains("error")) return queued;
    if (!busy) schedule(sid);
    return {{"ok", true}, {"sessionId", sid}, {"requestId", id}, {"accepted", true},
            {"dispatchedLive", false}, {"value", {{"clientMessageId", id}, {"queued", queued}}}};
  }
  if (busy && (compact || meta->state != "working")) {
    return failure("agent_session_conflict", "Chat cannot accept steering. Queue the message instead.");
  }
  auto& overrides = gate(sid).overrides;
  auto defaults = execution_options(*meta);
  auto it = overrides.find(sid);
  const bool changed = (it == overrides.end() ? defaults : it->second) != selected;
  if (busy && changed) {
    return failure("agent_session_operation_invalid", "Wait for the current turn to finish before changing message settings.");
  }
  const bool codex = meta->provider == "codex";
  if (changed && !codex) stop_session(*meta);
  std::string err;
  bool signed_out = false;
  if (!ensure_running(codex ? *meta : turn, err, &signed_out)) {
    if (!signed_out) return failure("agent_session_owner_restart_failed", err);
    auto refusal = journal_.return_signed_out(*meta, id, body, err, from_queue);
    if (refusal.contains("error")) return refusal;
    return {{"ok", true}, {"accepted", false}, {"sessionId", sid}, {"requestId", id},
            {"dispatchedLive", false}, {"value", {{"clientMessageId", id}, {"submission", refusal}}}};
  }
  if (busy && codex && !codex_.await_steerable_turn(sid)) {
    return failure("agent_session_operation_invalid", "The active Codex turn is unavailable. Queue the message instead.");
  }
  if (selected == defaults) overrides.erase(sid);
  else overrides[sid] = selected;
  auto through = meta->resume_cursor.value("portableThrough", int64_t{0});
  if (through) {
    auto history = journal_.portable_history(*meta, through);
    if (history.empty()) return failure("storage_error", "Could not load the retained conversation");
    images.insert(images.begin(), json{{"type", "text"}, {"text", std::move(history)}});
  }
  json submission;
  bool sent;
  if (meta->provider == "antigravity") {
    sent = agy_.send_prompt(sid, std::move(images), id, body, busy, submission, err);
  } else if (codex) {
    submission = journal_.begin_turn(sid, id, body, busy);
    sent = compact ? codex_.compact(sid, err) : codex_.send_turn(turn, body, id, busy, err);
  } else {
    sent = claude_.send_prompt(sid, segments, images, id, body, busy, submission, err);
  }
  if (!sent) {
    if (!submission.is_null()) {
      if (busy) journal_.reject_request(sid, id, err);
      else journal_.finish_turn(sid, "failure", err);
    }
    return failure("agent_session_operation_invalid", err);
  }
  if (through) {
    auto notice = journal_.consume_history(sid, through)
        ? "Antigravity received the retained conversation as text in a fresh session."
        : "The retained conversation was sent but its receipt could not be saved.";
    journal_.append_item(sid, "history_" + id, {{"kind", "status"}, {"text", notice}});
  }
  return {{"ok", true}, {"accepted", true}, {"dispatchedLive", true}, {"sessionId", sid},
          {"requestId", id}, {"dispatchError", nullptr},
          {"value", {{"clientMessageId", id}, {"submission", submission}}}};
}

bool AgentSessionService::deliver_chat_mail(const std::string& sid, const json& mail) {
  auto body = message(string_field(mail, "body"));
  body["from"] = mail.value("from", json::object());
  body["subject"] = string_field(mail, "subject");
  bool handled;
  auto result = dispatch_rpc("agentSession.send", {{"sessionId", sid}, {"body", body},
                                                    {"delivery", "queue-if-active"}}, handled);
  return handled && result.value("accepted", false);
}

}  // namespace sunshine::agents
