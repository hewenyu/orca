#pragma once

#include "common/json_canon.hpp"

namespace sunshine::agents {

bool valid_skill_refs(const json& skills, bool allow_empty = false);
json picked_message_skills(const std::string& text, const json& skills, bool allow_commands = false);

}  // namespace sunshine::agents
