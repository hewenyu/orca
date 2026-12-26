#pragma once

#include "agents/harness_process.hpp"

#include <chrono>
#include <mutex>

namespace sunshine::agents {

// A valid empty report means the provider has no enabled skills. A failed probe is null.
json fetch_codex_skills(HarnessProcess& process, const std::string& cwd, const std::string& home,
                        bool reload, const std::atomic<bool>* cancel);
void append_codex_skills(json& input, const json& body, const json& available);

class CodexSkills {
 public:
  std::string home;
  // Called from the process reader. Never wait for an RPC from that thread.
  void invalidate() { dirty_ = true; }
  json read(HarnessProcess& process, const std::string& cwd, const std::atomic<bool>* cancel = nullptr);

 private:
  std::mutex mu_;
  std::atomic<bool> dirty_{false};
  std::chrono::steady_clock::time_point expires_{};
  json rows_ = json::array();
};

}  // namespace sunshine::agents
