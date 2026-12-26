#pragma once

#include "agents/harness_process.hpp"
#include "agents/journal_engine.hpp"
#include "orchestration/worker_dock.hpp"

#include <atomic>

namespace sunshine::agents {

using Reply = std::function<bool(const json&)>;

struct AgentInteraction {
  AgentInteraction(const SessionMeta& meta, JournalEngine& j, orchestration::WorkerDock& d)
      : session_id(meta.session_id), mode(meta.mode), planning(meta.planning), journal(j), dock(d) {}
  void ask(const std::string& id, json body, const json& request, Reply reply);
  bool ask_form(const json& params, Reply reply);
  void retry(json activity);
  void clear_retry();
  void finish(const std::string& outcome, const std::string& error = "");
  void disconnected(const std::string& error);
  void delta(const std::string& id, const std::string& text);
  void flush(std::string id, const std::string& text = "", const json& checkpoint = nullptr);
  void flush_all();

  const std::string session_id;
  const std::string mode;
  std::atomic<bool> planning;
  JournalEngine& journal;
  orchestration::WorkerDock& dock;
  HarnessProcess process;
  std::atomic<bool> ready{false};
  std::atomic<bool> cancelling{false};
  std::atomic<bool> compacting{false};
  json models = json::array();
  std::mutex info_mu;
  json commands = json::array();

 private:
  bool retrying_ = false;
  std::map<std::string, std::string> chunks_;
  std::map<std::string, int64_t> last_publish_;
};

json prompt_option(const std::string& id, const std::string& label,
                   const std::string& description = "", const std::string& intent = "");
json question_choices(const json& questions, bool claude);
bool decode_answers(const json& reply, const json& questions, json& answers, bool claude);

}  // namespace sunshine::agents
