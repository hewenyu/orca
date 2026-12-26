#pragma once

#include "services/vault_transcript.hpp"

namespace sunshine::services::vault {

std::string composed_path(const std::string& path);
bool claude_placeholder(const json& frame, const json& message, const std::string& text);

class ClaudeSession {
 public:
  void observe(const json& obj, const std::string& type, Transcript& data);
  std::string bucket;

 private:
  std::string previous_cwd_;
  std::string custom_title_;
  std::string generated_title_;
  std::string timestamp_;
};

}  // namespace sunshine::services::vault
