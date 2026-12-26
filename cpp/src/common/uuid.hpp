#pragma once

#include <cstdint>
#include <string>

namespace sunshine {

std::string generate_uuid_v4();
std::string generate_client_operation_id();
int64_t now_epoch_ms();
std::string now_iso8601_utc();

}  // namespace sunshine
