#pragma once

#include <string_view>

namespace sunshine::log {

enum class Level { Debug, Info, Warn, Error };

void set_level(Level lvl);
void debug(std::string_view msg);
void info(std::string_view msg);
void warn(std::string_view msg);
void error(std::string_view msg);

}  // namespace sunshine::log
