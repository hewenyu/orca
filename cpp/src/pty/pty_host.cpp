#include "pty/pty_host.hpp"

#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "common/log.hpp"
#include "common/process.hpp"
#include "common/uuid.hpp"
#include "crypto/crypto.hpp"
#include "net/ndjson_unix.hpp"
#include "pty/vt_emulator.hpp"
#include "pty/program_status.hpp"
#include "pty/prompt_receipts.hpp"
#include "pty/codex_activity.hpp"
#include "agents/launch_environment.hpp"

#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <sys/ioctl.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>
#if defined(__APPLE__)
#include <libproc.h>
#include <util.h>
#else
#include <pty.h>
#endif

#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <map>
#include <memory>
#include <mutex>
#include <set>
#include <thread>
#include <vector>

namespace sunshine::pty {

std::string pty_daemon_dir(const std::string& profile_dir) {
  return fs::join_path(profile_dir, "daemon");
}
std::string pty_socket_path(const std::string& profile_dir) {
  return fs::join_path(pty_daemon_dir(profile_dir), "pty.sock");
}
std::string pty_pid_path(const std::string& profile_dir) {
  return fs::join_path(pty_daemon_dir(profile_dir), "pty.pid");
}
std::string pty_token_path(const std::string& profile_dir) {
  return fs::join_path(pty_daemon_dir(profile_dir), "pty.token");
}

namespace {

struct PtySession {
  std::string pty_id;
  std::string incarnation_id;
  std::string worktree_id;
  std::string pane_key;
  std::string tab_id;
  std::string title;
  std::string cwd;
  std::string shell_path;
  pid_t pid = -1;
  int master_fd = -1;
  int cols = 120;
  int rows = 36;
  bool alive = true;
  int exit_code = 0;
  uint64_t seq = 0;
  int64_t created_at = 0;
  std::string display_mode = "auto";
  std::mutex mu;
  std::mutex input_mu;
  CodexActivity codex;
  PromptReceipts prompts;
  VtEmulator vt;
  ViewerColors colors;
  std::map<uint64_t, net::NdjsonConnPtr> subscribers;
  std::thread reader_thread;
  std::atomic<bool> stop_reader{false};
};

using PtySessionPtr = std::shared_ptr<PtySession>;

std::string default_shell_path() {
  if (const char* s = std::getenv("SHELL"); s && *s && fs::is_executable(s)) {
    return std::string(s);
  }
#if defined(__APPLE__)
  if (fs::is_executable("/bin/zsh")) return "/bin/zsh";
#endif
  return fs::is_executable("/bin/bash") ? "/bin/bash" : "/bin/sh";
}

std::string foreground_process_name(int master_fd, pid_t root_pid) {
  pid_t fg = tcgetpgrp(master_fd);
  if (fg <= 0) fg = root_pid;
#if defined(__APPLE__)
  char name[256]{};
  if (proc_name(fg, name, sizeof(name)) > 0) return std::string(name);
#else
  if (auto comm = fs::read_file("/proc/" + std::to_string(fg) + "/comm", 128)) {
    return trim(*comm);
  }
#endif
  return "";
}

std::string make_shell_wrapper(const std::string& profile_dir,
                               const std::string& shell_path,
                               const std::string& startup_cmd,
                               std::map<std::string, std::string>& env_out,
                               std::vector<std::string>& args_out) {
  std::string base = fs::base_name(shell_path);
  std::string dir = fs::join_path(profile_dir, "shell-wrappers");
  fs::ensure_dir(dir, 0700);
  std::string id = crypto::sha256_hex(base + "\n" + startup_cmd).substr(0, 16);
  if (base == "bash") {
    std::string rc = fs::join_path(dir, "bash-" + id + ".rc");
    std::string body =
        "[ -f \"$HOME/.bashrc\" ] && . \"$HOME/.bashrc\"\n"
        "if [ -n \"${SUNSHINE_STARTUP_CMD-}\" ]; then\n"
        "  _sun_cmd=\"$SUNSHINE_STARTUP_CMD\"; unset SUNSHINE_STARTUP_CMD\n"
        "  eval \"$_sun_cmd\"\n"
        "fi\n";
    fs::write_secure_file_atomic(rc, body);
    env_out["SUNSHINE_STARTUP_CMD"] = startup_cmd;
    args_out = {"--rcfile", rc, "-i"};
    return rc;
  }
  if (base == "zsh") {
    std::string zdir = fs::join_path(dir, "zsh-" + id);
    fs::ensure_dir(zdir, 0700);
    std::string orig = env_out.count("ZDOTDIR") ? env_out["ZDOTDIR"] : fs::home_dir();
    env_out["SUNSHINE_ORIG_ZDOTDIR"] = orig;
    env_out["ZDOTDIR"] = zdir;
    env_out["SUNSHINE_STARTUP_CMD"] = startup_cmd;
    std::string rc =
        "ZDOTDIR=\"${SUNSHINE_ORIG_ZDOTDIR:-$HOME}\"\n"
        "[ -f \"$ZDOTDIR/.zshrc\" ] && . \"$ZDOTDIR/.zshrc\"\n"
        "if [ -n \"${SUNSHINE_STARTUP_CMD-}\" ]; then\n"
        "  _sun_cmd=\"$SUNSHINE_STARTUP_CMD\"; unset SUNSHINE_STARTUP_CMD\n"
        "  eval \"$_sun_cmd\"\n"
        "fi\n";
    fs::write_secure_file_atomic(fs::join_path(zdir, ".zshrc"), rc);
    args_out = {"-i"};
    return zdir;
  }
  if (base == "fish") {
    args_out = {"-i", "-C", startup_cmd};
    return "";
  }
  args_out = {"-i"};
  return "";
}

size_t write_master_all(int fd, std::string_view data) {
  using namespace std::chrono;
  const auto until = steady_clock::now() + seconds(3);
  size_t off = 0;
  while (off < data.size()) {
    ssize_t n = write(fd, data.data() + off, data.size() - off);
    if (n > 0) off += static_cast<size_t>(n);
    else if (n < 0 && errno == EINTR) continue;
    else if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
      if (steady_clock::now() >= until) break;
      pollfd ready{fd, POLLOUT, 0};
      poll(&ready, 1, 10);
    } else break;
  }
  return off;
}

json session_summary(const PtySessionPtr& s) {
  std::lock_guard<std::mutex> lock(s->mu);
  return {
      {"ptyId", s->pty_id},
      {"incarnationId", s->incarnation_id},
      {"worktreeId", s->worktree_id},
      {"paneKey", s->pane_key},
      {"tabId", s->tab_id},
      {"title", s->title},
      {"cwd", s->vt.cwd().empty() ? s->cwd : s->vt.cwd()},
      {"cols", s->cols},
      {"rows", s->rows},
      {"pid", static_cast<int>(s->pid)},
      {"isAlive", s->alive},
      {"exitCode", s->exit_code},
      {"seq", s->seq},
      {"createdAt", s->created_at},
      {"displayMode", s->display_mode}};
}

}  // namespace

