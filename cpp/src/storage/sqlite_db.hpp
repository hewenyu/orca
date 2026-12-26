#pragma once

#include <sqlite3.h>

#include <mutex>
#include <string>

namespace sunshine::storage {

class SqliteDb {
 public:
  SqliteDb() = default;
  ~SqliteDb() { close(); }

  SqliteDb(const SqliteDb&) = delete;
  SqliteDb& operator=(const SqliteDb&) = delete;

  bool open(const std::string& path, bool readonly = false) {
    close();
    int flags = readonly ? SQLITE_OPEN_READONLY : (SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE);
    flags |= SQLITE_OPEN_FULLMUTEX;
    if (sqlite3_open_v2(path.c_str(), &db_, flags, nullptr) != SQLITE_OK) {
      close();
      return false;
    }
    sqlite3_busy_timeout(db_, 5000);
    if (!readonly) {
      exec("PRAGMA journal_mode=WAL;");
      exec("PRAGMA synchronous=NORMAL;");
      exec("PRAGMA foreign_keys=ON;");
    }
    return true;
  }

  void close() {
    if (db_) {
      sqlite3_close(db_);
      db_ = nullptr;
    }
  }

  bool exec(const char* sql) {
    if (!db_) return false;
    char* err = nullptr;
    int rc = sqlite3_exec(db_, sql, nullptr, nullptr, &err);
    if (err) sqlite3_free(err);
    return rc == SQLITE_OK;
  }

  sqlite3* raw() const { return db_; }
  std::mutex& mutex() const { return mu_; }
  explicit operator bool() const { return db_ != nullptr; }

 private:
  sqlite3* db_ = nullptr;
  mutable std::mutex mu_;
};

class Stmt {
 public:
  Stmt(sqlite3* db, const char* sql) {
    if (db) sqlite3_prepare_v2(db, sql, -1, &stmt_, nullptr);
  }
  ~Stmt() {
    if (stmt_) sqlite3_finalize(stmt_);
  }
  Stmt(const Stmt&) = delete;
  Stmt& operator=(const Stmt&) = delete;

  sqlite3_stmt* get() const { return stmt_; }
  explicit operator bool() const { return stmt_ != nullptr; }

  void bind_text(int idx, std::string_view s) {
    sqlite3_bind_text(stmt_, idx, s.data(), static_cast<int>(s.size()), SQLITE_TRANSIENT);
  }
  void bind_int64(int idx, int64_t v) { sqlite3_bind_int64(stmt_, idx, v); }
  void bind_null(int idx) { sqlite3_bind_null(stmt_, idx); }
  int step() { return sqlite3_step(stmt_); }
  void reset() { sqlite3_reset(stmt_); sqlite3_clear_bindings(stmt_); }

  std::string col_text(int idx) const {
    const unsigned char* p = sqlite3_column_text(stmt_, idx);
    int len = sqlite3_column_bytes(stmt_, idx);
    return p ? std::string(reinterpret_cast<const char*>(p), static_cast<size_t>(len)) : "";
  }
  int64_t col_int64(int idx) const { return sqlite3_column_int64(stmt_, idx); }
  bool col_is_null(int idx) const { return sqlite3_column_type(stmt_, idx) == SQLITE_NULL; }

 private:
  sqlite3_stmt* stmt_ = nullptr;
};

}  // namespace sunshine::storage
