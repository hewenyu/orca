#include "pty/codex_activity.hpp"

#include "common/fs_atomic.hpp"
#include "common/process.hpp"

#include <dirent.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

#include <algorithm>
#include <cctype>
#include <charconv>
#include <memory>

namespace sunshine::pty {
namespace {
struct Anchor {
  std::string session_id;
  std::string turn_id;
  bool operator==(const Anchor&) const = default;
};

#if defined(__linux__)

bool uuid(std::string_view value) {
  if (value.size() != 36) return false;
  for (size_t i = 0; i < value.size(); ++i) {
    bool dash = i == 8 || i == 13 || i == 18 || i == 23;
    if (dash ? value[i] != '-' : !std::isxdigit(static_cast<unsigned char>(value[i]))) return false;
  }
  return true;
}

std::string link_path(const std::string& path) {
  char buf[4096];
  auto n = readlink(path.c_str(), buf, sizeof(buf));
  return n > 0 && n < static_cast<ssize_t>(sizeof(buf)) ? std::string(buf, n) : "";
}

struct DirCloser {
  void operator()(DIR* dir) const { closedir(dir); }
};
using Dir = std::unique_ptr<DIR, DirCloser>;

// Bash may run an rcfile command in its own foreground group. Only consider
// the dedicated PTY's live foreground group and a single installed Codex.
pid_t foreground_codex(pid_t root, int master, const std::string& program) {
  auto group = tcgetpgrp(master);
  if (group <= 0 || getsid(root) != root) return -1;
  struct stat binary{};
  if (program.empty() || stat(program.c_str(), &binary) != 0) return -1;
  Dir dir(opendir("/proc"));
  if (!dir) return -1;
  pid_t found = -1;
  while (auto entry = readdir(dir.get())) {
    std::string_view name(entry->d_name);
    pid_t pid = 0;
    auto end = name.data() + name.size();
    auto result = std::from_chars(name.data(), end, pid);
    if (result.ec != std::errc{} || result.ptr != end || pid <= 0 ||
        getpgid(pid) != group || getsid(pid) != root) continue;
    struct stat exe{};
    auto path = "/proc/" + std::to_string(pid) + "/exe";
    if (stat(path.c_str(), &exe) != 0) continue;
    if (binary.st_dev == exe.st_dev && binary.st_ino == exe.st_ino) {
      if (found != -1) return -1;
      found = pid;
    } else if (pid != root) {
      return -1;
    }
  }
  return found;
}

std::optional<Anchor> completed_turn(const std::string& path, const std::string& cwd) {
  int fd = open(path.c_str(), O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK);
  if (fd < 0) return std::nullopt;
  struct stat st{};
  constexpr ssize_t kLimit = 128 * 1024;
  std::string head(kLimit, 0), tail(kLimit, 0);
  bool ok = fstat(fd, &st) == 0 && S_ISREG(st.st_mode) && st.st_uid == getuid() && st.st_size > 0;
  auto size = ok ? std::min<off_t>(st.st_size, kLimit) : 0;
  ok = ok && pread(fd, head.data(), size, 0) == size &&
       pread(fd, tail.data(), size, st.st_size - size) == size;
  close(fd);
  if (!ok) return std::nullopt;
  head.resize(size);
  tail.resize(size);
  auto newline = head.find('\n');
  if (newline == head.npos || !tail.ends_with('\n')) return std::nullopt;
  auto first = json::parse(head.begin(), head.begin() + newline, nullptr, false);
  if (!first.is_object() || first.value("type", "") != "session_meta") return std::nullopt;
  const auto& meta = first.at("payload");
  auto id = meta.value("id", "");
  if (!uuid(id) || !path.ends_with("-" + id + ".jsonl") || meta.value("cwd", "") != cwd ||
      meta.value("source", "") != "cli" || meta.value("originator", "") != "codex-tui") return std::nullopt;
  tail.pop_back();
  auto last = tail.rfind('\n');
  if (last == tail.npos) return std::nullopt;
  auto event = json::parse(tail.begin() + last + 1, tail.end(), nullptr, false);
  if (!event.is_object() || event.value("type", "") != "event_msg") return std::nullopt;
  const auto& payload = event.at("payload");
  auto turn = payload.value("turn_id", "");
  if (payload.value("type", "") != "task_complete" || !uuid(turn)) return std::nullopt;
  return Anchor{id, turn};
}
#endif

std::optional<Anchor> verified_anchor(pid_t root, int master, const std::string& cwd,
                                      const std::string& program) {
#if defined(__linux__)
  // Never guess from the newest transcript in a workspace. Match one open,
  // user-owned rollout and its last completed turn, or decline hibernation.
  auto pid = foreground_codex(root, master, program);
  if (pid <= 0) return std::nullopt;
  auto prefix = fs::join_path(fs::home_dir(), ".codex/sessions/");
  auto base = "/proc/" + std::to_string(pid) + "/fd/";
  Dir dir(opendir(base.c_str()));
  if (!dir) return std::nullopt;
  std::string path;
  while (auto entry = readdir(dir.get())) {
    if (entry->d_name[0] == '.') continue;
    auto file = link_path(base + entry->d_name);
    if (!file.starts_with(prefix) || !file.ends_with(".jsonl")) continue;
    if (!path.empty() && path != file) return std::nullopt;
    path = std::move(file);
  }
  if (path.empty() || getpgid(pid) != tcgetpgrp(master)) return std::nullopt;
  try {
    return completed_turn(path, cwd);
  } catch (const json::exception&) {
    return std::nullopt;
  }
#else
  (void)root;
  (void)master;
  (void)cwd;
  (void)program;
  return std::nullopt;
#endif
}
}  // namespace

void CodexActivity::observe(json& row, int64_t now) {
  if (!enabled) return;
  done_ = next_probe_ = 0;
  turn_id_.clear();
  completed_ = nullptr;
  if (row.is_null() || row.value("agentType", "") != "codex") {
    started_ = 0;
    return;
  }
  if (row.at("state") == "working" && !started_) started_ = now;
  if (started_) row["turnStartedAt"] = started_;
  if (row.at("state") != "done") return;
  if (started_ && row.at("mainAgent").value("outcome", "") == "success" &&
      row.at("programStatus").at("state") == "done" && !row.contains("subagents")) {
    row["turnEndedAt"] = now;
    completed_ = row;
    done_ = now;
    next_probe_ = now + 200;
  }
  started_ = 0;
}

std::optional<json> CodexActivity::probe(pid_t root, int master, const std::string& cwd, int64_t now) {
  if (!next_probe_ || now < next_probe_) return std::nullopt;
  next_probe_ = now - done_ < 4000 ? now + 500 : 0;
  auto proof = verified_anchor(root, master, cwd, binary);
  if (!proof) return std::nullopt;
  next_probe_ = 0;
  turn_id_ = proof->turn_id;
  completed_["providerSession"] = {{"key", "session_id"}, {"id", proof->session_id}, {"cwd", cwd}};
  return completed_;
}

bool CodexActivity::can_sleep(const json& expected, pid_t root, int master, const std::string& cwd, int64_t now) const {
  auto idle = expected.value("idleMs", int64_t{});
  if (!enabled || turn_id_.empty() || idle < 60000 || idle > 86400000 || now - done_ < idle ||
      !completed_.is_object() || input_at_ >= completed_.at("turnStartedAt").get<int64_t>() ||
      completed_.at("providerSession").at("id") != expected.value("sessionId", "")) return false;
  return verified_anchor(root, master, cwd, binary) == Anchor{expected.value("sessionId", ""), turn_id_};
}
}  // namespace sunshine::pty