int run_pty_host(const std::string& profile_dir, std::atomic<bool>& stop_flag) {
  std::string ddir = pty_daemon_dir(profile_dir);
  fs::ensure_dir(ddir, 0700);
  chmod(ddir.c_str(), 0700);

  std::string lock_path = fs::join_path(ddir, "pty.lock");
  int lock_fd = fs::try_acquire_instance_lock(lock_path);
  if (lock_fd == -2) return 0;  // Another live PTY host owns this profile.
  if (lock_fd < 0) return 1;

  std::string token = crypto::random_hex(32);
  fs::write_secure_file_atomic(pty_token_path(profile_dir), token + "\n");
  fs::write_secure_file_atomic(pty_pid_path(profile_dir), std::to_string(getpid()) + "\n");

  std::mutex sessions_mu;
  std::mutex creation_mu;
  std::map<std::string, PtySessionPtr> sessions;
  std::deque<std::string> retained_history;
  std::map<net::NdjsonConn*, uint64_t> conn_ids;
  std::atomic<uint64_t> next_conn_id{1};
  std::atomic<bool> shutdown_requested{false};
  std::atomic<bool> kill_on_shutdown{false};
  ViewerColors global_colors;

  auto get_conn_id = [&](const net::NdjsonConnPtr& c) -> uint64_t {
    std::lock_guard<std::mutex> lock(sessions_mu);
    auto it = conn_ids.find(c.get());
    if (it != conn_ids.end()) return it->second;
    uint64_t id = next_conn_id++;
    conn_ids[c.get()] = id;
    return id;
  };

  // Activity is observed for all panes, even if no renderer is viewing their output.
  // Keep one snapshot per live incarnation so reconnecting daemons catch up before
  // the next status change. No socket writes while holding a session lock.
  std::mutex activity_mu;
  std::map<uint64_t, net::NdjsonConnPtr> observers;
  std::map<std::string, json> activity;
  auto publish = [&](const PtySessionPtr& s, json row) {
    if (s->pane_key.empty()) return;
    if (row.is_object()) {
      row["programStatus"]["observedAt"] = now_epoch_ms();
      row["paneKey"] = s->pane_key;
      row["tabId"] = s->tab_id;
      row["worktreeId"] = s->worktree_id;
      row["terminalHandle"] = s->pty_id;
      row["incarnationId"] = s->incarnation_id;
      row["source"] = "osc7501";
    }
    std::vector<net::NdjsonConnPtr> destinations;
    {
      std::lock_guard lock(activity_mu);
      if (row.is_null()) {
        if (!activity.erase(s->incarnation_id)) return;
      } else {
        activity[s->incarnation_id] = row;
      }
      for (auto& [_, c] : observers) destinations.push_back(c);
    }
    json event = {{"event", "programStatus"}, {"incarnationId", s->incarnation_id}, {"row", std::move(row)}};
    for (auto& dest : destinations) dest->send_json(event);
  };

  auto detach_conn = [&](const net::NdjsonConnPtr& c) {
    uint64_t cid = 0;
    std::vector<PtySessionPtr> list;
    {
      std::lock_guard<std::mutex> lock(sessions_mu);
      auto it = conn_ids.find(c.get());
      if (it != conn_ids.end()) {
        cid = it->second;
        conn_ids.erase(it);
      }
      for (auto& [_, s] : sessions) list.push_back(s);
    }
    if (cid == 0) return;
    {
      std::lock_guard lock(activity_mu);
      observers.erase(cid);
    }
    for (auto& s : list) {
      std::lock_guard<std::mutex> sl(s->mu);
      s->subscribers.erase(cid);
    }
  };

  auto start_reader = [&](const PtySessionPtr& s) {
    s->reader_thread = std::thread([s, publish]() {
      ProgramStatus program;
      char buf[16384];
      while (!s->stop_reader.load(std::memory_order_acquire)) {
        int fd = -1;
        std::optional<json> confirmed;
        {
          std::lock_guard<std::mutex> sl(s->mu);
          fd = s->master_fd;
          if (s->codex.enabled && fd >= 0) confirmed = s->codex.probe(s->pid, fd, s->cwd, now_epoch_ms());
        }
        if (confirmed) publish(s, std::move(*confirmed));
        if (fd < 0) break;
        struct pollfd pfd{fd, POLLIN | POLLHUP | POLLERR, 0};
        int pr = poll(&pfd, 1, 100);
        if (pr == 0) continue;
        if (pr < 0) {
          if (errno == EINTR) continue;
          break;
        }
        ssize_t n = read(fd, buf, sizeof(buf));
        if (n > 0) {
          std::string chunk(buf, static_cast<size_t>(n));
          std::vector<net::NdjsonConnPtr> subs;
          std::string replies;
          std::optional<std::string> new_cwd;
          std::optional<std::string> new_title;
          std::vector<json> reports;
          uint64_t cur_seq = 0;
          {
            std::lock_guard<std::mutex> sl(s->mu);
            auto res = s->vt.feed(chunk, s->colors);
            replies = std::move(res.query_replies);
            new_cwd = std::move(res.new_cwd);
            new_title = std::move(res.new_title);
            reports = std::move(res.program_reports);
            s->seq += static_cast<uint64_t>(n);
            cur_seq = s->seq;
            if (!replies.empty() && s->master_fd >= 0) {
              (void)write_master_all(s->master_fd, replies);
            }
            for (auto& [_, c] : s->subscribers) subs.push_back(c);
          }
          if (!subs.empty()) {
            json ev = {{"event", "output"},
                       {"ptyId", s->pty_id},
                       {"seq", cur_seq},
                       {"dataB64", crypto::base64_encode(std::span<const uint8_t>(
                                       reinterpret_cast<const uint8_t*>(chunk.data()), chunk.size()))}};
            for (auto& c : subs) c->send_json(ev);
            if (new_cwd) {
              json mev = {{"event", "metadata"}, {"ptyId", s->pty_id}, {"cwd", *new_cwd}};
              for (auto& c : subs) c->send_json(mev);
            }
            if (new_title) {
              json tev = {{"event", "title"}, {"ptyId", s->pty_id}, {"title", *new_title}};
              for (auto& c : subs) c->send_json(tev);
            }
          }
          for (const auto& report : reports) {
            auto now = now_epoch_ms();
            if (auto change = program.apply(report, now)) {
              {
                std::lock_guard lock(s->mu);
                s->codex.observe(*change, now);
                s->prompts.observe(*change);
              }
              publish(s, std::move(*change));
            }
          }
        } else if (n == 0 || (errno != EINTR && errno != EAGAIN && errno != EWOULDBLOCK)) {
          break;
        }
      }
      int st = 0;
      pid_t p = -1;
      {
        std::lock_guard<std::mutex> sl(s->mu);
        p = s->pid;
      }
      if (p > 0) {
        waitpid(p, &st, 0);
      }
      std::vector<net::NdjsonConnPtr> subs;
      {
        std::lock_guard<std::mutex> sl(s->mu);
        s->alive = false;
        s->exit_code = WIFEXITED(st) ? WEXITSTATUS(st) : (WIFSIGNALED(st) ? 128 + WTERMSIG(st) : 0);
        if (s->master_fd >= 0) {
          close(s->master_fd);
          s->master_fd = -1;
        }
        for (auto& [_, c] : s->subscribers) subs.push_back(c);
        s->subscribers.clear();
      }
      publish(s, nullptr);
      json ev = {{"event", "exit"}, {"ptyId", s->pty_id}, {"exitCode", s->exit_code}};
      for (auto& c : subs) c->send_json(ev);
    });
  };

  auto on_msg = [&](net::NdjsonConnPtr conn, const json& msg) {
    std::string id = msg.value("id", "");
    std::string auth = msg.value("token", "");
    if (!crypto::constant_time_equal(auth, token)) {
      conn->send_json({{"id", id}, {"ok", false}, {"error", "unauthorized"}});
      conn->close();
      return;
    }
    if (msg.value("observeProgramStatus", false)) {
      auto cid = get_conn_id(conn);
      std::lock_guard lock(activity_mu);
      if (observers.try_emplace(cid, conn).second) {
        conn->send_json({{"event", "programSnapshot"}, {"rows", activity}});
      }
    }
    std::string cmd = msg.value("cmd", "");
    json p = msg.value("params", json::object());

    if (cmd == "ping") {
      conn->send_json({{"id", id}, {"ok", true}, {"result", {{"pid", getpid()}}}});
      return;
    }
    if (cmd == "shutdown") {
      kill_on_shutdown.store(p.value("killSessions", false));
      shutdown_requested.store(true);
      conn->send_json({{"id", id}, {"ok", true}, {"result", {{"ok", true}}}});
      return;
    }
    if (cmd == "create") {
      std::lock_guard create_lock(creation_mu);
      const auto requested_id = p.value("ptyId", generate_uuid_v4());
      {
        std::lock_guard lock(sessions_mu);
        if (requested_id.empty() || sessions.contains(requested_id)) {
          conn->send_json({{"id", id}, {"ok", false}, {"error", "Terminal identity is already in use"}});
          return;
        }
      }
      int cols = std::max(1, std::min(500, p.value("cols", 120)));
      int rows = std::max(1, std::min(500, p.value("rows", 36)));
      std::string cwd = p.value("cwd", fs::home_dir());
      std::string shell = p.value("shellPath", "");
      if (!shell.empty() && (!fs::is_executable(shell) || !fs::is_directory(cwd))) {
        conn->send_json({{"id", id}, {"ok", false}, {"error", "Program or working directory is unavailable"}});
        return;
      }
      if (!fs::is_directory(cwd)) cwd = fs::home_dir();
      if (shell.empty()) shell = default_shell_path();
      std::vector<std::string> shell_args;
      if (p.contains("shellArgs") && p.at("shellArgs").is_array()) {
        for (const auto& a : p.at("shellArgs")) {
          if (a.is_string()) shell_args.push_back(a.get<std::string>());
        }
      } else {
        shell_args.push_back("-l");
      }

      std::map<std::string, std::string> env_ov;
      env_ov["TERM"] = "xterm-256color";
      env_ov["COLORTERM"] = "truecolor";
      env_ov["TERM_PROGRAM"] = std::string(brand::kTermProgram);
      env_ov["TERM_PROGRAM_VERSION"] = std::string(brand::kVersion);
      env_ov["FORCE_HYPERLINK"] = "1";
      if (!std::getenv("LANG")) env_ov["LANG"] = "en_US.UTF-8";
      if (p.contains("env") && p.at("env").is_object()) {
        for (auto it = p.at("env").begin(); it != p.at("env").end(); ++it) {
          if (it.value().is_string()) env_ov[it.key()] = it.value().get<std::string>();
        }
      }
      std::string startup_cmd = p.value("command", "");
      std::string delivery = p.value("startupCommandDelivery", "shell-ready");
      if (!startup_cmd.empty() && delivery == "shell-ready") {
        auto base = fs::base_name(shell);
        if (base == "sh" || base == "dash" || base == "ash" || base == "ksh" ||
            ((base == "bash" || base == "zsh") && p.contains("shellArgs"))) {
          // --norc and the POSIX shells cannot rely on a Bash rcfile. Keep argv intact
          // and replace the startup interpreter with a normal shell after the CLI exits.
          auto original = shell_args;
          env_ov["SUNSHINE_STARTUP_CMD"] = startup_cmd;
          shell_args.insert(shell_args.end(), {"-ic",
              "_sun_cmd=$SUNSHINE_STARTUP_CMD; unset SUNSHINE_STARTUP_CMD; eval \"$_sun_cmd\"; exec \"$0\" \"$@\"",
              shell});
          shell_args.insert(shell_args.end(), original.begin(), original.end());
        } else if (base == "bash" || base == "zsh" || base == "fish") {
          make_shell_wrapper(profile_dir, shell, startup_cmd, env_ov, shell_args);
        } else {
          delivery = "input";
        }
      }

      proc::ExecOptions eopts;
      eopts.env_unset = {"ELECTRON_RUN_AS_NODE", "BUN_BE_BUN", "NO_COLOR"};
      agents::strip_parent_session(eopts);
      eopts.env_override = env_ov;
      for (const auto& name : p.value("envToDelete", json::array())) {
        if (name == "CODEX_HOME" || name == "ORCA_CODEX_HOME") {
          eopts.env_override.erase(name.get<std::string>());
          eopts.env_unset.push_back(name.get<std::string>());
        }
      }
      auto env_vec = proc::build_env_vec(eopts);
      std::vector<char*> envp;
      for (auto& s : env_vec) envp.push_back(s.data());
      envp.push_back(nullptr);

      std::vector<std::string> argv_s;
      argv_s.push_back(shell);
      for (const auto& a : shell_args) argv_s.push_back(a);
      std::vector<char*> argv;
      for (auto& s : argv_s) argv.push_back(s.data());
      argv.push_back(nullptr);

      struct winsize ws{};
      ws.ws_col = static_cast<unsigned short>(cols);
      ws.ws_row = static_cast<unsigned short>(rows);
      int master_fd = -1;
      pid_t pid = forkpty(&master_fd, nullptr, nullptr, &ws);
      if (pid < 0) {
        conn->send_json({{"id", id}, {"ok", false}, {"error", "forkpty failed"}});
        return;
      }
      if (pid == 0) {
        if (chdir(cwd.c_str()) != 0) (void)chdir("/");
        ::environ = envp.data();
        execvp(shell.c_str(), argv.data());
        _exit(127);
      }
      int fl = fcntl(master_fd, F_GETFL, 0);
      if (fl >= 0) fcntl(master_fd, F_SETFL, fl | O_NONBLOCK);
      fcntl(master_fd, F_SETFD, FD_CLOEXEC);

      auto s = std::make_shared<PtySession>();
      s->pty_id = requested_id;
      s->incarnation_id = generate_uuid_v4();
      s->worktree_id = p.value("worktreeId", "");
      s->codex.binary = p.value("trackedCodexPath", "");
      s->codex.enabled = p.value("trackIdleCodex", false) && !env_ov.contains("CODEX_HOME") &&
                         !std::getenv("CODEX_HOME");
      s->pane_key = p.value("paneKey", "");
      s->tab_id = p.value("tabId", "");
      s->title = p.value("title", fs::base_name(shell));
      s->cwd = cwd;
      s->shell_path = shell;
      s->pid = pid;
      s->master_fd = master_fd;
      s->cols = cols;
      s->rows = rows;
      s->created_at = now_epoch_ms();
      s->vt = VtEmulator(cols, rows);
      {
        std::lock_guard<std::mutex> lock(sessions_mu);
        s->colors = global_colors;
      }
      if (!startup_cmd.empty() && delivery != "shell-ready") {
        std::string line = startup_cmd + "\r";
        (void)write_master_all(master_fd, line);
      }
      start_reader(s);
      {
        std::lock_guard lock(sessions_mu);
        sessions.emplace(s->pty_id, s);
      }
      conn->send_json({{"id", id}, {"ok", true}, {"result", session_summary(s)}});
      return;
    }
    if (cmd == "list") {
      json arr = json::array();
      std::vector<PtySessionPtr> list;
      {
        std::lock_guard<std::mutex> lock(sessions_mu);
        for (auto& [_, s] : sessions) list.push_back(s);
      }
      bool include_exited = p.value("includeExited", false);
      std::string wt = p.value("worktreeId", "");
      for (auto& s : list) {
        auto sum = session_summary(s);
        if (!include_exited && !sum.value("isAlive", false)) continue;
        if (!wt.empty() && sum.value("worktreeId", "") != wt) continue;
        arr.push_back(std::move(sum));
      }
      conn->send_json({{"id", id}, {"ok", true}, {"result", {{"sessions", arr}}}});
      return;
    }
    if (cmd == "setViewerColors") {
      ViewerColors vc;
      if (auto fg = parse_hex_color(p.value("foreground", ""))) vc.foreground = *fg;
      if (auto bg = parse_hex_color(p.value("background", ""))) vc.background = *bg;
      if (p.contains("cursor") && p.at("cursor").is_string()) {
        vc.cursor = parse_hex_color(p.at("cursor").get<std::string>());
      }
      if (p.contains("ansi") && p.at("ansi").is_array()) {
        for (const auto& c : p.at("ansi")) {
          if (c.is_array() && c.size() == 3) {
            vc.ansi.push_back(Rgb{uint8_t(c[0].get<int>()), uint8_t(c[1].get<int>()), uint8_t(c[2].get<int>())});
          }
        }
      }
      vc.configured = true;
      std::lock_guard<std::mutex> lock(sessions_mu);
      global_colors = vc;
      for (auto& [_, s] : sessions) {
        std::lock_guard<std::mutex> sl(s->mu);
        s->colors = vc;
      }
      conn->send_json({{"id", id}, {"ok", true}, {"result", {{"applied", true}}}});
      return;
    }

    std::string pty_id = p.value("ptyId", "");
    PtySessionPtr s;
    {
      std::lock_guard<std::mutex> lock(sessions_mu);
      auto it = sessions.find(pty_id);
      if (it != sessions.end()) s = it->second;
    }
    if (!s) {
      conn->send_json({{"id", id}, {"ok", false}, {"error", "pty_not_found"}});
      return;
    }

    if (auto expected = p.value("incarnationId", ""); cmd != "kill" && !expected.empty() && s->incarnation_id != expected) {
      conn->send_json({{"id", id}, {"ok", false}, {"error", "pty_incarnation_changed"}});
      return;
    }
    if (cmd == "write" || cmd == "promptWrite" || cmd == "promptReceipt") {
      std::lock_guard input(s->input_mu);
      bool tracked = cmd != "write";
      auto key = p.value("requestId", "");
      auto fingerprint = p.value("fingerprint", "");
      if (tracked) {
        if (key.empty() || key.size() > 160 || fingerprint.size() != 64) {
          conn->send_json({{"id", id}, {"ok", false}, {"error", "invalid_argument"}});
          return;
        }
        std::optional<json> cached;
        {
          std::lock_guard lock(s->mu);
          cached = s->prompts.lookup(key, fingerprint);
        }
        if (cached && !cached->contains("error")) {
          conn->send_json({{"id", id}, {"ok", true}, {"result", *cached}});
          return;
        }
        if (cached || cmd == "promptReceipt") {
          auto reason = cached ? cached->value("error", "") : "terminal_prompt_not_found";
          conn->send_json({{"id", id}, {"ok", false}, {"error", reason}});
          return;
        }
      }
      auto raw = crypto::base64_decode(p.value("dataB64", ""));
      if (!raw) {
        conn->send_json({{"id", id}, {"ok", false}, {"error", "bad_base64"}});
        return;
      }
      if (tracked && (raw->empty() || !p.value("enter", false) || crypto::sha256_hex(*raw) != fingerprint)) {
        conn->send_json({{"id", id}, {"ok", false}, {"error", "invalid_argument"}});
        return;
      }
      int fd = -1;
      bool paste = false;
      {
        std::lock_guard lock(s->mu);
        if (s->alive && s->master_fd >= 0) fd = fcntl(s->master_fd, F_DUPFD_CLOEXEC, 3);
        paste = p.value("agentPrompt", false) && s->vt.bracketed_paste();
        if (fd >= 0) {
          s->codex.input(now_epoch_ms());
          if (!p.value("queryReply", false)) s->prompts.supersede();
        }
      }
      if (fd < 0) {
        conn->send_json({{"id", id}, {"ok", false}, {"error", "pty_closed"}});
        return;
      }
      std::string bytes(raw->begin(), raw->end());
      if (paste && !bytes.empty()) {
        std::replace(bytes.begin(), bytes.end(), '\x1b', ' ');
        bytes = "\x1b[200~" + bytes + "\x1b[201~";
      }
      // The reader must be able to drain echoed output during a long paste.
      auto pasted_at = now_epoch_ms();
      size_t sent = write_master_all(fd, bytes);
      bool ok = sent == bytes.size();
      if (ok && p.value("enter", false) && paste) poll(nullptr, 0, 90);
      if (tracked) {
        std::lock_guard lock(s->mu);
        s->prompts.begin(key, fingerprint, s->incarnation_id, pasted_at, now_epoch_ms());
      }
      if (ok && p.value("enter", false)) {
        auto enter = write_master_all(fd, "\r");
        sent += enter;
        ok = enter == 1;
      }
      close(fd);
      json written{{"written", ok}, {"bytesWritten", sent}};
      if (tracked) {
        std::lock_guard lock(s->mu);
        written = s->prompts.settle(key, ok, sent);
      }
      conn->send_json({{"id", id}, {"ok", true}, {"result", written}});
      return;
    }
    if (cmd == "resize") {
      int cols = std::max(1, std::min(500, p.value("cols", s->cols)));
      int rows = std::max(1, std::min(500, p.value("rows", s->rows)));
      bool reflow = p.value("reflow", true);
      std::lock_guard<std::mutex> sl(s->mu);
      s->cols = cols;
      s->rows = rows;
      s->vt.resize(cols, rows, reflow);
      if (s->master_fd >= 0) {
        struct winsize ws{};
        ws.ws_col = static_cast<unsigned short>(cols);
        ws.ws_row = static_cast<unsigned short>(rows);
        ioctl(s->master_fd, TIOCSWINSZ, &ws);
      }
      conn->send_json({{"id", id}, {"ok", true}, {"result", {{"cols", cols}, {"rows", rows}}}});
      return;
    }
    if (cmd == "snapshot") {
      int max_rows = p.value("scrollbackRows", 2000);
      std::lock_guard<std::mutex> sl(s->mu);
      std::string snap = s->vt.serialize_snapshot(max_rows);
      conn->send_json({
          {"id", id},
          {"ok", true},
          {"result",
           {{"cols", s->cols},
            {"rows", s->rows},
            {"seq", s->seq},
            {"cwd", s->vt.cwd().empty() ? s->cwd : s->vt.cwd()},
            {"lastTitle", s->vt.title()},
            {"alternateScreen", s->vt.alternate_screen()},
            {"scrollbackRows", static_cast<int>(s->vt.scrollback_size())},
            {"pendingEscapeTailAnsi", s->vt.pending_escape_tail()},
            {"dataB64", crypto::base64_encode(std::span<const uint8_t>(
                            reinterpret_cast<const uint8_t*>(snap.data()), snap.size()))}}}});
      return;
    }
    if (cmd == "read") {
      int limit = p.value("limit", 0);
      json result;
      {
        std::lock_guard lock(s->mu);
        if (p.value("screen", false)) {
          auto lines = s->vt.tail_lines(0, true);
          size_t count = limit <= 0 ? 120 : std::min(2000, limit);
          bool limited = lines.size() > count;
          if (limited) lines.erase(lines.begin(), lines.end() - count);
          result = {{"tail", lines}, {"source", "screen"}, {"nextCursor", nullptr},
                    {"returnedLineCount", lines.size()}, {"limited", limited}, {"truncated", false}};
        } else {
          std::optional<uint64_t> cursor;
          if (p.contains("cursor")) cursor = p["cursor"].get<uint64_t>();
          result = s->vt.stream().read(cursor, limit);
        }
        result["seq"] = s->seq;
        result["handle"] = s->pty_id;
        result["incarnationId"] = s->incarnation_id;
        result["status"] = s->alive ? "running" : "exited";
      }
      conn->send_json({{"id", id}, {"ok", true}, {"result", std::move(result)}});
      return;
    }
    if (cmd == "subscribe") {
      uint64_t cid = get_conn_id(conn);
      std::lock_guard<std::mutex> sl(s->mu);
      s->subscribers[cid] = conn;
      conn->send_json({{"id", id}, {"ok", true}, {"result", {{"subscribed", true}, {"seq", s->seq}}}});
      return;
    }
    if (cmd == "unsubscribe") {
      uint64_t cid = get_conn_id(conn);
      std::lock_guard<std::mutex> sl(s->mu);
      s->subscribers.erase(cid);
      conn->send_json({{"id", id}, {"ok", true}, {"result", {{"subscribed", false}}}});
      return;
    }
    if (cmd == "inspectProcess") {
      std::lock_guard<std::mutex> sl(s->mu);
      std::string fg = (s->master_fd >= 0) ? foreground_process_name(s->master_fd, s->pid) : "";
      conn->send_json({{"id", id}, {"ok", true}, {"result", {{"pid", static_cast<int>(s->pid)}, {"foregroundProcessName", fg}, {"isAlive", s->alive}}}});
      return;
    }
    if (cmd == "kill" || cmd == "hibernate" || cmd == "stopScoped") {
      std::lock_guard input(s->input_mu);
      std::string expected_inc = p.value("incarnationId", "");
      const bool scoped = cmd == "stopScoped";
      const bool retain = scoped && p.value("keepHistory", false);
      bool killed = false;
      {
        // A new peer must not appear between checking the single-PTY inventory and stopping it.
        std::unique_lock inventory(creation_mu, std::defer_lock);
        bool has_peer = false;
        if (scoped && p.value("onlyLiveInWorktree", false)) {
          inventory.lock();
          std::lock_guard lock(sessions_mu);
          for (const auto& [_, peer] : sessions) {
            if (peer == s || peer->worktree_id != s->worktree_id) continue;
            std::lock_guard other(peer->mu);
            if (peer->alive) {
              has_peer = true;
              break;
            }
          }
        }
        std::lock_guard<std::mutex> sl(s->mu);
        if (s->stop_reader.load() || (!expected_inc.empty() && s->incarnation_id != expected_inc) ||
            (scoped && (expected_inc.empty() || has_peer || !s->alive || s->worktree_id.empty() ||
                        s->worktree_id != p.value("worktreeId", ""))) ||
            (cmd == "hibernate" &&
             (expected_inc.empty() || !s->alive || s->master_fd < 0 || s->pane_key != p.value("paneKey", "") ||
              s->worktree_id != p.value("worktreeId", "") ||
              !s->codex.can_sleep(p, s->pid, s->master_fd, s->cwd, now_epoch_ms())))) {
          conn->send_json({{"id", id}, {"ok", true}, {"result", {{"stopped", false}}}});
          return;
        }
        s->stop_reader.store(true, std::memory_order_release);
        if (s->pid > 0 && s->alive) {
          proc::kill_process_group(s->pid, SIGTERM);
          killed = true;
        }
        if (s->master_fd >= 0) {
          close(s->master_fd);
          s->master_fd = -1;
        }
      }
      if (s->reader_thread.joinable()) s->reader_thread.join();
      {
        std::lock_guard<std::mutex> lock(sessions_mu);
        auto it = sessions.find(pty_id);
        if (it != sessions.end() && it->second == s) {
          if (retain && killed) {
            // Keep scrollback readable for recently stopped sessions without retaining live handles.
            retained_history.push_back(pty_id);
            if (retained_history.size() > 16) {
              sessions.erase(retained_history.front());
              retained_history.pop_front();
            }
          } else {
            sessions.erase(it);
          }
        }
      }
      conn->send_json({{"id", id}, {"ok", true}, {"result", {{"stopped", killed}}}});
      return;
    }
    conn->send_json({{"id", id}, {"ok", false}, {"error", "unknown_cmd"}});
  };

  net::NdjsonUnixServer srv(pty_socket_path(profile_dir), on_msg, detach_conn);
  if (!srv.start()) {
    unlink(pty_pid_path(profile_dir).c_str());
    fs::release_instance_lock(lock_fd);
    return 1;
  }

  while (!stop_flag.load(std::memory_order_acquire) &&
         !shutdown_requested.load(std::memory_order_acquire)) {
    poll(nullptr, 0, 100);
  }
  srv.stop();

  std::vector<PtySessionPtr> list;
  {
    std::lock_guard<std::mutex> lock(sessions_mu);
    for (auto& [_, s] : sessions) list.push_back(s);
    sessions.clear();
  }
  for (auto& s : list) {
    s->stop_reader.store(true, std::memory_order_release);
    if (kill_on_shutdown.load() && s->pid > 0) {
      proc::kill_process_group(s->pid, SIGTERM);
    }
    if (s->master_fd >= 0) {
      close(s->master_fd);
      s->master_fd = -1;
    }
    if (s->reader_thread.joinable()) s->reader_thread.join();
  }
  unlink(pty_pid_path(profile_dir).c_str());
  unlink(pty_token_path(profile_dir).c_str());
  fs::release_instance_lock(lock_fd);
  return 0;
}

}  // namespace sunshine::pty
