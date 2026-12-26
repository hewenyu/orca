#include "agents/agy_steering.hpp"

#include "agents/agy_acp_adapter.hpp"
#include "common/utf_hash.hpp"
#include "common/uuid.hpp"

#include <algorithm>
#include <utility>

namespace sunshine::agents {

void AgyReadPoint::sent() {
  if (phase_ != Phase::none) return;
  if (!open_ && text_) phase_ = Phase::reached;
  else phase_ = generating_ && !quiet_ ? Phase::held : Phase::next;
}

void AgyReadPoint::clear() {
  phase_ = Phase::none;
}

void AgyReadPoint::output() {
  output_ = open_ = true;
  if (phase_ == Phase::next) {
    phase_ = Phase::reached;
    text_ = false;
  }
}

void AgyReadPoint::interactive(const std::string& call) {
  if (call.empty() || seen_.insert(call).second) output();
}

void AgyReadPoint::observe(const json& update) {
  auto kind = string_field(update, "sessionUpdate");
  if (kind == "usage_update") {
    if (!output_) return;
    output_ = open_ = generating_ = false;
    quiet_ = true;
    prior_.insert(calls_.begin(), calls_.end());
    calls_.clear();
    if (phase_ == Phase::held) phase_ = Phase::next;
    return;
  }
  if (kind == "tool_call" || kind == "tool_call_update") {
    auto id = string_field(update, "toolCallId");
    if (id.empty()) return;
    const bool start = kind == "tool_call";
    const bool fresh = !seen_.contains(id);
    output_ = output_ || start || calls_.contains(id);
    auto status = string_field(update, "status");
    if (status == "completed" || status == "failed") {
      seen_.erase(id);
      prior_.erase(id);
      if ((calls_.erase(id) || start) && calls_.empty()) generating_ = true;
    } else if (start) {
      seen_.insert(id);
      if (!prior_.contains(id)) calls_.insert(id);
      const bool last_step = phase_ == Phase::held && fresh && generating_;
      generating_ = false;
      if (last_step) {
        phase_ = Phase::next;
        open_ = true;
        return;
      }
    }
    if (start && fresh) output();
    return;
  }
  if (kind == "plan" || (kind == "plan_update" && !update.value("entries", json::array()).empty())) {
    output();
    return;
  }
  const bool message = kind == "agent_message_chunk" || kind == "agent_message";
  if (!message && kind != "agent_thought_chunk") return;
  const auto content = update.find("content");
  if (content == update.end() ||
      (string_field(*content, "type") == "text" && trim(string_field(*content, "text")).empty())) return;
  if (message) {
    auto id = string_field(update, "messageId");
    // agy 1.6.4 can stream two numbered replies without a usage_update between them.
    if (id.starts_with("step-") && message_.starts_with("step-") && id != message_ && phase_ == Phase::held) {
      phase_ = Phase::next;
    }
    message_ = std::move(id);
  }
  output();
  generating_ = true;
  quiet_ = false;
  text_ = message;
}

void AgyAcpAdapter::LiveAgy::append_text(std::vector<AgyNotices::Part> parts) {
  for (auto& part : parts) {
    auto& stream = messages[part.id];
    if (stream.row.empty()) {
      stream.row = "agy_" + generate_uuid_v4();
    } else if (!stream.open && !part.snapshot) {
      auto previous = journal.get_item(session_id, stream.row);
      if (previous.contains("body")) {
        auto& blocks = previous.at("body").at("blocks");
        part.text.insert(0, string_field(blocks.at(0), "text"));
      }
    }
    if (!stream.open) {
      stream.open = true;
      open_messages.push_back(part.id);
    }
    if (part.snapshot) {
      flush(stream.row, part.text);
      flush_messages();
    } else {
      delta(stream.row, part.text);
    }
  }
}

void AgyAcpAdapter::LiveAgy::flush_messages() {
  for (const auto& id : open_messages) {
    auto& stream = messages.at(id);
    flush(stream.row);
    stream.open = false;
  }
  open_messages.clear();
  messages.erase("");
}

std::string AgyAcpAdapter::LiveAgy::finish_output(bool cancelled) {
  auto notice = notices.finish(cancelled, slot, acp_session_id);
  append_text(std::move(notice.parts));
  flush_messages();
  messages.clear();
  return notice.error;
}

void AgyAcpAdapter::LiveAgy::advance() {
  if (!held || steers.empty() || cancelling || !point.reached()) return;
  auto error = finish_output(false);
  if (!error.empty()) {
    journal.append_item(session_id, "status_" + generate_uuid_v4(),
                        {{"kind", "status"}, {"tone", "error"}, {"text", error}});
  }
  journal.settle_steers(session_id, true, error.empty() ? "success" : "failure", error);
  prompt_id = steers.back().rpc;
  held = std::move(steers.back().answer);
  steers.clear();
  point.clear();
}

void AgyAcpAdapter::LiveAgy::answer(const json& frame) {
  if (!prompt_id || !frame.contains("id")) return;
  if (frame["id"] == prompt_id) {
    if (held) return;
    held = frame;
    if (cancelling && !steers.empty() && !steers.back().answer) {
      process.send({{"jsonrpc", "2.0"}, {"method", "session/cancel"}, {"params", {{"sessionId", acp_session_id}}}});
    }
  } else {
    auto it = std::find_if(steers.begin(), steers.end(), [&](const auto& p) { return p.rpc == frame["id"]; });
    if (it == steers.end() || it->answer) return;
    if (frame.contains("error") && !point.reached() && !cancelling) {
      journal.reject_request(session_id, it->request, provider_error(frame.at("error")));
      steers.erase(it);
      if (steers.empty()) point.clear();
    } else {
      it->answer = frame;
    }
  }
  if (!held) return;
  auto reason = string_field(held->value("result", json::object()), "stopReason");
  if (reason == "end_turn" && !held->contains("error")) advance();
  if (!held) return;
  if (!steers.empty() && !steers.back().answer && (reason == "end_turn" || cancelling)) return;
  auto answer = !steers.empty() && steers.back().answer ? std::move(*steers.back().answer) : std::move(*held);
  reason = string_field(answer.value("result", json::object()), "stopReason");
  const bool cancelled = reason == "cancelled" || reason == "canceled" || cancelling;
  const auto notice = finish_output(cancelled);
  tool_items.clear();
  held.reset();
  steers.clear();
  point = {};
  prompt_id = 0;
  if (cancelled) finish("cancellation");
  else if (answer.contains("error")) finish("failure", provider_error(answer.at("error")));
  else if (!notice.empty()) finish("failure", notice);
  else if (reason == "end_turn") finish("success");
  else finish("failure", reason.empty() ? "agy returned no stop reason" : "agy stopped: " + reason);
}

}  // namespace sunshine::agents
