#pragma once

#include "common/json_canon.hpp"

#include <cstdint>

namespace sunshine::agents {

json claude_retry_activity(const json& frame, int64_t observed_at);
json codex_retry_activity(const json& error);

}  // namespace sunshine::agents
