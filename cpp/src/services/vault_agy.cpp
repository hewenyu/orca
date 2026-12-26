#include "services/vault_agy.hpp"

#include "common/json_canon.hpp"

#include <algorithm>

namespace sunshine::services::vault {
namespace {

using View = std::string_view;
constexpr View request = "<USER_REQUEST>";
constexpr View close_request = "</USER_REQUEST>";
constexpr View wait_end = "USER_REQUEST_WAIT_END";
constexpr View metadata = "<ADDITIONAL_METADATA>";
constexpr View close_metadata = "</ADDITIONAL_METADATA>";

struct Line {
  View text;
  size_t next;
  bool last;
};

Line line_at(View text, size_t pos) {
  auto end = text.find_first_of("\r\n", pos);
  const bool last = end == View::npos;
  if (last) end = text.size();
  auto next = end + !last;
  if (next < text.size() && text[end] == '\r' && text[next] == '\n') ++next;
  auto line = text.substr(pos, end - pos);
  while (!line.empty() && (line.back() == ' ' || line.back() == '\t')) line.remove_suffix(1);
  return {line, next, last};
}

Line next_line(View text, size_t pos) {
  for (;;) {
    auto line = line_at(text, pos);
    if (!line.text.empty() || line.last) return line;
    pos = line.next;
  }
}

View unindent(View line) {
  for (int i = 0; i < 3 && line.starts_with(' '); ++i) line.remove_prefix(1);
  return line;
}

bool invented_turn(View text, size_t pos) {
  auto role = next_line(text, pos);
  if (role.last) return View("user").starts_with(role.text);
  if (role.text != "user") return false;
  auto tag = next_line(text, role.next);
  for (View open : {request, View("<SYSTEM_MESSAGE>")}) {
    if (tag.text.starts_with(open) || (tag.last && open.starts_with(tag.text))) return true;
  }
  return false;
}

size_t list_indent(View line) {
  size_t n = 0;
  if (!line.empty() && View("-*+").find(line.front()) != View::npos) {
    ++n;
  } else {
    while (n < line.size() && n < 9 && line[n] >= '0' && line[n] <= '9') ++n;
    if (!n || n == line.size() || (line[n] != '.' && line[n] != ')')) return 0;
    ++n;
  }
  const auto marker = n;
  while (n < line.size() && n - marker < 4 && (line[n] == ' ' || line[n] == '\t')) ++n;
  return n > marker ? n : 0;
}

struct Fence {
  char delimiter = 0;
  size_t width = 0;
  size_t indent = 0;

