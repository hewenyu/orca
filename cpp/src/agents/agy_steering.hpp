#pragma once

#include "common/json_canon.hpp"

#include <set>
#include <string>

namespace sunshine::agents {

class AgyReadPoint {
 public:
  void sent();
  void clear();
  void observe(const json& update);
  void interactive(const std::string& call);
  bool reached() const { return phase_ == Phase::reached; }

 private:
  enum class Phase { none, held, next, reached };
  void output();
  Phase phase_ = Phase::none;
  bool generating_ = true;
  bool output_ = false;
  bool open_ = false;
  bool text_ = false;
  bool quiet_ = false;
  std::string message_;
  std::set<std::string> calls_;
  std::set<std::string> prior_;
  std::set<std::string> seen_;
};

}  // namespace sunshine::agents
