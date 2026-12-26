#pragma once

#include <string>
#include <string_view>

namespace sunshine::services::vault {

std::string agy_request(std::string_view text);
std::string agy_reply(std::string_view text, bool imported = false);

}  // namespace sunshine::services::vault
