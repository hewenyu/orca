#include "common/log.hpp"

#include "common/uuid.hpp"

#include <atomic>
#include <cstdio>
#include <mutex>

namespace sunshine::log {

namespace {
std::atomic<int> g_level{static_cast<int>(Level::Info)};
std::mutex g_mu;

void emit(Level lvl, const char* tag, std::string_view msg) {
  if (static_cast<int>(lvl) < g_level.load(std::memory_order_relaxed)) return;
  std::lock_guard<std::mutex> lock(g_mu);
  std::fprintf(stderr, "[%s] [%s] %.*s\n", now_iso8601_utc().c_str(), tag,
               static_cast<int>(msg.size()), msg.data());
  std::fflush(stderr);
}
}  // namespace

void set_level(Level lvl) { g_level.store(static_cast<int>(lvl), std::memory_order_relaxed); }
void debug(std::string_view msg) { emit(Level::Debug, "DEBUG", msg); }
void info(std::string_view msg) { emit(Level::Info, "INFO", msg); }
void warn(std::string_view msg) { emit(Level::Warn, "WARN", msg); }
void error(std::string_view msg) { emit(Level::Error, "ERROR", msg); }

}  // namespace sunshine::log
