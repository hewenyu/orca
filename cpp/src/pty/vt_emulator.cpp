#include "pty/vt_emulator.hpp"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <sstream>

namespace sunshine::pty {

namespace {

int hex_val(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

std::vector<int> parse_csi_ints(std::string_view s) {
  std::vector<int> vals;
  if (s.empty()) return vals;
  if (s.front() == '?' || s.front() == '>' || s.front() == '!') s.remove_prefix(1);
  size_t i = 0;
  while (i <= s.size()) {
    size_t semi = s.find(';', i);
    std::string_view tok = (semi == std::string_view::npos) ? s.substr(i) : s.substr(i, semi - i);
    if (tok.empty()) {
      vals.push_back(0);
    } else {
      int v = 0;
      for (char c : tok) {
        if (c >= '0' && c <= '9') v = v * 10 + (c - '0');
        else break;
      }
      vals.push_back(v);
    }
    if (semi == std::string_view::npos) break;
    i = semi + 1;
  }
  return vals;
}

std::vector<std::string_view> split_semis(std::string_view s) {
  std::vector<std::string_view> out;
  size_t i = 0;
  while (true) {
    size_t semi = s.find(';', i);
    if (semi == std::string_view::npos) {
      out.push_back(s.substr(i));
      break;
    }
    out.push_back(s.substr(i, semi - i));
    i = semi + 1;
  }
  return out;
}

std::string strip_ansi_simple(std::string_view s) {
  std::string out;
  out.reserve(s.size());
  for (size_t i = 0; i < s.size(); ++i) {
    if (s[i] == '\x1b' && i + 1 < s.size() && s[i + 1] == '[') {
      i += 2;
      while (i < s.size() && !(uint8_t(s[i]) >= 0x40 && uint8_t(s[i]) <= 0x7e)) ++i;
      continue;
    }
    out.push_back(s[i]);
  }
  return out;
}

std::string percent_decode(std::string_view s) {
  std::string out;
  out.reserve(s.size());
  for (size_t i = 0; i < s.size(); ++i) {
    if (s[i] == '%' && i + 2 < s.size()) {
      int hi = hex_val(s[i + 1]), lo = hex_val(s[i + 2]);
      if (hi >= 0 && lo >= 0) {
        out.push_back(static_cast<char>((hi << 4) | lo));
        i += 2;
        continue;
      }
    }
    out.push_back(s[i]);
  }
  return out;
}

size_t utf8_char_count(std::string_view s) {
  size_t n = 0;
  for (unsigned char c : s) {
    if ((c & 0xc0) != 0x80) ++n;
  }
  return n;
}

std::string utf8_prefix_cols(std::string_view s, size_t cols, size_t& byte_off) {
  size_t count = 0;
  size_t i = 0;
  while (i < s.size() && count < cols) {
    unsigned char c = static_cast<unsigned char>(s[i]);
    size_t step = 1;
    if ((c & 0xe0) == 0xc0) step = 2;
    else if ((c & 0xf0) == 0xe0) step = 3;
    else if ((c & 0xf8) == 0xf0) step = 4;
    if (i + step > s.size()) step = s.size() - i;
    i += step;
    ++count;
  }
  byte_off = i;
  return std::string(s.substr(0, i));
}

}  // namespace

std::optional<Rgb> parse_hex_color(std::string_view hex) {
  if (!hex.empty() && hex.front() == '#') hex.remove_prefix(1);
  if (hex.size() == 3) {
    int r = hex_val(hex[0]), g = hex_val(hex[1]), b = hex_val(hex[2]);
    if (r < 0 || g < 0 || b < 0) return std::nullopt;
    return Rgb{uint8_t(r * 17), uint8_t(g * 17), uint8_t(b * 17)};
  }
  if (hex.size() >= 6) {
    int r1 = hex_val(hex[0]), r2 = hex_val(hex[1]);
    int g1 = hex_val(hex[2]), g2 = hex_val(hex[3]);
    int b1 = hex_val(hex[4]), b2 = hex_val(hex[5]);
    if (r1 < 0 || r2 < 0 || g1 < 0 || g2 < 0 || b1 < 0 || b2 < 0) return std::nullopt;
    return Rgb{uint8_t((r1 << 4) | r2), uint8_t((g1 << 4) | g2), uint8_t((b1 << 4) | b2)};
  }
  return std::nullopt;
}

std::optional<Rgb> parse_x11_rgb(std::string_view spec) {
  if (spec.rfind("rgb:", 0) == 0) {
    spec.remove_prefix(4);
    size_t s1 = spec.find('/');
    size_t s2 = (s1 == std::string_view::npos) ? std::string_view::npos : spec.find('/', s1 + 1);
    if (s1 == std::string_view::npos || s2 == std::string_view::npos) return std::nullopt;
    auto parse_comp = [](std::string_view c) -> int {
      if (c.empty() || c.size() > 4) return -1;
      int v = 0;
      for (char ch : c) {
        int hv = hex_val(ch);
        if (hv < 0) return -1;
        v = (v << 4) | hv;
      }
      if (c.size() == 1) return v * 17;
      if (c.size() == 2) return v;
      if (c.size() == 3) return v >> 4;
      return v >> 8;
    };
    int r = parse_comp(spec.substr(0, s1));
    int g = parse_comp(spec.substr(s1 + 1, s2 - s1 - 1));
    int b = parse_comp(spec.substr(s2 + 1));
    if (r < 0 || g < 0 || b < 0) return std::nullopt;
    return Rgb{uint8_t(r), uint8_t(g), uint8_t(b)};
  }
  if (!spec.empty() && spec.front() == '#') return parse_hex_color(spec);
  return std::nullopt;
}

double wcag_relative_luminance(Rgb c) {
  auto lin = [](uint8_t v) {
    double s = double(v) / 255.0;
    return s <= 0.03928 ? s / 12.92 : std::pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

VtEmulator::VtEmulator(int cols, int rows, size_t max_scrollback)
    : cols_(std::max(1, std::min(500, cols))),
      rows_(std::max(1, std::min(500, rows))),
      max_scrollback_(max_scrollback),
      scroll_bottom_(rows_ - 1),
      main_grid_(static_cast<size_t>(rows_)),
      alt_grid_(static_cast<size_t>(rows_)) {}

void VtEmulator::reset_color_overrides() {
  fg_override_.reset();
  bg_override_.reset();
  cursor_override_.reset();
  ansi_overrides_.clear();
}

Rgb VtEmulator::effective_fg(const ViewerColors& vc) const {
  return fg_override_.value_or(vc.foreground);
}

Rgb VtEmulator::effective_bg(const ViewerColors& vc) const {
  return bg_override_.value_or(vc.background);
}

std::optional<Rgb> VtEmulator::effective_cursor(const ViewerColors& vc) const {
  if (cursor_override_) return cursor_override_;
  return vc.cursor;
}

std::optional<Rgb> VtEmulator::effective_ansi(int idx, const ViewerColors& vc) const {
  auto it = ansi_overrides_.find(idx);
  if (it != ansi_overrides_.end()) return it->second;
  if (idx >= 0 && static_cast<size_t>(idx) < vc.ansi.size()) return vc.ansi[static_cast<size_t>(idx)];
  return std::nullopt;
}

std::string VtEmulator::format_osc_rgb(int slot, Rgb rgb) const {
  char buf[48];
  std::snprintf(buf, sizeof(buf), "\x1b]%d;rgb:%02x%02x/%02x%02x/%02x%02x\x1b\\",
                slot, rgb.r, rgb.r, rgb.g, rgb.g, rgb.b, rgb.b);
  return std::string(buf);
}

std::string VtEmulator::format_osc4_rgb(int idx, Rgb rgb) const {
  char buf[64];
  std::snprintf(buf, sizeof(buf), "\x1b]4;%d;rgb:%02x%02x/%02x%02x/%02x%02x\x1b\\",
                idx, rgb.r, rgb.r, rgb.g, rgb.g, rgb.b, rgb.b);
  return std::string(buf);
}

void VtEmulator::resize(int cols, int rows, bool reflow) {
  int nc = std::max(1, std::min(500, cols));
  int nr = std::max(1, std::min(500, rows));
  if (nc == cols_ && nr == rows_) return;

  if (reflow && !alt_screen_ && nc != cols_) {
    // Reconstruct logical lines from scrollback + main_grid and re-wrap to new column count.
    std::vector<std::string> logical;
    auto ingest_line = [&](const Line& ln, bool& prev_wrap) {
      if (prev_wrap && !logical.empty()) {
        logical.back().append(ln.text);
      } else {
        logical.push_back(ln.text);
      }
      prev_wrap = ln.wrapped;
    };
    bool prev_wrap = false;
    for (const auto& ln : scrollback_) ingest_line(ln, prev_wrap);
    for (const auto& ln : main_grid_) ingest_line(ln, prev_wrap);
    while (!logical.empty() && logical.back().empty()) logical.pop_back();

    std::vector<Line> rewrapped;
    for (const auto& l : logical) {
      if (l.empty()) {
        rewrapped.push_back(Line{"", "", false});
        continue;
      }
      std::string_view rem(l);
      while (!rem.empty()) {
        size_t consumed = 0;
        std::string chunk = utf8_prefix_cols(rem, static_cast<size_t>(nc), consumed);
        rem.remove_prefix(consumed);
        rewrapped.push_back(Line{std::move(chunk), "", !rem.empty()});
      }
    }
    scrollback_.clear();
    main_grid_.assign(static_cast<size_t>(nr), Line{});
    if (static_cast<int>(rewrapped.size()) > nr) {
      size_t split = rewrapped.size() - static_cast<size_t>(nr);
      size_t keep_sb = std::min(split, max_scrollback_);
      for (size_t i = split - keep_sb; i < split; ++i) scrollback_.push_back(std::move(rewrapped[i]));
      for (int r = 0; r < nr; ++r) main_grid_[static_cast<size_t>(r)] = std::move(rewrapped[split + static_cast<size_t>(r)]);
      cy_ = nr - 1;
    } else {
      for (size_t r = 0; r < rewrapped.size(); ++r) main_grid_[r] = std::move(rewrapped[r]);
      cy_ = rewrapped.empty() ? 0 : static_cast<int>(rewrapped.size()) - 1;
    }
    cx_ = std::min(nc - 1, static_cast<int>(utf8_char_count(main_grid_[static_cast<size_t>(cy_)].text)));
  } else {
    main_grid_.resize(static_cast<size_t>(nr));
    alt_grid_.resize(static_cast<size_t>(nr));
    cx_ = std::min(cx_, nc - 1);
    cy_ = std::min(cy_, nr - 1);
  }
  cols_ = nc;
  rows_ = nr;
  scroll_top_ = 0;
  scroll_bottom_ = rows_ - 1;
  autowrap_pending_ = false;
}

void VtEmulator::newline() {
  autowrap_pending_ = false;
  auto& g = active_grid();
  if (cy_ == scroll_bottom_) {
    if (!alt_screen_ && scroll_top_ == 0) {
      scrollback_.push_back(std::move(g[0]));
      while (scrollback_.size() > max_scrollback_) scrollback_.pop_front();
    }
    for (int r = scroll_top_; r < scroll_bottom_; ++r) {
      g[static_cast<size_t>(r)] = std::move(g[static_cast<size_t>(r + 1)]);
    }
    g[static_cast<size_t>(scroll_bottom_)] = Line{};
  } else if (cy_ + 1 < rows_) {
    ++cy_;
  }
}

void VtEmulator::put_char(char c) {
  auto& g = active_grid();
  if (autowrap_pending_) {
    g[static_cast<size_t>(cy_)].wrapped = true;
    cx_ = 0;
    newline();
  }
  auto& ln = g[static_cast<size_t>(cy_)];
  // Append or replace ASCII/UTF-8 byte at cx_.
  unsigned char ub = static_cast<unsigned char>(c);
  if (ub >= 0x80) {
    // Multi-byte UTF-8 continuation bytes append without advancing column.
    ln.text.push_back(c);
    if ((ub & 0xc0) != 0x80) {
      if (cx_ + 1 >= cols_) autowrap_pending_ = true;
      else ++cx_;
    }
    return;
  }
  size_t col_count = utf8_char_count(ln.text);
  if (static_cast<size_t>(cx_) >= col_count) {
    while (col_count < static_cast<size_t>(cx_)) {
      ln.text.push_back(' ');
      ++col_count;
    }
    ln.text.push_back(c);
  } else {
    // Overwrite byte at column cx_.
    size_t cur_col = 0;
    size_t idx = 0;
    while (idx < ln.text.size() && cur_col < static_cast<size_t>(cx_)) {
      unsigned char ch = static_cast<unsigned char>(ln.text[idx]);
      size_t step = (ch >= 0xf0) ? 4 : (ch >= 0xe0) ? 3 : (ch >= 0xc0) ? 2 : 1;
      idx += std::min(step, ln.text.size() - idx);
      ++cur_col;
    }
    if (idx < ln.text.size()) {
      unsigned char ch = static_cast<unsigned char>(ln.text[idx]);
      size_t step = (ch >= 0xf0) ? 4 : (ch >= 0xe0) ? 3 : (ch >= 0xc0) ? 2 : 1;
      ln.text.replace(idx, std::min(step, ln.text.size() - idx), 1, c);
    }
  }
  if (cx_ + 1 >= cols_) autowrap_pending_ = true;
  else ++cx_;
}

void VtEmulator::handle_csi(std::string_view params, char final_ch, const ViewerColors& vc, VtIngestResult& out) {
  bool priv = !params.empty() && params.front() == '?';
  bool bang = !params.empty() && params.front() == '!';
  auto vals = parse_csi_ints(params);
  auto arg = [&](size_t i, int def) {
    return (i < vals.size() && vals[i] > 0) ? vals[i] : def;
  };
  auto& g = active_grid();

  // CSI ? 996 n : Color scheme DSR query.
  if (priv && final_ch == 'n' && !vals.empty() && vals[0] == 996) {
    double lbg = wcag_relative_luminance(effective_bg(vc));
    double lfg = wcag_relative_luminance(effective_fg(vc));
    out.query_replies.append(lbg < lfg ? "\x1b[?997;1n" : "\x1b[?997;2n");
    return;
  }
  // DECSTR soft reset (!p) clears color overrides.
  if (bang && final_ch == 'p') {
    reset_color_overrides();
    cur_sgr_.clear();
    origin_mode_ = false;
    scroll_top_ = 0;
    scroll_bottom_ = rows_ - 1;
    return;
  }

  switch (final_ch) {
    case 'A': cy_ = std::max(scroll_top_, cy_ - arg(0, 1)); autowrap_pending_ = false; break;
    case 'B': cy_ = std::min(scroll_bottom_, cy_ + arg(0, 1)); autowrap_pending_ = false; break;
    case 'C': cx_ = std::min(cols_ - 1, cx_ + arg(0, 1)); autowrap_pending_ = false; break;
    case 'D': cx_ = std::max(0, cx_ - arg(0, 1)); autowrap_pending_ = false; break;
    case 'G': cx_ = std::max(0, std::min(cols_ - 1, arg(0, 1) - 1)); autowrap_pending_ = false; break;
    case 'H':
    case 'f': {
      int r = arg(0, 1) - 1;
      int c = arg(1, 1) - 1;
      if (origin_mode_) r += scroll_top_;
      cy_ = std::max(0, std::min(rows_ - 1, r));
      cx_ = std::max(0, std::min(cols_ - 1, c));
      autowrap_pending_ = false;
      break;
    }
    case 'J': {
      int mode = vals.empty() ? 0 : vals[0];
      if (mode == 2 || mode == 3) {
        if (mode == 3 && !alt_screen_) scrollback_.clear();
        for (auto& ln : g) ln = Line{};
      } else if (mode == 0) {
        g[static_cast<size_t>(cy_)].text.clear();
        for (int r = cy_ + 1; r < rows_; ++r) g[static_cast<size_t>(r)] = Line{};
      } else if (mode == 1) {
        for (int r = 0; r < cy_; ++r) g[static_cast<size_t>(r)] = Line{};
      }
      break;
    }
    case 'K': {
      int mode = vals.empty() ? 0 : vals[0];
      auto& ln = g[static_cast<size_t>(cy_)];
      if (mode == 2) {
        ln.text.clear();
        ln.wrapped = false;
      } else if (mode == 0) {
        size_t b = 0;
        ln.text = utf8_prefix_cols(ln.text, static_cast<size_t>(cx_), b);
        ln.wrapped = false;
      } else if (mode == 1) {
        size_t b = 0;
        (void)utf8_prefix_cols(ln.text, static_cast<size_t>(cx_), b);
        ln.text = std::string(static_cast<size_t>(cx_), ' ') + (b < ln.text.size() ? ln.text.substr(b) : "");
      }
      break;
    }
    case 'r': {
      int top = arg(0, 1) - 1;
      int bot = arg(1, rows_) - 1;
      if (top >= 0 && bot < rows_ && top < bot) {
        scroll_top_ = top;
        scroll_bottom_ = bot;
        cx_ = 0;
        cy_ = origin_mode_ ? scroll_top_ : 0;
      }
      break;
    }
    case 's': saved_cx_ = cx_; saved_cy_ = cy_; break;
    case 'u': cx_ = std::min(cols_ - 1, saved_cx_); cy_ = std::min(rows_ - 1, saved_cy_); break;
    case 'm': {
      if (params.empty() || params == "0") cur_sgr_.clear();
      else cur_sgr_ = "\x1b[" + std::string(params) + "m";
      break;
    }
    case 'h':
    case 'l': {
      bool enable = (final_ch == 'h');
      if (priv) {
        for (int m : vals) {
          if (m == 1049 || m == 1047 || m == 47) {
            if (enable && !alt_screen_) {
              saved_cx_ = cx_;
              saved_cy_ = cy_;
              alt_screen_ = true;
              for (auto& ln : alt_grid_) ln = Line{};
              cx_ = 0;
              cy_ = 0;
            } else if (!enable && alt_screen_) {
              alt_screen_ = false;
              cx_ = std::min(cols_ - 1, saved_cx_);
              cy_ = std::min(rows_ - 1, saved_cy_);
            }
          } else if (m == 6) {
            origin_mode_ = enable;
          }
        }
      }
      break;
    }
    default:
      break;
  }
}

void VtEmulator::handle_osc(std::string_view body, const ViewerColors& vc, VtIngestResult& out) {
  auto parts = split_semis(body);
  if (parts.empty()) return;
  int code = std::atoi(std::string(parts[0]).c_str());

  // Window title
  if ((code == 0 || code == 2) && parts.size() >= 2) {
    title_ = std::string(body.substr(parts[0].size() + 1));
    out.new_title = title_;
    return;
  }
  // OSC 7 cwd: file://host/path
  if (code == 7 && parts.size() >= 2) {
    std::string_view uri = body.substr(parts[0].size() + 1);
    if (uri.rfind("file://", 0) == 0) {
      size_t slash = uri.find('/', 7);
      if (slash != std::string_view::npos) {
        cwd_ = percent_decode(uri.substr(slash));
        out.new_cwd = cwd_;
      }
    }
    return;
  }
  // OSC 4;idx;spec...
  if (code == 4 && parts.size() >= 3) {
    for (size_t i = 1; i + 1 < parts.size(); i += 2) {
      int idx = std::atoi(std::string(parts[i]).c_str());
      std::string_view spec = parts[i + 1];
      if (idx < 0 || idx > 255) continue;
      if (spec == "?") {
        if (auto c = effective_ansi(idx, vc)) {
          out.query_replies.append(format_osc4_rgb(idx, *c));
        }
      } else if (auto c = parse_x11_rgb(spec)) {
        ansi_overrides_[idx] = *c;
      }
    }
    return;
  }
  // OSC 10 / 11 / 12 (supports stacked 10;?;?;?)
  if (code == 10 || code == 11 || code == 12) {
    for (size_t i = 1; i < parts.size(); ++i) {
      int slot = code + static_cast<int>(i - 1);
      if (slot > 12) break;
      std::string_view spec = parts[i];
      if (spec == "?") {
        if (slot == 10) out.query_replies.append(format_osc_rgb(10, effective_fg(vc)));
        else if (slot == 11) out.query_replies.append(format_osc_rgb(11, effective_bg(vc)));
        else if (slot == 12) {
          if (auto cc = effective_cursor(vc)) out.query_replies.append(format_osc_rgb(12, *cc));
        }
      } else if (auto c = parse_x11_rgb(spec)) {
        if (slot == 10) fg_override_ = *c;
        else if (slot == 11) bg_override_ = *c;
        else if (slot == 12) cursor_override_ = *c;
      }
    }
    return;
  }
  // Resets: 104, 110, 111, 112
  if (code == 104) {
    if (parts.size() == 1 || parts[1].empty()) ansi_overrides_.clear();
    else {
      for (size_t i = 1; i < parts.size(); ++i) ansi_overrides_.erase(std::atoi(std::string(parts[i]).c_str()));
    }
    return;
  }
  if (code == 110) { fg_override_.reset(); return; }
  if (code == 111) { bg_override_.reset(); return; }
  if (code == 112) { cursor_override_.reset(); return; }

  // OSC 7501 Program Status protocol
  if (code == 7501 && parts.size() >= 2) {
    std::string_view arg = body.substr(parts[0].size() + 1);
    if (arg == "?") {
      osc7501_answered_ = true;
      out.program_status_probed = true;
      out.query_replies.append("\x1b]7501;ok;v=1\x1b\\");
      return;
    }
    Osc7501Status st;
    st.seen = true;
    for (auto kv : split_semis(arg)) {
      size_t eq = kv.find('=');
      if (eq == std::string_view::npos) continue;
      auto k = kv.substr(0, eq);
      auto v = kv.substr(eq + 1);
      if (k == "state") st.state = std::string(v);
      else if (k == "msg") st.message = percent_decode(v);
      else if (k == "blocked") st.blocked_kind = std::string(v);
      else if (k == "progress") st.progress = std::atoi(std::string(v).c_str());
    }
    out.program_status = std::move(st);
  }
}

VtIngestResult VtEmulator::feed(std::string_view raw_bytes, const ViewerColors& viewer_colors) {
  VtIngestResult out;
  raw_tail_.append(raw_bytes);
  constexpr size_t kMaxRawTail = 256 * 1024;
  if (raw_tail_.size() > kMaxRawTail) {
    raw_tail_.erase(0, raw_tail_.size() - kMaxRawTail);
  }

  for (unsigned char ub : raw_bytes) {
    char c = static_cast<char>(ub);
    switch (state_) {
      case State::Ground:
        if (ub == 0x1b) {
          state_ = State::Esc;
          seq_buf_.clear();
        } else if (c == '\r') {
          cx_ = 0;
          autowrap_pending_ = false;
        } else if (c == '\n') {
          newline();
        } else if (c == '\b') {
          if (cx_ > 0) --cx_;
          autowrap_pending_ = false;
        } else if (c == '\t') {
          int next_tab = ((cx_ / 8) + 1) * 8;
          cx_ = std::min(cols_ - 1, next_tab);
          autowrap_pending_ = false;
        } else if (ub >= 0x20 || ub == 0x7f) {
          if (ub != 0x7f) put_char(c);
        }
        break;
      case State::Esc:
        if (c == '[') {
          state_ = State::Csi;
          seq_buf_.clear();
        } else if (c == ']') {
          state_ = State::Osc;
          seq_buf_.clear();
        } else if (c == 'P') {
          state_ = State::Dcs;
          seq_buf_.clear();
        } else if (c == 'c') {
          // RIS full reset
          reset_color_overrides();
          cur_sgr_.clear();
          cx_ = cy_ = 0;
          alt_screen_ = false;
          origin_mode_ = false;
          autowrap_pending_ = false;
          scroll_top_ = 0;
          scroll_bottom_ = rows_ - 1;
          for (auto& ln : main_grid_) ln = Line{};
          state_ = State::Ground;
        } else if (c == '7') {
          saved_cx_ = cx_; saved_cy_ = cy_; state_ = State::Ground;
        } else if (c == '8') {
          cx_ = std::min(cols_ - 1, saved_cx_);
          cy_ = std::min(rows_ - 1, saved_cy_);
          state_ = State::Ground;
        } else if (c == 'D') {
          newline(); state_ = State::Ground;
        } else if (c == 'M') {
          if (cy_ > scroll_top_) --cy_;
          state_ = State::Ground;
        } else {
          state_ = State::Ground;
        }
        break;
      case State::Csi:
        if (ub >= 0x40 && ub <= 0x7e) {
          handle_csi(seq_buf_, c, viewer_colors, out);
          seq_buf_.clear();
          state_ = State::Ground;
        } else if (seq_buf_.size() < 256) {
          seq_buf_.push_back(c);
        } else {
          seq_buf_.clear();
          state_ = State::Ground;
        }
        break;
      case State::Osc:
        if (ub == 0x07) {
          handle_osc(seq_buf_, viewer_colors, out);
          seq_buf_.clear();
          state_ = State::Ground;
        } else if (ub == 0x1b) {
          state_ = State::OscEsc;
        } else if (seq_buf_.size() < 8192) {
          seq_buf_.push_back(c);
        } else {
          seq_buf_.clear();
          state_ = State::Ground;
        }
        break;
      case State::OscEsc:
        if (c == '\\') {
          handle_osc(seq_buf_, viewer_colors, out);
          seq_buf_.clear();
          state_ = State::Ground;
        } else {
          seq_buf_.clear();
          state_ = State::Esc;
        }
        break;
      case State::Dcs:
        if (ub == 0x1b) state_ = State::DcsEsc;
        break;
      case State::DcsEsc:
        state_ = (c == '\\') ? State::Ground : State::Dcs;
        break;
    }
  }

  switch (state_) {
    case State::Esc: esc_tail_ = "\x1b"; break;
    case State::Csi: esc_tail_ = "\x1b[" + seq_buf_; break;
    case State::Osc: esc_tail_ = "\x1b]" + seq_buf_; break;
    case State::OscEsc: esc_tail_ = "\x1b]" + seq_buf_ + "\x1b"; break;
    default: esc_tail_.clear(); break;
  }
  return out;
}

std::string VtEmulator::serialize_snapshot(int max_scrollback_rows) const {
  std::string out;
  out.reserve(4096);
  out.append("\x1b[0m\x1b[2J\x1b[H");
  if (!alt_screen_) {
    size_t sb_take = std::min(scrollback_.size(), static_cast<size_t>(std::max(0, max_scrollback_rows)));
    size_t sb_start = scrollback_.size() - sb_take;
    for (size_t i = sb_start; i < scrollback_.size(); ++i) {
      out.append(scrollback_[i].text);
      if (!scrollback_[i].wrapped) out.append("\r\n");
    }
  }
  const auto& g = active_grid();
  int last_non_empty = cy_;
  for (int r = rows_ - 1; r >= 0; --r) {
    if (!g[static_cast<size_t>(r)].text.empty()) {
      last_non_empty = std::max(last_non_empty, r);
      break;
    }
  }
  for (int r = 0; r <= last_non_empty; ++r) {
    out.append(g[static_cast<size_t>(r)].text);
    if (r < last_non_empty && !g[static_cast<size_t>(r)].wrapped) out.append("\r\n");
  }
  if (scroll_top_ > 0 || scroll_bottom_ < rows_ - 1) {
    char bm[32];
    std::snprintf(bm, sizeof(bm), "\x1b[%d;%dr", scroll_top_ + 1, scroll_bottom_ + 1);
    out.append(bm);
  }
  if (origin_mode_) out.append("\x1b[?6h");
  char cur[32];
  std::snprintf(cur, sizeof(cur), "\x1b[%d;%dH", cy_ + 1, cx_ + 1);
  out.append(cur);
  if (!cur_sgr_.empty()) out.append(cur_sgr_);
  return out;
}

std::vector<std::string> VtEmulator::tail_lines(size_t count, bool screen_only) const {
  std::vector<std::string> all;
  if (!screen_only && !alt_screen_) {
    for (const auto& ln : scrollback_) all.push_back(strip_ansi_simple(ln.text));
  }
  const auto& g = active_grid();
  for (const auto& ln : g) all.push_back(strip_ansi_simple(ln.text));
  while (!all.empty() && all.back().empty()) all.pop_back();
  if (count > 0 && all.size() > count) {
    all.erase(all.begin(), all.begin() + static_cast<ptrdiff_t>(all.size() - count));
  }
  return all;
}

}  // namespace sunshine::pty
