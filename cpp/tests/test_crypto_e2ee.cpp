#include "crypto/crypto.hpp"
#include "net/mobile_e2ee_listener.hpp"

#include <cstring>
#include <string>
#include <vector>

extern void report_failure(const char* file, int line, const std::string& expr);
#define CHECK(cond) do { if (!(cond)) report_failure(__FILE__, __LINE__, #cond); } while (0)

void run_crypto_e2ee_tests() {
  using namespace sunshine;
  auto h = crypto::sha256_hex("abc");
  CHECK(h == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

  // AES-256-GCM round-trip + tamper detection.
  std::array<uint8_t, 32> key{};
  for (size_t i = 0; i < 32; ++i) key[i] = static_cast<uint8_t>(i + 1);
  auto iv = crypto::random_bytes(12);
  std::string aad = "Sunshine phone hosts v1";
  std::string pt = "secret host vault payload";
  auto sealed = crypto::aes256_gcm_seal(
      key, iv,
      std::span<const uint8_t>(reinterpret_cast<const uint8_t*>(aad.data()), aad.size()),
      std::span<const uint8_t>(reinterpret_cast<const uint8_t*>(pt.data()), pt.size()));
  auto opened = crypto::aes256_gcm_open(
      key, sealed.iv, sealed.tag,
      std::span<const uint8_t>(reinterpret_cast<const uint8_t*>(aad.data()), aad.size()),
      sealed.ct);
  CHECK(opened.has_value());
  CHECK(std::string(opened->begin(), opened->end()) == pt);
  auto bad_aad = crypto::aes256_gcm_open(
      key, sealed.iv, sealed.tag,
      std::span<const uint8_t>(reinterpret_cast<const uint8_t*>("wrong"), 5),
      sealed.ct);
  CHECK(!bad_aad.has_value());

  // Mobile E2EE v2 full handshake + XSalsa20-Poly1305 & AES-256-GCM round-trip.
  auto host_kp = crypto::x25519_keypair();
  auto client_kp = crypto::x25519_keypair();
  std::array<uint8_t, 32> cnonce{}, dnonce{};
  auto cr = crypto::random_bytes(32);
  auto dr = crypto::random_bytes(32);
  std::memcpy(cnonce.data(), cr.data(), 32);
  std::memcpy(dnonce.data(), dr.data(), 32);

  for (const std::string& proto : {"sunshine-mobile-e2ee", "orca-mobile-e2ee"}) {
    auto hello = net::E2eeV2Session::make_hello(client_kp, cnonce, proto, "direct", {"xsalsa20-poly1305"});
    net::E2eeV2Session srv, cli;
    auto ready = srv.accept_hello(hello, host_kp, dnonce);
    CHECK(ready.has_value());
    CHECK(cli.accept_ready(hello, *ready, client_kp, host_kp.public_key));
    CHECK(cli.schedule.session_id == srv.schedule.session_id);

    std::string ct = cli.seal_text(R"({"method":"status.get"})", true);
    auto dec = srv.open_text(ct, true);
    CHECK(dec.has_value() && *dec == R"({"method":"status.get"})");
    // Replay rejection (same frame reopened fails counter check).
    CHECK(!srv.open_text(ct, true).has_value());
  }

  // Mobile settings redaction.
  CHECK(net::MobileE2eeListener::is_desktop_only_setting_key("desktopExperiments"));
  CHECK(net::MobileE2eeListener::is_desktop_only_setting_key("personalAgentSlots"));
  CHECK(net::MobileE2eeListener::is_desktop_only_setting_key("nativeChatInheritShellEnvironment"));
  CHECK(net::MobileE2eeListener::is_desktop_only_setting_key("nativeChatShellEnvironmentVariables"));
  CHECK(!net::MobileE2eeListener::is_desktop_only_setting_key("machineName"));
  CHECK(!net::MobileE2eeListener::is_mobile_rpc_allowed("pairing.pairedDesktop.createOffer"));
}
