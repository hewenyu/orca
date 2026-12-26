#include "agents/agy_notice.hpp"

#include "common/fs_atomic.hpp"
#include "storage/sqlite_db.hpp"

#include <sys/stat.h>
#include <unistd.h>

#include <charconv>
#include <memory>

namespace sunshine::agents {
namespace {

bool local_file(const std::string& path) {
  struct stat st{};
  return ::lstat(path.c_str(), &st) == 0 && S_ISREG(st.st_mode) && st.st_uid == ::geteuid() &&
         (st.st_mode & 0022) == 0;
}

int step_reads(void*, int action, const char* table, const char*, const char*, const char* source) {
  if (source) return SQLITE_DENY;
  if (action == SQLITE_SELECT) return SQLITE_OK;
  if (action == SQLITE_READ && table &&
      (std::string_view(table) == "steps" || std::string_view(table) == "trajectory_meta")) return SQLITE_OK;
  return SQLITE_DENY;
}

}  // namespace

std::optional<bool> agy_step_failed(const std::string& slot, const std::string& session, std::string_view id) {
  if (!id.starts_with("step-") || session.empty() || session.size() > 128 ||
      session.find_first_not_of("0123456789abcdefABCDEF-") != std::string::npos) return std::nullopt;
  id.remove_prefix(5);
  int64_t index = 0;
  auto parsed = std::from_chars(id.data(), id.data() + id.size(), index);
  if (parsed.ec != std::errc{} || parsed.ptr != id.data() + id.size() || index < 0) return std::nullopt;
  auto dir = fs::join_path(slot, "conversations");
  auto path = fs::join_path(dir, session + ".db");
  if (!fs::is_trusted_private_dir(slot) || !fs::is_trusted_private_dir(dir) || !local_file(path) ||
      !local_file(path + "-wal") || !local_file(path + "-shm")) return std::nullopt;

  sqlite3* raw = nullptr;
  int rc = sqlite3_open_v2(path.c_str(), &raw, SQLITE_OPEN_READONLY | SQLITE_OPEN_NOFOLLOW, nullptr);
  std::unique_ptr<sqlite3, decltype(&sqlite3_close)> db(raw, sqlite3_close);
  if (rc != SQLITE_OK || sqlite3_db_config(raw, SQLITE_DBCONFIG_DEFENSIVE, 1, nullptr) != SQLITE_OK ||
      sqlite3_set_authorizer(raw, step_reads, nullptr) != SQLITE_OK) return std::nullopt;
  storage::Stmt step(raw,
      "SELECT step_type FROM steps WHERE idx=?1 AND status=3 AND "
      "EXISTS(SELECT 1 FROM trajectory_meta WHERE cascade_id=?2)");
  if (!step) return std::nullopt;
  step.bind_int64(1, index);
  step.bind_text(2, session);
  if (step.step() != SQLITE_ROW) return std::nullopt;
  // agy 1.6.4 emits identical framed text for PLANNER_RESPONSE (15) and ERROR_MESSAGE (17).
  auto type = step.col_int64(0);
  if (type == 15 || type == 17) return type == 17;
  return std::nullopt;
}

}  // namespace sunshine::agents
