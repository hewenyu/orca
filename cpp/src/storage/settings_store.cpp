#include "storage/settings_store.hpp"

#include "agents/launch_environment.hpp"
#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "common/process.hpp"
#include "net/mobile_e2ee_listener.hpp"

#include <algorithm>
#include <cstdlib>
#include <vector>

namespace sunshine::storage {

json default_agent_slots() {
  return json::array({
      {{"id", "agy-leader"},
       {"name", "Leader (agy)"},
       {"harness", "agy"},
       {"role", "leader"},
       {"isDictator", true},
       {"responsibilities", "Coordinate tasks, delegate to workers, and audit results."},
       {"preferenceNote", ""}},
      {{"id", "claude-engineer"},
       {"name", "Engineer (Claude Code)"},
       {"harness", "claude"},
       {"role", "worker"},
       {"isDictator", false},
       {"responsibilities", "Implement scoped engineering changes."},
       {"preferenceNote", ""}},
      {{"id", "codex-auditor"},
       {"name", "Auditor (Codex)"},
       {"harness", "codex"},
       {"role", "worker"},
       {"isDictator", false},
       {"responsibilities", "Perform read-only adversarial audits and verification."},
       {"preferenceNote", ""}}});
}

json normalize_agent_slots(const json& raw) {
  if (!raw.is_array() || raw.empty()) return default_agent_slots();
  json out = json::array();
  bool found_leader = false;
  for (const auto& s : raw) {
    if (!s.is_object()) continue;
    std::string id = trim(s.value("id", ""));
    if (id.empty()) continue;
    std::string harness = s.value("harness", "codex");
    if (harness == "antigravity") harness = "agy";
    if (harness != "agy" && harness != "claude" && harness != "codex") continue;
    std::string role = s.value("role", "worker");
    if (role == "dictator") role = "leader";
    if (role == "leader") {
      if (found_leader) role = "worker";
      else found_leader = true;
    } else {
      role = "worker";
    }
    json slot = {
        {"id", id},
        {"name", trim(s.value("name", id))},
        {"harness", harness},
        {"role", role},
        {"isDictator", role == "leader"},
        {"responsibilities", s.value("responsibilities", "")},
        {"preferenceNote", s.value("preferenceNote", "")}};
    if (s.contains("launchConfig") && s["launchConfig"].is_object()) {
      slot["launchConfig"] = s["launchConfig"];
    }
    out.push_back(std::move(slot));
  }
  if (out.empty()) return default_agent_slots();
  if (!found_leader) {
    out[0]["role"] = "leader";
    out[0]["isDictator"] = true;
  }
  return out;
}

namespace {

std::string shell_path(const std::string& name) {
  if (name.empty() || name.size() > 4096 || name.find_first_of("\r\n\0", 0, 3) != name.npos) return {};
  if (name.find('/') != name.npos && name.front() != '/') return {};
  auto resolved = proc::find_executable_in_path(name);
  return resolved.starts_with("/") ? resolved : "";
}

bool valid_shell(const json& profile) {
  if (!profile.is_object() || !profile.contains("path") || !profile["path"].is_string()) return false;
  auto name = trim(profile.value("path", ""));
  if (!name.empty() && shell_path(name).empty()) return false;
  if (!profile.contains("args") || profile["args"].is_null()) return true;
  const auto& args = profile.at("args");
  return args.is_array() && args.size() <= 128 && std::all_of(args.begin(), args.end(), [](const json& arg) {
    if (!arg.is_string()) return false;
    auto& value = arg.get_ref<const std::string&>();
    return value.size() <= 8192 && value.find_first_of("\r\n\0", 0, 3) == value.npos;
  });
}

std::string detect_system_shell() {
  if (const char* s = std::getenv("SHELL"); s && !shell_path(s).empty()) return shell_path(s);
#if defined(__APPLE__)
  return "/bin/zsh";
#else
  return "/bin/bash";
#endif
}

json default_settings() {
  return {
      {"machineName", "Sunshine"},
      {"floatingTerminalEnabled", false},
      {"nestWorkspaces", false},
      {"nestedWorkerMaxDepth", brand::kStrictTwoLayerMaxDepth},
      {"terminalScopeHistoryByWorktree", true},
      {"terminalThemeLight", "Solarized Light"},
      {"terminalThemeDark", "Dracula"},
      {"agentStatusHooksEnabled", true},
      {"agentDefaultSurface", "terminal"},
      {"orchestrationWorkerAutoReleaseEnabled", true},
      {"nativeChatQueueFollowUps", false},
      {"nativeChatInheritShellEnvironment", true},
      {"nativeChatShellEnvironmentVariables", json::array()},
      {"nativeChatInlineVisuals", false},
      {"nativeChatPromptSuggestions", false},
      {"sourceControlGroupOrder", "staged-first"},
      {"sourceControlCompareAgainstUpstream", false},
      {"desktopShell", {{"system", detect_system_shell()}, {"path", ""}, {"args", nullptr}}},
      {"desktopExperiments",
       {{"agentHibernation", false}, {"idleMinutes", 5}, {"sharedCodex", false}}},
      {"desktopSourceControl", {{"ai", {{"enabled", false}}}}},
      {"personalAgentSlots", default_agent_slots()},
      {"workspaceCleanupRules",
       {{"merged", false}, {"unchanged", false}, {"inactive", false}, {"orchestration-workers", true}}}};
}

}  // namespace

SettingsStore::SettingsStore(ProfileStore& profile) : profile_(profile) {}

std::string SettingsStore::keybindings_path() const {
  return fs::join_path(profile_.profile_dir(), brand::kKeybindingsFile);
}

void SettingsStore::load() {
  std::lock_guard<std::mutex> lock(mu_);
  json def = default_settings();
  settings_ = profile_.load_document("settings", def);
  if (!settings_.is_object()) settings_ = def;
  for (auto it = def.begin(); it != def.end(); ++it) {
    if (!settings_.contains(it.key())) settings_[it.key()] = it.value();
  }
  settings_["nestedWorkerMaxDepth"] = brand::kStrictTwoLayerMaxDepth;
  settings_["personalAgentSlots"] = normalize_agent_slots(settings_["personalAgentSlots"]);
  settings_["nativeChatInheritShellEnvironment"] = settings_["nativeChatInheritShellEnvironment"] != false;
  auto& names = settings_["nativeChatShellEnvironmentVariables"];
  names = agents::normalized_shell_names(names);
  auto& shell = settings_["desktopShell"];
  if (!shell.is_object() || !shell.contains("path") || !shell["path"].is_string()) shell = def["desktopShell"];
  shell["system"] = detect_system_shell();
  agent_launch_ = profile_.load_document("agentLaunch", json::object());
  quick_commands_ = profile_.load_document("terminalQuickCommands", json::array());

  keybinding_overrides_ = json::object();
  std::string kp = keybindings_path();
  std::string fallback = fs::join_path(fs::join_path(fs::home_dir(), ".orca"), "keybindings.json");
  auto raw = fs::read_file(kp);
  if (!raw) raw = fs::read_file(fallback);
  if (raw) {
    try {
      auto j = json::parse(*raw);
      if (j.is_object()) keybinding_overrides_ = j;
    } catch (...) {}
  }
}

json SettingsStore::get_settings(bool is_mobile) const {
  std::lock_guard<std::mutex> lock(mu_);
  json s = is_mobile ? net::MobileE2eeListener::redact_settings_for_mobile(settings_) : settings_;
  return {{"settings", s}};
}

json SettingsStore::get_desktop_shell() const {
  std::lock_guard<std::mutex> lock(mu_);
  auto profile = settings_.at("desktopShell");
  auto name = profile.value("path", "");
  if (!name.empty()) {
    auto resolved = shell_path(name);
    if (resolved.empty() || !valid_shell(profile)) return nullptr;
    profile["path"] = std::move(resolved);
  }
  return profile;
}

json SettingsStore::update_settings(const json& patch, bool is_mobile,
                                    std::string& err_code, std::string& err_msg) {
  if (!patch.is_object()) {
    err_code = "bad_request";
    err_msg = "Settings patch must be an object";
    return json();
  }
  if (patch.contains("desktopShell") && !valid_shell(patch.at("desktopShell"))) {
    err_code = "invalid_argument";
    err_msg = "Choose an executable shell on this computer.";
    return nullptr;
  }
  if (is_mobile) {
    for (auto it = patch.begin(); it != patch.end(); ++it) {
      if (net::MobileE2eeListener::is_desktop_only_setting_key(it.key())) {
        err_code = "forbidden";
        err_msg = "Desktop setting cannot be modified from mobile: " + it.key();
        return json();
      }
    }
  }
  json res;
  {
    std::lock_guard<std::mutex> lock(mu_);
    for (auto it = patch.begin(); it != patch.end(); ++it) {
      if (it.key() == "nestedWorkerMaxDepth") {
        // Strict two-layer invariant: always clamped to 1.
        settings_["nestedWorkerMaxDepth"] = brand::kStrictTwoLayerMaxDepth;
      } else if (it.key() == "personalAgentSlots") {
        settings_["personalAgentSlots"] = normalize_agent_slots(it.value());
      } else if (it.key() == "nativeChatShellEnvironmentVariables") {
        settings_[it.key()] = agents::normalized_shell_names(it.value());
      } else if (it.key() == "nativeChatInheritShellEnvironment") {
        settings_[it.key()] = it.value() != false;
      } else if (it.key() == "desktopShell" && it.value().is_object()) {
        std::string sp = trim(it.value().value("path", ""));
        settings_["desktopShell"] = {
            {"system", detect_system_shell()},
            {"path", sp},
            {"args", sp.empty() ? json(nullptr) : it.value().value("args", json(nullptr))}};
      } else {
        settings_[it.key()] = it.value();
      }
    }
    profile_.save_document("settings", settings_);
    json s = is_mobile ? net::MobileE2eeListener::redact_settings_for_mobile(settings_) : settings_;
    res = {{"settings", s}};
  }
  notify_settings();
  return res;
}

json SettingsStore::get_agent_launch() const {
  std::lock_guard<std::mutex> lock(mu_);
  return {{"settings", agent_launch_}};
}

json SettingsStore::mutate_agent_launch(const json& params) {
  std::lock_guard<std::mutex> lock(mu_);
  if (params.is_object()) {
    for (auto it = params.begin(); it != params.end(); ++it) {
      agent_launch_[it.key()] = it.value();
    }
    profile_.save_document("agentLaunch", agent_launch_);
  }
  return {{"settings", agent_launch_}};
}

json SettingsStore::get_quick_commands() const {
  std::lock_guard<std::mutex> lock(mu_);
  return {{"terminalQuickCommands", quick_commands_}, {"commands", quick_commands_}};
}

json SettingsStore::update_quick_commands(const json& params) {
  std::lock_guard<std::mutex> lock(mu_);
  if (params.contains("commands") && params["commands"].is_array()) {
    quick_commands_ = params["commands"];
  } else if (params.contains("terminalQuickCommands") && params["terminalQuickCommands"].is_array()) {
    quick_commands_ = params["terminalQuickCommands"];
  }
  profile_.save_document("terminalQuickCommands", quick_commands_);
  return {{"terminalQuickCommands", quick_commands_}, {"commands", quick_commands_}};
}

json SettingsStore::get_keybindings() {
  std::lock_guard<std::mutex> lock(mu_);
  return {{"path", keybindings_path()}, {"overrides", keybinding_overrides_}, {"generation", keybinding_gen_}, {"warnings", json::array()}};
}

json SettingsStore::ensure_keybindings_file() {
  std::string kp = keybindings_path();
  if (!fs::path_exists(kp)) {
    std::lock_guard<std::mutex> lock(mu_);
    fs::write_file_atomic(kp, keybinding_overrides_.dump(2), 0600);
  }
  return get_keybindings();
}

json SettingsStore::set_keybinding(const std::string& action_id, const json& bindings) {
  json res;
  {
    std::lock_guard<std::mutex> lock(mu_);
    if (bindings.is_null()) keybinding_overrides_.erase(action_id);
    else keybinding_overrides_[action_id] = bindings;
    ++keybinding_gen_;
    fs::write_file_atomic(keybindings_path(), keybinding_overrides_.dump(2), 0600);
    res = {{"path", keybindings_path()}, {"overrides", keybinding_overrides_}, {"generation", keybinding_gen_}};
  }
  notify_keybindings();
  return res;
}

uint64_t SettingsStore::subscribe_settings(std::function<void(const json&)> cb) {
  std::lock_guard<std::mutex> lock(mu_);
  uint64_t id = next_sub_++;
  settings_subs_[id] = std::move(cb);
  return id;
}

void SettingsStore::unsubscribe_settings(uint64_t id) {
  std::lock_guard<std::mutex> lock(mu_);
  settings_subs_.erase(id);
}

uint64_t SettingsStore::subscribe_keybindings(std::function<void(const json&)> cb) {
  std::lock_guard<std::mutex> lock(mu_);
  uint64_t id = next_sub_++;
  kb_subs_[id] = std::move(cb);
  return id;
}

void SettingsStore::unsubscribe_keybindings(uint64_t id) {
  std::lock_guard<std::mutex> lock(mu_);
  kb_subs_.erase(id);
}

void SettingsStore::notify_settings() {
  std::vector<std::function<void(const json&)>> cbs;
  json payload;
  {
    std::lock_guard<std::mutex> lock(mu_);
    payload = {{"type", "changed"}, {"settings", settings_}};
    for (auto& [_, cb] : settings_subs_) cbs.push_back(cb);
  }
  for (auto& cb : cbs) cb(payload);
}

void SettingsStore::notify_keybindings() {
  std::vector<std::function<void(const json&)>> cbs;
  json payload;
  {
    std::lock_guard<std::mutex> lock(mu_);
    payload = {{"type", "changed"}, {"path", keybindings_path()}, {"overrides", keybinding_overrides_}, {"generation", keybinding_gen_}};
    for (auto& [_, cb] : kb_subs_) cbs.push_back(cb);
  }
  for (auto& cb : cbs) cb(payload);
}

}  // namespace sunshine::storage
