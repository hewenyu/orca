#pragma once

#include "common/json_canon.hpp"
#include "common/process.hpp"

#include <atomic>
#include <condition_variable>
#include <functional>
#include <memory>
#include <mutex>
#include <thread>

namespace sunshine::agents {

std::string string_field(const json& object, const std::string& name, const std::string& fallback = "");
std::string agent_executable(const std::string& name);
void set_session_environment(proc::ExecOptions& options, const std::string& profile,
                             const std::string& session_id, const std::string& workspace_id);
json rpc_message(int id, const std::string& method, const json& params);
std::string provider_error(const json& error);

class HarnessProcess {
 public:
  using Handler = std::function<void(const json&)>;
  using OnExit = std::function<void(const std::string&)>;

  ~HarnessProcess();
  bool start(const std::string& bin, const std::vector<std::string>& args,
             const proc::ExecOptions& opts, Handler handler, OnExit on_exit, std::string& err);
  bool send(const json& frame);
  bool call(const json& request, json& result, std::string& err, int timeout_ms = 20000,
            const std::atomic<bool>* cancel = nullptr);
  bool alive() const { return running_.load() && !stopping_.load(); }
  int next_id() { return next_id_.fetch_add(1); }
  void stop();

 private:
  void read_loop(Handler handler, OnExit on_exit);
  bool dispatch_response(const json& frame);

  proc::PipedChild child_;
  std::thread reader_;
  std::atomic<bool> running_{false};
  std::atomic<bool> stopping_{false};
  std::atomic<int> next_id_{1};
  std::mutex join_mu_;
  std::mutex write_mu_;
  std::mutex pending_mu_;
  std::condition_variable changed_;
  std::map<std::string, json> pending_;
  std::string exit_error_;
};

class SessionStartup {
 public:
  explicit SessionStartup(HarnessProcess& process) : process_(process) {}
  SessionStartup(const SessionStartup&) = delete;
  ~SessionStartup() {
    if (!adopted_) process_.stop();
  }
  void adopt() { adopted_ = true; }

 private:
  HarnessProcess& process_;
  bool adopted_ = false;
};

template <typename Session>
class SessionPool {
 public:
  std::shared_ptr<Session> get(const std::string& id) {
    std::lock_guard lock(mu_);
    const auto it = sessions_.find(id);
    return it == sessions_.end() ? nullptr : it->second;
  }

  bool running(const std::string& id) {
    auto session = get(id);
    return session && session->process.alive();
  }

  json info(const std::string& id) {
    auto session = get(id);
    if (!session) return json::object();
    std::lock_guard lock(session->info_mu);
    return {{"models", session->models}, {"commands", session->commands}};
  }

  bool add(const std::shared_ptr<Session>& session, SessionStartup& startup, std::string& err) {
    std::lock_guard lock(mu_);
    if (stopped_ || !session->process.alive() || !sessions_.emplace(session->session_id, session).second) {
      err = "Agent session closed during startup";
      return false;
    }
    startup.adopt();
    err.clear();
    return true;
  }

  void stop(const std::string& id) {
    std::shared_ptr<Session> old;
    {
      std::lock_guard lock(mu_);
      auto entry = sessions_.extract(id);
      if (entry.empty()) return;
      old = std::move(entry.mapped());
    }
    old->process.stop();
  }

  void stop_all() {
    std::map<std::string, std::shared_ptr<Session>> old;
    {
      std::lock_guard lock(mu_);
      stopped_ = true;
      old.swap(sessions_);
    }
    for (auto& [_, session] : old) session->process.stop();
  }

 private:
  std::mutex mu_;
  bool stopped_ = false;
  std::map<std::string, std::shared_ptr<Session>> sessions_;
};

}  // namespace sunshine::agents
