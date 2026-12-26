#pragma once

#include "agents/launch_environment.hpp"

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <future>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <tuple>
#include <vector>

namespace sunshine::agents {

json codex_model_options(const json& entries);
json claude_model_options(const json& entries);
json agy_model_options(const json& models);

enum class CatalogQuery { models, skills };

class ModelCatalog {
 public:
  ~ModelCatalog();
  void stop();
  json read(const std::string& agent, const std::string& cwd, const json& live_models, const ShellPolicy& policy,
            bool relist, bool wait, const std::atomic<bool>* cancel, CatalogQuery query = CatalogQuery::models);

 private:
  using Clock = std::chrono::steady_clock;
  struct Listing {
    ShellPolicy policy;
    bool loading = false;
    Clock::time_point expires{};
    json answer{{"origin", "unknown"}};
  };

  std::atomic<bool> stopping_{false};
  std::mutex mu_;
  std::condition_variable changed_;
  std::map<std::tuple<std::string, std::string, CatalogQuery>, std::shared_ptr<Listing>> entries_;
  std::vector<std::future<void>> probes_;
};

}  // namespace sunshine::agents
