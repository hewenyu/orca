#pragma once

#include "common/json_canon.hpp"
#include "common/process.hpp"

#include <set>
#include <string>
#include <string_view>

namespace sunshine::agents {

struct ShellPolicy {
  bool inherit_all = true;
  std::set<std::string> names;
  bool operator==(const ShellPolicy&) const = default;
};

json normalized_shell_names(const json& value);
ShellPolicy shell_policy(const json& settings);
std::string agent_search_path();
std::string agent_executable(const std::string& name, std::string_view path = agent_search_path());
proc::ExecOptions chat_environment(const ShellPolicy& policy);
std::string launch_variable(const proc::ExecOptions& options, const std::string& key);
void strip_parent_session(proc::ExecOptions& options);

}  // namespace sunshine::agents
