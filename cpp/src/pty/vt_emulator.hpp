#pragma once

#include "common/json_canon.hpp"

#include <array>
#include <cstdint>
#include <deque>
#include <map>
#include <optional>
#include <string>
#include <vector>

namespace sunshine::pty {

struct Rgb {
  uint8_t r = 0, g = 0, b = 0;
};

struct ViewerColors {
  Rgb foreground{240, 240, 240};
  Rgb background{40, 44, 52};
  std::optional<Rgb> cursor;
  std::vector<Rgb> ansi;  // up to 256 entries
  bool dark = true;
  bool configured = false;
};

struct Osc7501Status {
  bool seen = false;
  std::string state;  // working, waiting, done, idle, error
  std::string message;
  std::string blocked_kind;  // permission, question, auth
  int progress = -1;
};

struct VtIngestResult {
  std::string query_replies;         // Bytes to write straight back to PTY master fd
  std::optional<std::string> new_cwd;
  std::optional<std::string> new_title;
  std::optional<Osc7501Status> program_status;
  bool program_status_probed = false;
};

// Lightweight headless VT100/xterm emulator supporting scrollback ring, soft-wrap reflow,
// OSC 4/10/11/12 & CSI ?996n color queries, OSC 7 cwd tracking, OSC 7501 status,
// and absolute-cursor serialization matching Sunshine replay requirements.
class VtEmulator {
 public:
  VtEmulator(int cols = 120, int rows = 36, size_t max_scrollback = 5000);

  void resize(int cols, int rows, bool reflow = true);
  VtIngestResult feed(std::string_view raw_bytes, const ViewerColors& viewer_colors);

  std::string serialize_snapshot(int max_scrollback_rows = 2000) const;
  std::vector<std::string> tail_lines(size_t count, bool screen_only = false) const;

  int cols() const { return cols_; }
  int rows() const { return rows_; }
  bool alternate_screen() const { return alt_screen_; }
  bool osc7501_answered() const { return osc7501_answered_; }
  const std::string& cwd() const { return cwd_; }
  const std::string& title() const { return title_; }
  size_t scrollback_size() const { return scrollback_.size(); }
  std::string pending_escape_tail() const { return esc_tail_; }

 private:
  struct Line {
    std::string text;
    std::string raw_sgr;
    bool wrapped = false;
  };

  void reset_color_overrides();
  void newline();
  void put_char(char c);
  void handle_csi(std::string_view params, char final_ch, const ViewerColors& vc, VtIngestResult& out);
  void handle_osc(std::string_view body, const ViewerColors& vc, VtIngestResult& out);
  std::string format_osc_rgb(int slot, Rgb rgb) const;
  std::string format_osc4_rgb(int idx, Rgb rgb) const;
  Rgb effective_fg(const ViewerColors& vc) const;
  Rgb effective_bg(const ViewerColors& vc) const;
  std::optional<Rgb> effective_cursor(const ViewerColors& vc) const;
  std::optional<Rgb> effective_ansi(int idx, const ViewerColors& vc) const;
  std::vector<Line>& active_grid() { return alt_screen_ ? alt_grid_ : main_grid_; }
  const std::vector<Line>& active_grid() const { return alt_screen_ ? alt_grid_ : main_grid_; }

  int cols_;
  int rows_;
  size_t max_scrollback_;
  int cx_ = 0;
  int cy_ = 0;
  int saved_cx_ = 0;
  int saved_cy_ = 0;
  int scroll_top_ = 0;
  int scroll_bottom_ = 0;
  bool alt_screen_ = false;
  bool origin_mode_ = false;
  bool autowrap_pending_ = false;
  bool osc7501_answered_ = false;
  std::string cur_sgr_;
  std::string raw_tail_;  // recent raw ANSI tail for lossless color/attribute replay

  std::deque<Line> scrollback_;
  std::vector<Line> main_grid_;
  std::vector<Line> alt_grid_;

  enum class State { Ground, Esc, Csi, Osc, OscEsc, Dcs, DcsEsc };
  State state_ = State::Ground;
  std::string seq_buf_;
  std::string esc_tail_;
  std::string cwd_;
  std::string title_;

  std::optional<Rgb> fg_override_;
  std::optional<Rgb> bg_override_;
  std::optional<Rgb> cursor_override_;
  std::map<int, Rgb> ansi_overrides_;
};

std::optional<Rgb> parse_hex_color(std::string_view hex);
std::optional<Rgb> parse_x11_rgb(std::string_view spec);
double wcag_relative_luminance(Rgb c);

}  // namespace sunshine::pty
