#pragma once

#include "common/json_canon.hpp"

#include <optional>
#include <set>
#include <string>
#include <string_view>
#include <vector>

namespace sunshine::agents {

std::optional<bool> agy_step_failed(const std::string& slot, const std::string& session, std::string_view id);

class AgyNotices {
 public:
  struct Part {
    std::string id;
    std::string text;
    bool snapshot = false;
  };
  struct Ending {
    std::vector<Part> parts;
    std::string error;
  };

  std::vector<Part> accept(const json& update);
  Ending finish(bool cancelled, const std::string& slot, const std::string& session);

 private:
  struct Candidate {
    std::string id;
    std::string text;
    bool known;
  };
  std::vector<Part> take_text();
  std::set<std::string> seen_;
  std::set<std::string> pending_ids_;
  std::vector<Candidate> pending_;
  bool open_line_ = false;
};

}  // namespace sunshine::agents
