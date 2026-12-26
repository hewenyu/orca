#pragma once

#include "common/json_canon.hpp"
#include "crypto/crypto.hpp"
#include "net/http_ws_server.hpp"

#include <array>
#include <atomic>
#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <set>
#include <string>
#include <vector>

namespace sunshine::net {

struct E2eeKeySchedule {
  std::array<uint8_t, 32> mobile_to_desktop_key{};
  std::array<uint8_t, 32> desktop_to_mobile_key{};
  std::array<uint8_t, 32> session_id{};
  std::array<uint8_t, 32> transcript_hash{};
  std::string transcript_hash_b64;
};

struct E2eeV2Session {
  std::string protocol;  // "sunshine-mobile-e2ee" or "orca-mobile-e2ee"
  std::string cipher = "xsalsa20-poly1305";
  E2eeKeySchedule schedule;
  uint64_t inbound_counter = 0;
  uint64_t outbound_counter = 0;

  // Server side: validates e2ee_hello, computes e2ee_ready + key schedule.
  std::optional<json> accept_hello(const json& hello,
                                   const crypto::X25519KeyPair& host_kp,
                                   const std::array<uint8_t, 32>& desktop_nonce);
  // Client side (used by C++ tests / CLI): builds hello and accepts ready.
  static json make_hello(const crypto::X25519KeyPair& client_kp,
                         const std::array<uint8_t, 32>& client_nonce,
                         const std::string& protocol = "sunshine-mobile-e2ee",
                         const std::string& transport = "direct",
                         const std::vector<std::string>& ciphers = {});
  bool accept_ready(const json& hello,
                    const json& ready,
                    const crypto::X25519KeyPair& client_kp,
                    const std::array<uint8_t, 32>& pinned_host_pub);

  // Framing helpers; direction matches sender ('m2d' for mobile->desktop, 'd2m' for desktop->mobile).
  crypto::Bytes seal_bytes(std::span<const uint8_t> payload, bool mobile_to_desktop, bool is_binary);
  std::optional<crypto::Bytes> open_bytes(std::span<const uint8_t> frame, bool mobile_to_desktop, bool is_binary);

  std::string seal_text(std::string_view plaintext, bool mobile_to_desktop);
  std::optional<std::string> open_text(std::string_view frame_b64, bool mobile_to_desktop);
};

struct PairedDeviceRecord {
  std::string device_id;
  std::string name;
  std::string scope = "mobile";
  std::string token_hash;
  std::string exchange_token_hash;
  int64_t offer_expires_at = 0;
  int64_t first_signed_in_at = 0;
  int64_t created_at = 0;
  int64_t revoked_at = 0;
  int credential_revision = 1;
};

struct MobilePeerAuth {
  std::string device_id;
  std::string device_token;
  std::string scope = "mobile";
  bool is_ticket = false;
  std::vector<std::string> client_capabilities;
};

class MobileE2eeListener {
 public:
  using RpcCallback = std::function<void(const WsConnectionPtr&,
                                         const MobilePeerAuth&,
                                         const json& req,
                                         std::function<void(const json& resp)> reply,
                                         std::function<void(const std::vector<uint8_t>& frame)> reply_bin)>;
  using CloseCallback = std::function<void(WsConnection::Id)>;

  MobileE2eeListener(std::string profile_dir, RpcCallback on_rpc, CloseCallback on_close = {});
  ~MobileE2eeListener();

  // Enumerates allowed non-public IPv4 interfaces (LAN / Tailscale / VPN).
  json list_network_interfaces() const;
  std::string active_address() const;
  std::string active_endpoint() const;
  bool start_on_address(const std::string& address, std::string& error_out);
  void stop();

  json create_offer(const std::string& address, bool rotate, std::string& error_out);
  json list_devices() const;
  json revoke_device(const std::string& device_id);
  json exchange_ticket(const std::string& device_id, const std::string& new_device_token, std::string& error_out);
  json get_direct_endpoints() const;

  void add_subscriber(std::function<void(const json&)> cb, uint64_t& id_out);
  void remove_subscriber(uint64_t id);

  // Validates whether device_token is currently active (called on every RPC so revoke is immediate).
  std::optional<PairedDeviceRecord> verify_token(const std::string& token, bool& is_ticket_out);
  void promote_exchange_token_if_needed(const std::string& token);

  static bool is_mobile_rpc_allowed(const std::string& method);
  static json redact_settings_for_mobile(const json& full_settings);
  static bool is_desktop_only_setting_key(const std::string& key);

  const crypto::X25519KeyPair& host_keypair() const { return host_kp_; }

 private:
  void load_or_create_keypair();
  void load_devices();
  void save_devices() const;
  void notify_subscribers();
  void handle_ws_open(WsConnectionPtr conn);
  void handle_ws_message(WsConnectionPtr conn, bool is_binary, std::string payload);
  void handle_ws_close(WsConnectionPtr conn, uint16_t code);

  struct ConnState {
    enum class Phase { WaitHello, WaitAuth, Authenticated };
    std::mutex mu;
    Phase phase = Phase::WaitHello;
    E2eeV2Session e2ee;
    MobilePeerAuth auth;
    int64_t connected_at = 0;
    int decrypt_failures = 0;
  };

  std::string profile_dir_;
  RpcCallback on_rpc_;
  CloseCallback on_close_;
  crypto::X25519KeyPair host_kp_{};

  mutable std::mutex mu_;
  std::vector<PairedDeviceRecord> devices_;
  std::string active_address_;
  uint16_t resolved_port_ = 6768;
  bool has_resolved_port_ = false;
  std::unique_ptr<HttpWsServer> server_;
  std::map<uint64_t, std::function<void(const json&)>> subscribers_;
  uint64_t next_sub_id_ = 1;
};

}  // namespace sunshine::net
