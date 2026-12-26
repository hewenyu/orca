#pragma once

#include <cstdint>
#include <string>
#include <string_view>

namespace sunshine {

std::string generate_uuid_v4();
std::string stable_uuid(std::string_view key);
std::string generate_client_operation_id();
int64_t now_epoch_ms();
std::string now_iso8601_utc();

}  // namespace sunshine
