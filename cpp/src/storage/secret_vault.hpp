#pragma once

#include "common/json_canon.hpp"

#include <array>
#include <map>
#include <mutex>
#include <string>

namespace sunshine::storage {

// Host-vault AES-256-GCM secret bindings persisted with mode 0600 in <profile>/project-secret-bindings.json.
// Never exposes secret plaintext in read/list/readiness RPCs; resolves only when injecting into a target PTY/process.
class SecretVault {
 public:
  explicit SecretVault(std::string profile_dir);
  void load();

  json list_bindings(const std::string& project_id) const;
  json set_binding(const std::string& project_id, const std::string& name,
                   const std::string& value, const std::string& kind = "host-vault");
  json delete_binding(const std::string& project_id, const std::string& name);
  json check_readiness(const std::string& project_id, const json& declarations) const;
  std::map<std::string, std::string> resolve_env_for_project(const std::string& project_id) const;

 private:
  void ensure_host_key();
  void save() const;
  std::string encrypt_value(const std::string& plain) const;
  std::string decrypt_value(const std::string& sealed_b64) const;

  std::string profile_dir_;
  std::string bindings_path_;
  std::string key_path_;
  std::array<uint8_t, 32> key_{};
  mutable std::mutex mu_;
  json bindings_;  // projectId -> name -> { kind, sealed, updatedAt }
};

}  // namespace sunshine::storage
