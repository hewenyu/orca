#pragma once

#include "common/json_canon.hpp"
#include "storage/profile_store.hpp"

#include <functional>
#include <map>
#include <mutex>
#include <string>

namespace sunshine::storage {

json default_agent_slots();
json normalize_agent_slots(const json& slots);

class SettingsStore {
 public:
  explicit SettingsStore(ProfileStore& profile);
  void load();

  json get_settings(bool is_mobile = false) const;
  json update_settings(const json& patch, bool is_mobile, std::string& err_code, std::string& err_msg);
  json get_desktop_shell() const;

  json get_agent_launch() const;
  json mutate_agent_launch(const json& params);
  json get_quick_commands() const;
  json update_quick_commands(const json& params);

  // Keybindings backed by <profile>/keybindings.json (read fallback: ~/.orca/keybindings.json)
  json get_keybindings();
  json ensure_keybindings_file();
  json set_keybinding(const std::string& action_id, const json& bindings);
  std::string keybindings_path() const;

  uint64_t subscribe_settings(std::function<void(const json&)> cb);
  void unsubscribe_settings(uint64_t id);
  uint64_t subscribe_keybindings(std::function<void(const json&)> cb);
  void unsubscribe_keybindings(uint64_t id);

 private:
  void notify_settings();
  void notify_keybindings();

  ProfileStore& profile_;
  mutable std::mutex mu_;
  json settings_;
  json agent_launch_;
  json quick_commands_;
  json keybinding_overrides_;
  int64_t keybinding_gen_ = 1;
  std::map<uint64_t, std::function<void(const json&)>> settings_subs_;
  std::map<uint64_t, std::function<void(const json&)>> kb_subs_;
  uint64_t next_sub_ = 1;
};

}  // namespace sunshine::storage
