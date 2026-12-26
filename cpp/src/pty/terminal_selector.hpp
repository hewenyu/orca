#pragma once

#include "common/json_canon.hpp"

namespace sunshine::pty {

// The dispatch guard and the writer must select the very same PTY.
inline std::string terminal_selector(const json& params) {
  std::string handle;
  for (auto key : {"terminal", "handle", "terminalHandle", "ptyId"}) {
    if (!params.contains(key)) continue;
    if (!params.at(key).is_string()) return {};
    auto candidate = params.at(key).get<std::string>();
    if (candidate.empty() || (!handle.empty() && handle != candidate)) return {};
    handle = std::move(candidate);
  }
  return handle;
}
}  // namespace sunshine::pty