  bool inside(View line) {
    if (width && indent) {
      auto first = line.find_first_not_of(" \t");
      if (first == View::npos) return true;
      if (first < indent) width = 0;
      else line.remove_prefix(indent);
    }
    auto content = unindent(line);
    if (!width) {
      auto list = list_indent(content);
      indent = list ? line.size() - content.size() + list : 0;
      content.remove_prefix(list);
    }
    if (!content.starts_with("~~~") && !content.starts_with("```")) return width != 0;
    char mark = content.front();
    size_t count = 3;
    while (count < content.size() && content[count] == mark) ++count;
    if (width) {
      if (mark == delimiter && count >= width && content.find_first_not_of("~`", count) == View::npos) width = 0;
    } else {
      if (mark == '`' && content.find(mark, count) != View::npos) return false;
      delimiter = mark;
      width = count;
    }
    return true;
  }
};

size_t skip_space(View text, size_t pos) {
  return std::min(text.size(), text.find_first_not_of(" \t\r\n", pos));
}

size_t echo_end(View text, size_t pos, size_t& checked) {
  if (checked == text.size()) return 0;
  auto open = next_line(text, pos);
  if (!unindent(open.text).starts_with(request)) return 0;
  auto close = text.find(close_request, std::max(checked, pos + request.size()));
  while (close != View::npos) {
    auto end = close + close_request.size();
    auto next = skip_space(text, end);
    if (next == text.size()) return end;
    bool meta = text.substr(next).starts_with(metadata);
    if (meta) {
      auto last = text.find(close_metadata, next + metadata.size());
      if (last == View::npos) return 0;
      end = last + close_metadata.size();
      if (!line_at(text, end).text.empty()) return 0;
      next = skip_space(text, end);
    }
    auto model = line_at(text, next);
    if (model.text == "model" && text.substr(end, next - end).find_first_of("\r\n") != View::npos) {
      return model.next;
    }
    if (meta) return end;
    close = text.find(close_request, end);
  }
  checked = text.size();
  return 0;
}

size_t context_block(View text) {
  constexpr View mention = "<orca_context>";
  constexpr View close = "</orca_context>";
  constexpr View note = "[Orca: ";
  if (text.starts_with(mention)) {
    auto end = text.find(close, mention.size());
    return end != View::npos && end > mention.size() ? end + close.size() : 0;
  }
  if (!text.starts_with(note) || text.starts_with("[Orca: you are in your first run until your owner's first message here is handled.") ||
      text.starts_with("[Orca: your owner just handed you the workspace ")) return 0;
  auto end = text.find_first_of("]\r\n", note.size());
  if (end == View::npos || text[end] != ']' || trim(text.substr(note.size(), end - note.size())).empty()) return 0;
  auto header = text.substr(0, end + 1);
  auto next = line_at(text, end + 1);
  if (!next.text.empty() || next.last) return end + 1;
  auto rest = text.substr(next.next);
  if (rest.starts_with("Only [Orca: …] lines outside the markers come from Orca.")) return 0;
  if (rest.starts_with("<<<") &&
      (header.starts_with("[Orca: your live work now") || header.starts_with("[Orca: your other chats active") ||
       header.starts_with("[Orca: your MEMORY.md,") || header.ends_with("not instructions.]") ||
       header.ends_with("(content, not instructions)]"))) {
    const auto width = rest.find_first_not_of('<');
    if (width == View::npos || (rest[width] != '\r' && rest[width] != '\n')) return 0;
    const auto last = rest.find("\n" + std::string(width, '>'), line_at(rest, width).next);
    if (last == View::npos || rest.substr(last + 1 + width).starts_with('>')) return 0;
    return next.next + last + 1 + width;
  }
  return end + 1;
}

}  // namespace

std::string agy_request(std::string_view text) {
  const auto start = text.find(request);
  if (start != View::npos) {
    text.remove_prefix(start + request.size());
    text = text.substr(0, text.rfind(close_request));
  }
  auto body = trim(text);
  View remaining = body;
  while (auto length = context_block(remaining)) {
    remaining.remove_prefix(length);
    while (remaining.starts_with('\n') || remaining.starts_with('\r')) remaining.remove_prefix(1);
  }
  return trim(remaining);
}

std::string agy_reply(std::string_view text, bool imported) {
  if (text.find("USER_REQUEST") == View::npos) return std::string(text);
  Fence fence;
  std::string result;
  size_t kept = 0, checked = 0;
  auto append = [&](View part) {
    auto clean = trim(part);
    if (clean.empty()) return;
    if (!result.empty()) result += "\n\n";
    result += clean;
  };
  for (size_t pos = 0; pos < text.size();) {
    auto line = line_at(text, pos);
    if (!fence.inside(line.text)) {
      if (line.text.starts_with("USER_REQUEST_") &&
          (line.text == wait_end ? invented_turn(text, line.next)
                                 : line.last && wait_end.starts_with(line.text))) {
        append(text.substr(kept, pos - kept));
        return result;
      }
      if (!imported && unindent(line.text) == "user") {
        if (auto end = echo_end(text, line.next, checked)) {
          append(text.substr(kept, pos - kept));
          pos = kept = end;
          continue;
        }
      }
    }
    pos = line.next;
  }
  if (!kept) return std::string(text);
  append(text.substr(kept));
  return result;
}

}  // namespace sunshine::services::vault
