#include "storage/secret_vault.hpp"

#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "common/uuid.hpp"
#include "crypto/crypto.hpp"

#include <cstring>

namespace sunshine::storage {

namespace {
constexpr std::string_view kVaultAad = "Sunshine host vault v1";
}

SecretVault::SecretVault(std::string profile_dir)
    : profile_dir_(std::move(profile_dir)),
      bindings_path_(fs::join_path(profile_dir_, brand::kSecretBindingsFile)),
      key_path_(fs::join_path(profile_dir_, "host-vault.key")) {}

void SecretVault::load() {
  std::lock_guard<std::mutex> lock(mu_);
  ensure_host_key();
  bindings_ = json::object();
  if (auto raw = fs::read_file(bindings_path_)) {
    try {
      auto j = json::parse(*raw);
      if (j.is_object()) bindings_ = j;
    } catch (...) {}
  }
}

void SecretVault::ensure_host_key() {
  if (auto raw = fs::read_file(key_path_)) {
    if (auto k = crypto::hex_decode(trim(*raw)); k && k->size() == 32) {
      std::memcpy(key_.data(), k->data(), 32);
      return;
    }
  }
  crypto::fill_random(key_);
  fs::write_secure_file_atomic(key_path_, crypto::hex_encode(key_) + "\n");
}

void SecretVault::save() const {
  fs::write_secure_file_atomic(bindings_path_, bindings_.dump(2));
}

std::string SecretVault::encrypt_value(const std::string& plain) const {
  std::array<uint8_t, 12> iv{};
  crypto::fill_random(iv);
  auto sealed = crypto::aes256_gcm_seal(
      key_, iv,
      std::span<const uint8_t>(reinterpret_cast<const uint8_t*>(kVaultAad.data()), kVaultAad.size()),
      std::span<const uint8_t>(reinterpret_cast<const uint8_t*>(plain.data()), plain.size()));
  crypto::Bytes blob;
  blob.insert(blob.end(), sealed.iv.begin(), sealed.iv.end());
  blob.insert(blob.end(), sealed.tag.begin(), sealed.tag.end());
  blob.insert(blob.end(), sealed.ct.begin(), sealed.ct.end());
  return crypto::base64_encode(blob);
}

std::string SecretVault::decrypt_value(const std::string& sealed_b64) const {
  auto blob = crypto::base64_decode(sealed_b64);
  if (!blob || blob->size() < 28) return "";
  std::span<const uint8_t> sp(*blob);
  auto pt = crypto::aes256_gcm_open(
      key_, sp.subspan(0, 12), sp.subspan(12, 16),
      std::span<const uint8_t>(reinterpret_cast<const uint8_t*>(kVaultAad.data()), kVaultAad.size()),
      sp.subspan(28));
  if (!pt) return "";
  return std::string(reinterpret_cast<const char*>(pt->data()), pt->size());
}

json SecretVault::list_bindings(const std::string& project_id) const {
  std::lock_guard<std::mutex> lock(mu_);
  json arr = json::array();
  if (bindings_.contains(project_id) && bindings_[project_id].is_object()) {
    for (auto it = bindings_[project_id].begin(); it != bindings_[project_id].end(); ++it) {
      arr.push_back({
          {"name", it.key()},
          {"kind", it.value().value("kind", "host-vault")},
          {"available", true},
          {"updatedAt", it.value().value("updatedAt", int64_t(0))}});
    }
  }
  return {{"bindings", arr}, {"vaultAvailable", true}, {"protection", "host-key-aes256-gcm"}};
}

json SecretVault::set_binding(const std::string& project_id, const std::string& name,
                              const std::string& value, const std::string& kind) {
  std::lock_guard<std::mutex> lock(mu_);
  if (!bindings_.contains(project_id)) bindings_[project_id] = json::object();
  bindings_[project_id][name] = {
      {"kind", kind},
      {"sealed", encrypt_value(value)},
      {"updatedAt", now_epoch_ms()}};
  save();
  return {{"ok", true}, {"name", name}, {"kind", kind}};
}

json SecretVault::delete_binding(const std::string& project_id, const std::string& name) {
  std::lock_guard<std::mutex> lock(mu_);
  if (bindings_.contains(project_id)) {
    bindings_[project_id].erase(name);
    save();
  }
  return {{"ok", true}};
}

json SecretVault::check_readiness(const std::string& project_id, const json& declarations) const {
  std::lock_guard<std::mutex> lock(mu_);
  json entries = json::array();
  bool all_ready = true;
  if (declarations.is_array()) {
    for (const auto& d : declarations) {
      std::string name = d.is_object() ? d.value("name", "") : "";
      if (name.empty()) continue;
      bool bound = bindings_.contains(project_id) && bindings_[project_id].contains(name);
      if (!bound) all_ready = false;
      entries.push_back({{"name", name}, {"status", bound ? "resolved" : "missing"}});
    }
  }
  return {{"vaultAvailable", true}, {"ready", all_ready}, {"entries", entries}};
}

std::map<std::string, std::string> SecretVault::resolve_env_for_project(const std::string& project_id) const {
  std::map<std::string, std::string> out;
  std::lock_guard<std::mutex> lock(mu_);
  if (!bindings_.contains(project_id) || !bindings_[project_id].is_object()) return out;
  for (auto it = bindings_[project_id].begin(); it != bindings_[project_id].end(); ++it) {
    std::string val = decrypt_value(it.value().value("sealed", ""));
    if (!val.empty()) out[it.key()] = std::move(val);
  }
  return out;
}

}  // namespace sunshine::storage
