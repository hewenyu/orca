#pragma once

#include "common/json_canon.hpp"

#include <cstddef>

namespace sunshine::agents {

constexpr size_t kToolPreviewBytes = 16 * 1024;

json tool_payload(std::string text);
void limit_tool_details(json& item, size_t limit = kToolPreviewBytes);
void limit_running_output(json& body);
json claude_result(const json& block);
void update_acp_tool(json& body, const json& update);
json codex_file_diff(const json& entries);
json codex_tool_body(const json& item, const json& previous, bool done);

}  // namespace sunshine::agents
