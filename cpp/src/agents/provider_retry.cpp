#include "agents/provider_retry.hpp"

#include "agents/harness_process.hpp"
#include "common/utf_hash.hpp"

#include <algorithm>
#include <charconv>
#include <cmath>
#include <string_view>
#include <utility>

namespace sunshine::agents {
namespace {

struct Retry {
  std::string error, message;
  int64_t status = 0, attempt = 0, maximum = 0, at = 0;
  bool overloaded = false, disconnected = false;
};

int64_t count(const json& object, const std::string& field) {
  auto it = object.find(field);
  if (it == object.end() || !it->is_number()) return 0;
  auto n = it->get<double>();
  return n > 0 && n <= 9007199254740991. && std::trunc(n) == n ? static_cast<int64_t>(n) : 0;
}

std::string clean(std::string_view text) {
  constexpr std::u16string_view spaces =
      u" \t\n\v\f\r\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a"
      u"\u2028\u2029\u202f\u205f\u3000\ufeff";
  std::string out;
  bool space = false;
  size_t offset = 0;
  for (auto unit : utf8_to_utf16(text)) {
    if (unit >= 0xdc00 && unit <= 0xdfff) continue;
    auto start = offset++;
    while (offset < text.size() && (static_cast<unsigned char>(text[offset]) & 0xc0) == 0x80) ++offset;
    if (spaces.find(unit) != spaces.npos) space = !out.empty();
    else {
      if (space) out += ' ';
      out.append(text, start, offset - start);
      space = false;
    }
  }
  return out;
}

std::string clipped(std::string text) {
  size_t units = 0, end = 0;
  for (size_t i = 0; i < text.size(); ++i) {
    auto ch = static_cast<unsigned char>(text[i]);
    if ((ch & 0xc0) == 0x80) continue;
    if (units < 280) end = i;
    units += ch >= 0xf0 ? 2 : 1;
    if (units > 280) {
      if (end && text[end - 1] == ' ') --end;
      return text.substr(0, end) + "…";
    }
  }
  return text;
}

std::string explanation(const Retry& r) {
  if (!r.message.empty()) return clipped(r.message);
  switch (r.status) {
    case 0: return clipped(r.error);
    case 429: return "429 Too Many Requests";
    case 500: return "500 Internal Server Error";
    case 502: return "502 Bad Gateway";
    case 503: return "503 Service Unavailable";
    case 504: return "504 Gateway Timeout";
    case 529: return "529 Overloaded";
    default: return r.error.empty() ? "HTTP " + std::to_string(r.status)
                                    : clipped(std::to_string(r.status) + " " + r.error);
  }
}

bool mentions_limit(std::string_view text) {
  constexpr std::string_view word = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_";
  for (auto pos = text.find("429"); pos != text.npos; pos = text.find("429", pos + 3)) {
    if ((!pos || word.find(text[pos - 1]) == word.npos) &&
        (pos + 3 == text.size() || word.find(text[pos + 3]) == word.npos)) return true;
  }
  return false;
}

std::string lower(std::string value) {
  for (char& c : value) if (c >= 'A' && c <= 'Z') c += 'a' - 'A';
  return value;
}

json activity(const Retry& r) {
  auto code = lower(r.error);
  std::replace(code.begin(), code.end(), '-', '_');
  auto raw = explanation(r);
  json retry;
  std::string label;
  if (r.status == 429 || code == "rate_limit" || code == "rate_limit_exceeded" ||
      code == "ratelimitexceeded" || code == "too_many_requests" || code == "toomanyrequests" ||
      (!r.status && mentions_limit(r.message.empty() ? raw : r.message))) {
    retry["kind"] = "rate_limited";
    label = "Rate limited";
  } else if (r.status == 503 || r.status == 529 ||
             (!r.status && (r.overloaded || code == "overloaded" || code == "serveroverloaded"))) {
    retry["kind"] = "server_error";
    label = "Server busy";
  } else if (!r.status && r.disconnected) {
    retry["kind"] = "connection_error";
    label = "Connection problem";
  } else {
    retry["kind"] = "temporary_error";
    if (r.status) retry["httpStatus"] = r.status;
    label = "Temporary error";
  }
  label += " · retrying";
  if (r.attempt) {
    retry["attempt"] = r.attempt;
    if (r.maximum >= r.attempt) {
      retry["maxAttempts"] = r.maximum;
      label += " (" + std::to_string(r.attempt) + "/" + std::to_string(r.maximum) + ")";
    }
  }
  if (retry.contains("httpStatus")) label += " (HTTP " + std::to_string(r.status) + ")";
  if (!raw.empty()) retry["rawMessage"] = std::move(raw);
  if (r.at) retry["retryAt"] = r.at;
  return {{"text", label}, {"retry", std::move(retry)}};
}

void attempts(std::string_view message, Retry& r) {
  if (!message.starts_with("reconnecting... ") && !message.starts_with("reconnecting… ")) return;
  message.remove_prefix(message.find(' ') + 1);
  int64_t attempt = 0, maximum = 0;
  auto end = message.data() + message.size();
  auto [p, ec] = std::from_chars(message.data(), end, attempt);
  if (ec != std::errc{} || attempt <= 0) return;
  if (p != end && *p == ' ') ++p;
  if (p == end || *p++ != '/') return;
  if (p != end && *p == ' ') ++p;
  auto [q, error] = std::from_chars(p, end, maximum);
  if (error != std::errc{} || q != end || maximum < attempt || maximum > 9007199254740991LL) return;
  r.attempt = attempt;
  r.maximum = maximum;
}

}  // namespace

json claude_retry_activity(const json& frame, int64_t observed_at) {
  Retry r;
  r.status = count(frame, "error_status");
  r.error = clean(string_field(frame, "error"));
  r.message = clean(string_field(frame, "error_message"));
  if (r.message.empty()) r.message = clean(string_field(frame, "message"));
  r.disconnected = frame.contains("error_status") && frame["error_status"].is_null();
  r.attempt = count(frame, "attempt");
  r.maximum = count(frame, "max_retries");
  auto delay = frame.find("retry_delay_ms");
  if (delay != frame.end() && delay->is_number()) {
    auto ms = delay->get<double>();
    if (ms > 0 && ms <= 9007199254740991. - observed_at) r.at = observed_at + std::llround(ms);
  }
  return activity(r);
}

json codex_retry_activity(const json& error) {
  Retry r;
  auto info = error.find("codexErrorInfo");
  if (info != error.end() && info->is_object() && !info->empty()) {
    r.error = clean(info->begin().key());
    r.status = count(info->begin().value(), "httpStatusCode");
  } else {
    r.error = clean(string_field(error, "codexErrorInfo"));
  }
  auto message = clean(string_field(error, "message"));
  attempts(lower(message), r);
  auto details = string_field(error, "additionalDetails");
  r.message = clean(details);
  if (r.message.empty() && !r.status) r.message = std::move(message);
  r.overloaded = details == "Selected model is at capacity. Please try a different model." ||
      details == "Policy-restricted capacity is unavailable. Please try again later." ||
      details == "We’re currently experiencing high demand, which may cause temporary errors." ||
      details == "We're currently experiencing high demand, which may cause temporary errors.";
  r.disconnected = details.starts_with("Connection failed:") ||
      details.starts_with("stream disconnected before completion: IO error:") ||
      details.starts_with("stream disconnected before completion: Transport error: network error:") ||
      details == "stream disconnected before completion: stream closed before response.completed" ||
      details == "stream disconnected before completion: idle timeout waiting for SSE" ||
      details == "stream disconnected before completion: idle timeout waiting for websocket" ||
      details == "stream disconnected before completion: idle timeout sending websocket request" ||
      details == "stream disconnected before completion: websocket closed";
  return activity(r);
}

}  // namespace sunshine::agents
