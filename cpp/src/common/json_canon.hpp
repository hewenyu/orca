#pragma once

#include <nlohmann/json.hpp>
#include <string>

namespace sunshine {

using json = nlohmann::json;

// Produces canonical JSON matching JS sorted-key JSON.stringify with undefined omitted.
std::string canonical_json(const json& value);
std::string canonical_sha256(const json& value);
// Escapes string values without trailing whitespace for agentSession.send body hashing.
std::string trim_end(std::string_view s);
std::string trim(std::string_view s);

}  // namespace sunshine
