#include "agents/agy_notice.hpp"

#include "agents/harness_process.hpp"
#include "common/utf_hash.hpp"

#include <regex>
#include <string_view>
#include <utility>

namespace sunshine::agents {
namespace {

constexpr std::string_view warning = "⚠ ";

std::string_view framed_notice(std::string_view text) {
  if (text.starts_with("\r\n")) text.remove_prefix(2);
  else if (text.starts_with('\n')) text.remove_prefix(1);
  else return {};
  if (!text.starts_with(warning) || !text.ends_with('\n')) return {};
  text.remove_suffix(1);
  if (text.ends_with('\r')) text.remove_suffix(1);
  if (text.ends_with('\n') || text.ends_with('\r')) return {};
  return text;
}

bool blank_line(std::string_view text) {
  auto start = text.find('\n');
  while (start != std::string_view::npos) {
    auto next = text.find_first_not_of(" \t", start + 1);
    if (next == std::string_view::npos) break;
    if (text[next] == '\n' || text.substr(next).starts_with("\r\n")) return true;
    start = text.find('\n', next);
  }
  return false;
}

bool gateway_failure(std::string_view text) {
  if (text.empty() || blank_line(text)) return false;
  text.remove_prefix(warning.size());
  if (text == "File Not Found" || text == "There was a network issue connecting to the server, please try again.") return true;
  static const std::regex prefix(
      R"(^(?:(?:CANCELLED|UNKNOWN|INVALID_ARGUMENT|DEADLINE_EXCEEDED|NOT_FOUND|ALREADY_EXISTS|)"
      R"(PERMISSION_DENIED|RESOURCE_EXHAUSTED|FAILED_PRECONDITION|ABORTED|OUT_OF_RANGE|UNIMPLEMENTED|)"
      R"(INTERNAL|UNAVAILABLE|DATA_LOSS|UNAUTHENTICATED) \(code (?:[45]\d{2}|[1-9]|1[0-6])\)(?::(?: |$|)"
      R"(\r?\n)|$)|(?:agent executor error|failed to construct executor|request failed \(code [45]\d{2}\)|)"
      R"(request failed with status [45]\d{2}):(?: |$|\r?\n)|)"
      R"(request failed with empty body \(code [45]\d{2}\)$))");
  return std::regex_search(text.begin(), text.end(), prefix);
}

bool quota_or_verification(const std::string& text) {
  if (!text.starts_with("⚠") || text.find('\n') != std::string::npos || text.size() > 8192) return false;
  auto length = utf8_to_utf16(text).size();
  if (length > 2048) return false;
  if (length <= 256 && text.ends_with("Verification Required")) {
    auto mark = std::string_view(text).substr(0, text.size() - std::string_view("Verification Required").size());
    if (mark.ends_with(' ') || mark.ends_with('\t')) {
      auto icon = trim_end(mark);
      if (icon == "⚠" || icon == "⚠️" || icon == "⚠︎") return true;
    }
  }
  static const std::regex quota(
      R"(^⚠ (?:(?:Individual|Third-party|Weekly) quota reached|(?:5-hour|)"
      R"(Weekly) (?:third-party )?(?:(?:usage|quota) )?limit reached|(?:Third-party (?:usage|quota)|Usage|)"
      R"(Quota) limit reached|You have exhausted your (?:quota|capacity) on this model|)"
      R"(Your organization's prepaid balance is insufficient|)"
      R"(Your AI credits balance is too low to continue)\b)");
  return std::regex_search(text, quota);
}

bool is_failure(const std::string& text, bool keyed) {
  const auto framed = framed_notice(text);
  if (framed.empty() && keyed) return false;
  if (gateway_failure(framed)) return true;
  if (framed.find("Corrupted thought signature") != std::string_view::npos) {
    static const std::regex invalid(R"(\b(?:INVALID_ARGUMENT|code 400|Error 400)\b)");
    if (std::regex_search(framed.begin(), framed.end(), invalid)) return true;
  }
  const auto notice = trim(keyed ? framed : std::string_view(text));
  if (quota_or_verification(notice)) return true;
  if (keyed) return false;
  if (notice == "API key not valid. Please pass a valid API key." ||
      notice.starts_with("Agent connection was lost and could not be re-established: Failed to rebuild agent: ")) return true;
  return notice.find('\n') == std::string::npos &&
         (notice.starts_with("⚠ agent executor error: ") || notice.starts_with("⚠ failed to construct executor: ") ||
          notice.starts_with("Agent execution error: failed to create Gemini client: "));
}

}  // namespace

std::vector<AgyNotices::Part> AgyNotices::take_text() {
  seen_.merge(pending_ids_);
  pending_ids_.clear();
  std::vector<Part> parts;
  for (auto& item : pending_) parts.push_back({std::move(item.id), std::move(item.text)});
  pending_.clear();
  return parts;
}

std::vector<AgyNotices::Part> AgyNotices::accept(const json& update) {
  auto type = string_field(update, "sessionUpdate");
  const bool chunk = type == "agent_message_chunk";
  const bool thought = type == "agent_thought_chunk";
  const bool message = chunk || type == "agent_message";
  const auto id = message || thought ? string_field(update, "messageId") : "";
  const bool keyed = !id.empty();
  auto content = update.find("content");
  const bool textual = content != update.end() && string_field(*content, "type") == "text";
  auto text = content == update.end() ? "" : string_field(*content, "text");
  const bool inline_text = open_line_ && !text.starts_with('\n') && !text.starts_with("\r\n") && !text.ends_with('\n');
  if (chunk && textual && !inline_text && !seen_.contains(id) && !pending_ids_.contains(id)) {
    const bool known = is_failure(text, keyed);
    if (known || (id.starts_with("step-") && !framed_notice(text).empty())) {
      if (keyed) pending_ids_.insert(id);
      pending_.push_back({id, text, known});
      return {};
    }
  }
  const bool model_output = type == "tool_call" || type == "plan" || pending_ids_.contains(id) ||
                            ((message || thought) && (!textual || !trim(text).empty()));
  auto output = model_output && !pending_.empty() ? take_text() : std::vector<Part>{};
  if (keyed) seen_.insert(id);
  if (message) {
    if (!text.empty()) {
      open_line_ = !text.ends_with('\n');
      output.push_back({id, std::move(text), !chunk});
    }
  } else if (thought || type == "usage_update" || type == "tool_call" || type == "tool_call_update" ||
             type == "plan" || type == "user_message_chunk") {
    open_line_ = false;
  }
  return output;
}

AgyNotices::Ending AgyNotices::finish(bool cancelled, const std::string& slot, const std::string& session) {
  Ending result;
  for (auto& item : pending_) {
    if (!cancelled && agy_step_failed(slot, session, item.id).value_or(item.known)) result.error = trim(item.text);
    else result.parts.push_back({std::move(item.id), std::move(item.text)});
  }
  *this = {};
  return result;
}

}  // namespace sunshine::agents
