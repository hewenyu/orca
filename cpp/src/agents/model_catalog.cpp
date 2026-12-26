#include "agents/model_catalog.hpp"

#include "agents/codex_appserver_adapter.hpp"
#include "agents/harness_process.hpp"
#include "common/uuid.hpp"

#include <algorithm>
#include <set>
#include <sstream>

namespace sunshine::agents {
namespace {
using namespace std::chrono_literals;

json list_codex(const std::string& bin, const proc::ExecOptions& options, CatalogQuery query) {
  HarnessProcess process;
  std::string error;
  std::vector<std::string> extra{"-c", "approval_policy=\"on-request\""};
  if (query == CatalogQuery::models) extra.insert(extra.end(), {"-c", "features.plugins=false"});
  auto args = CodexAppServerAdapter::build_launch_args({"sunshine-tui"}, extra);
  if (!process.start(bin, args, options, [](const json&) {}, [](const std::string&) {}, error)) return {};
  auto deadline = std::chrono::steady_clock::now() + 20s;
  json result;
  auto call = [&](const std::string& method, const json& params) {
    auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(deadline - std::chrono::steady_clock::now());
    return ms.count() > 0 && !options.cancel->load() &&
        process.call(rpc_message(process.next_id(), method, params), result, error,
                     static_cast<int>(ms.count()), options.cancel);
  };
  if (!call("initialize", CodexAppServerAdapter::build_initialize_params()) ||
      !process.send({{"jsonrpc", "2.0"}, {"method", "initialized"}})) return {};
  if (query == CatalogQuery::skills) {
    return fetch_codex_skills(process, options.cwd, launch_variable(options, "CODEX_HOME"), false, options.cancel);
  }
  json entries = json::array(), params = json::object();
  std::set<std::string> cursors;
  for (;;) {
    if (!call("model/list", params) || !result.contains("data") || !result["data"].is_array()) return {};
    for (auto& entry : result["data"]) {
      if (entries.size() >= 2048) return {};
      entries.push_back(std::move(entry));
    }
    auto next = string_field(result, "nextCursor");
    if (next.empty()) break;
    if (cursors.size() >= 32 || !cursors.insert(next).second) return {};
    params["cursor"] = next;
  }
  return codex_model_options(entries);
}

json list_claude(const std::string& bin, proc::ExecOptions options) {
  const auto id = generate_uuid_v4();
  options.stdin_data = json{{"type", "control_request"}, {"request_id", id},
                            {"request", {{"subtype", "list_models"}}}}.dump() + "\n";
  auto reply = proc::run_sync(bin, {"-p", "--input-format", "stream-json", "--output-format", "stream-json",
                                    "--verbose", "--strict-mcp-config", "--settings", R"({"disableAllHooks":true})"},
                              options);
  if (reply.exit_code || reply.timed_out || reply.cancelled || reply.spawn_failed) return {};
  std::istringstream lines(reply.stdout_data);
  for (std::string line; std::getline(lines, line);) {
    auto frame = json::parse(line, nullptr, false);
    if (string_field(frame, "type") != "control_response") continue;
    const auto& body = frame.at("response");
    if (string_field(body, "request_id") != id || string_field(body, "subtype") != "success") continue;
    return claude_model_options(body.at("response").at("models"));
  }
  return {};
}

json list_agy(const std::string& bin, const proc::ExecOptions& options) {
  auto reply = proc::run_sync(bin, {"models"}, options);
  if (reply.exit_code || reply.timed_out || reply.cancelled || reply.spawn_failed) return {};
  std::istringstream lines(reply.stdout_data);
  json available = json::array();
  for (std::string line; std::getline(lines, line);) {
    if (line.ends_with('\r')) line.pop_back();
    auto tab = line.find('\t');
    if (!tab || tab == std::string::npos || tab + 1 == line.size() || line.find('\t', tab + 1) != std::string::npos) continue;
    if (available.size() >= 2048) return {};
    available.push_back({{"modelId", line.substr(0, tab)}, {"name", line.substr(tab + 1)}});
  }
  return agy_model_options({{"availableModels", available}});
}

json probe_catalog(const std::string& agent, const std::string& cwd, const ShellPolicy& policy,
                   std::atomic<bool>& stop, CatalogQuery query) {
  auto options = chat_environment(policy);
  auto bin = agent_executable(agent == "antigravity" ? "agy" : agent, options.env_override.at("PATH"));
  if (bin.empty() || stop.load()) return {};
  options.cwd = cwd;
  options.timeout_ms = 20000;
  options.max_output_bytes = 2 * 1024 * 1024;
  options.cancel = &stop;
  if (agent == "codex") return list_codex(bin, options, query);
  if (agent == "claude") return list_claude(bin, options);
  options.env_override["AGY_CLI_DISABLE_AUTO_UPDATE"] = "true";
  return list_agy(bin, options);
}

}  // namespace

ModelCatalog::~ModelCatalog() { stop(); }

void ModelCatalog::stop() {
  std::vector<std::future<void>> tasks;
  {
    std::lock_guard lock(mu_);
    if (stopping_.exchange(true)) return;
    tasks.swap(probes_);
    changed_.notify_all();
  }
  for (auto& task : tasks) task.wait();
}

json ModelCatalog::read(const std::string& agent, const std::string& cwd, const json& live_models, const ShellPolicy& policy,
                        bool relist, bool wait, const std::atomic<bool>* cancel, CatalogQuery query) {
  using namespace std::chrono_literals;
  const json unknown{{"origin", "unknown"}};
  if ((agent != "claude" && agent != "codex" && agent != "antigravity") || cwd.empty()) return unknown;
  std::unique_lock lock(mu_);
  if (stopping_.load()) return unknown;
  if (query == CatalogQuery::skills && agent != "codex") return unknown;
  auto key = std::make_tuple(agent, cwd, query);
  if (!entries_.contains(key) && entries_.size() >= 64) {
    auto oldest = entries_.end();
    for (auto it = entries_.begin(); it != entries_.end(); ++it) {
      if (!it->second->loading && (oldest == entries_.end() || it->second->expires < oldest->second->expires)) {
        oldest = it;
      }
    }
    if (oldest == entries_.end()) return unknown;
    entries_.erase(oldest);
  }
  auto& slot = entries_[key];
  if (!slot || slot->policy != policy) {
    slot = std::make_shared<Listing>();
    slot->policy = policy;
  }
  auto listing = slot;
  if (!listing->loading && !relist && listing->answer == unknown && !live_models.empty()) {
    return {{"origin", "live-session"}, {"models", live_models}, {"fetchedAt", now_epoch_ms()}};
  }
  if (!listing->loading && (relist || listing->expires <= Clock::now())) {
    std::erase_if(probes_, [](auto& task) { return task.wait_for(0ms) == std::future_status::ready; });
    if (probes_.size() >= 4) return listing->answer;
    listing->loading = true;
    try {
      probes_.push_back(std::async(std::launch::async, [this, agent, cwd, listing, policy, query] {
        json answer;
        try {
          auto rows = probe_catalog(agent, cwd, policy, stopping_, query);
          if (query == CatalogQuery::skills && rows.is_array()) {
            answer = {{"commands", std::move(rows)}};
          } else if (rows.is_array() && !rows.empty() && rows.dump().size() < 1024 * 1024) {
            answer = {{"origin", "probe"}, {"models", std::move(rows)}, {"fetchedAt", now_epoch_ms()}};
          }
        } catch (const std::exception&) {
          answer = nullptr;
        }
        std::lock_guard guard(mu_);
        const auto lifetime = query == CatalogQuery::skills ? 60s : 300s;
        listing->expires = Clock::now() + (answer.is_null() ? 10s : lifetime);
        if (!answer.is_null()) listing->answer = std::move(answer);
        listing->loading = false;
        changed_.notify_all();
      }));
    } catch (const std::system_error&) {
      listing->loading = false;
      return listing->answer;
    }
  }
  if (wait) {
    auto deadline = Clock::now() + 22s;
    while (listing->loading && !stopping_.load() && !(cancel && cancel->load()) && Clock::now() < deadline) {
      changed_.wait_for(lock, 100ms);
    }
  }
  auto result = listing->answer;
  if (listing->loading) {
    result["listingInProgress"] = true;
    if (wait) result["waitExpired"] = true;
  }
  return result;
}

}  // namespace sunshine::agents
