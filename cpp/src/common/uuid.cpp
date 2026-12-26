#include "common/uuid.hpp"

#include "crypto/crypto.hpp"

#include <array>
#include <chrono>
#include <cstdio>
#include <ctime>
#include <span>

namespace sunshine {

namespace {

std::string format_uuid(std::span<uint8_t, 16> b) {
  b[6] = uint8_t((b[6] & 0x0f) | 0x40);
  b[8] = uint8_t((b[8] & 0x3f) | 0x80);
  char buf[40];
  std::snprintf(buf, sizeof(buf),
                "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
                b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7],
                b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]);
  return std::string(buf);
}

}  // namespace

std::string generate_uuid_v4() {
  std::array<uint8_t, 16> bytes;
  crypto::fill_random(bytes);
  return format_uuid(bytes);
}

std::string stable_uuid(std::string_view key) {
  auto bytes = crypto::sha256({reinterpret_cast<const uint8_t*>(key.data()), key.size()});
  return format_uuid(std::span(bytes).first<16>());
}

std::string generate_client_operation_id() {
  char buf[64];
  auto hex = crypto::random_hex(16);
  std::snprintf(buf, sizeof(buf), "%013lld-%s", static_cast<long long>(now_epoch_ms()), hex.c_str());
  return std::string(buf);
}

int64_t now_epoch_ms() {
  using namespace std::chrono;
  return duration_cast<milliseconds>(system_clock::now().time_since_epoch()).count();
}

std::string now_iso8601_utc() {
  auto now = std::chrono::system_clock::now();
  auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(now.time_since_epoch()) % 1000;
  std::time_t t = std::chrono::system_clock::to_time_t(now);
  std::tm utc{};
  gmtime_r(&t, &utc);
  char buf[80];
  std::snprintf(buf, sizeof(buf), "%04d-%02d-%02dT%02d:%02d:%02d.%03lldZ",
                utc.tm_year + 1900, utc.tm_mon + 1, utc.tm_mday,
                utc.tm_hour, utc.tm_min, utc.tm_sec, static_cast<long long>(ms.count()));
  return std::string(buf);
}

}  // namespace sunshine
