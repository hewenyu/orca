#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <optional>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace sunshine::crypto {

using Bytes = std::vector<uint8_t>;

void fill_random(std::span<uint8_t> out);
Bytes random_bytes(size_t n);
std::string random_hex(size_t byte_len);

bool constant_time_equal(std::span<const uint8_t> a, std::span<const uint8_t> b);
bool constant_time_equal(std::string_view a, std::string_view b);

std::string hex_encode(std::span<const uint8_t> data);
std::optional<Bytes> hex_decode(std::string_view hex);

std::string base64_encode(std::span<const uint8_t> data);
std::optional<Bytes> base64_decode(std::string_view b64);
std::optional<Bytes> base64_decode_canonical(std::string_view b64, size_t expected_len);
std::string base64url_encode(std::span<const uint8_t> data);
std::optional<Bytes> base64url_decode(std::string_view b64u);

std::array<uint8_t, 20> sha1(std::span<const uint8_t> data);
std::array<uint8_t, 32> sha256(std::span<const uint8_t> data);
std::string sha256_hex(std::span<const uint8_t> data);
std::string sha256_hex(std::string_view data);

std::array<uint8_t, 32> hmac_sha256(std::span<const uint8_t> key, std::span<const uint8_t> data);
Bytes hkdf_sha256(std::span<const uint8_t> ikm,
                  std::span<const uint8_t> salt,
                  std::span<const uint8_t> info,
                  size_t length);

std::array<uint8_t, 32> pbkdf2_hmac_sha256(std::span<const uint8_t> password,
                                           std::span<const uint8_t> salt,
                                           uint32_t iterations);

struct AesGcmSealed {
  Bytes iv;   // 12 bytes
  Bytes tag;  // 16 bytes
  Bytes ct;
};

AesGcmSealed aes256_gcm_seal(const std::array<uint8_t, 32>& key,
                             std::span<const uint8_t> iv12,
                             std::span<const uint8_t> aad,
                             std::span<const uint8_t> plaintext);
std::optional<Bytes> aes256_gcm_open(const std::array<uint8_t, 32>& key,
                                     std::span<const uint8_t> iv12,
                                     std::span<const uint8_t> tag16,
                                     std::span<const uint8_t> aad,
                                     std::span<const uint8_t> ciphertext);

// TweetNaCl wrappers matching mobile E2EE v2 exact semantics.
struct X25519KeyPair {
  std::array<uint8_t, 32> public_key;
  std::array<uint8_t, 32> secret_key;
};

X25519KeyPair x25519_keypair();
// Computes HSalsa20(X25519(secret, peer_public), 0, "expand 32-byte k") == nacl.box.before.
std::array<uint8_t, 32> box_beforenm(const std::array<uint8_t, 32>& peer_public,
                                     const std::array<uint8_t, 32>& my_secret);
Bytes secretbox_seal(std::span<const uint8_t> msg,
                     const std::array<uint8_t, 24>& nonce,
                     const std::array<uint8_t, 32>& key);
std::optional<Bytes> secretbox_open(std::span<const uint8_t> box_mac_ct,
                                    const std::array<uint8_t, 24>& nonce,
                                    const std::array<uint8_t, 32>& key);

}  // namespace sunshine::crypto
