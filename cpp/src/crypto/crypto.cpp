#include "crypto/crypto.hpp"

#include <algorithm>
#include <cstring>

extern "C" {
#include "tweetnacl.h"
void randombytes(unsigned char* ptr, unsigned long long length);
}

namespace sunshine::crypto {

namespace {

inline uint32_t rotl32(uint32_t x, int n) {
  return (x << n) | (x >> (32 - n));
}

inline uint32_t rotr32(uint32_t x, int n) {
  return (x >> n) | (x << (32 - n));
}

inline uint32_t load_be32(const uint8_t* p) {
  return (uint32_t(p[0]) << 24) | (uint32_t(p[1]) << 16) | (uint32_t(p[2]) << 8) | uint32_t(p[3]);
}

inline void store_be32(uint8_t* p, uint32_t v) {
  p[0] = uint8_t((v >> 24) & 0xff);
  p[1] = uint8_t((v >> 16) & 0xff);
  p[2] = uint8_t((v >> 8) & 0xff);
  p[3] = uint8_t(v & 0xff);
}

inline uint64_t load_be64(const uint8_t* p) {
  return (uint64_t(load_be32(p)) << 32) | uint64_t(load_be32(p + 4));
}

inline void store_be64(uint8_t* p, uint64_t v) {
  store_be32(p, uint32_t(v >> 32));
  store_be32(p + 4, uint32_t(v & 0xffffffffu));
}

constexpr uint32_t K_SHA256[64] = {
    0x428a2f98u, 0x71374491u, 0xb5c0fbcfu, 0xe9b5dba5u, 0x3956c25bu, 0x59f111f1u, 0x923f82a4u, 0xab1c5ed5u,
    0xd807aa98u, 0x12835b01u, 0x243185beu, 0x550c7dc3u, 0x72be5d74u, 0x80deb1feu, 0x9bdc06a7u, 0xc19bf174u,
    0xe49b69c1u, 0xefbe4786u, 0x0fc19dc6u, 0x240ca1ccu, 0x2de92c6fu, 0x4a7484aau, 0x5cb0a9dcu, 0x76f988dau,
    0x983e5152u, 0xa831c66du, 0xb00327c8u, 0xbf597fc7u, 0xc6e00bf3u, 0xd5a79147u, 0x06ca6351u, 0x14292967u,
    0x27b70a85u, 0x2e1b2138u, 0x4d2c6dfcu, 0x53380d13u, 0x650a7354u, 0x766a0abbu, 0x81c2c92eu, 0x92722c85u,
    0xa2bfe8a1u, 0xa81a664bu, 0xc24b8b70u, 0xc76c51a3u, 0xd192e819u, 0xd6990624u, 0xf40e3585u, 0x106aa070u,
    0x19a4c116u, 0x1e376c08u, 0x2748774cu, 0x34b0bcb5u, 0x391c0cb3u, 0x4ed8aa4au, 0x5b9cca4fu, 0x682e6ff3u,
    0x748f82eeu, 0x78a5636fu, 0x84c87814u, 0x8cc70208u, 0x90befffau, 0xa4506cebu, 0xbef9a3f7u, 0xc67178f2u};

constexpr uint8_t AES_SBOX[256] = {
    0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
    0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
    0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
    0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
    0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
    0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
    0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
    0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
    0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
    0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
    0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
    0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
    0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
    0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
    0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
    0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16};

constexpr uint8_t AES_RCON[15] = {0x00,0x01,0x02,0x04,0x08,0x10,0x20,0x40,0x80,0x1b,0x36,0x6c,0xd8,0xab,0x4d};

inline uint8_t xtime(uint8_t x) {
  return uint8_t((x << 1) ^ ((x & 0x80) ? 0x1b : 0x00));
}

struct Aes256Key {
  uint8_t rk[15][16];
  explicit Aes256Key(const std::array<uint8_t, 32>& key) {
    uint8_t w[240];
    std::memcpy(w, key.data(), 32);
    for (int i = 8; i < 60; ++i) {
      uint8_t t[4];
      std::memcpy(t, w + (i - 1) * 4, 4);
      if (i % 8 == 0) {
        uint8_t tmp = t[0];
        t[0] = AES_SBOX[t[1]] ^ AES_RCON[i / 8];
        t[1] = AES_SBOX[t[2]];
        t[2] = AES_SBOX[t[3]];
        t[3] = AES_SBOX[tmp];
      } else if (i % 8 == 4) {
        for (int j = 0; j < 4; ++j) t[j] = AES_SBOX[t[j]];
      }
      for (int j = 0; j < 4; ++j) w[i * 4 + j] = w[(i - 8) * 4 + j] ^ t[j];
    }
    std::memcpy(rk, w, 240);
  }
  void encrypt_block(const uint8_t in[16], uint8_t out[16]) const {
    uint8_t s[16];
    for (int i = 0; i < 16; ++i) s[i] = in[i] ^ rk[0][i];
    for (int r = 1; r <= 14; ++r) {
      uint8_t t[16];
      for (int i = 0; i < 16; ++i) t[i] = AES_SBOX[s[i]];
      // ShiftRows
      uint8_t sr[16] = {
          t[0], t[5], t[10], t[15],
          t[4], t[9], t[14], t[3],
          t[8], t[13], t[2], t[7],
          t[12], t[1], t[6], t[11]};
      if (r < 14) {
        for (int c = 0; c < 4; ++c) {
          uint8_t a0 = sr[c * 4 + 0], a1 = sr[c * 4 + 1], a2 = sr[c * 4 + 2], a3 = sr[c * 4 + 3];
          uint8_t xr = a0 ^ a1 ^ a2 ^ a3;
          s[c * 4 + 0] = a0 ^ xr ^ xtime(a0 ^ a1) ^ rk[r][c * 4 + 0];
          s[c * 4 + 1] = a1 ^ xr ^ xtime(a1 ^ a2) ^ rk[r][c * 4 + 1];
          s[c * 4 + 2] = a2 ^ xr ^ xtime(a2 ^ a3) ^ rk[r][c * 4 + 2];
          s[c * 4 + 3] = a3 ^ xr ^ xtime(a3 ^ a0) ^ rk[r][c * 4 + 3];
        }
      } else {
        for (int i = 0; i < 16; ++i) s[i] = sr[i] ^ rk[14][i];
      }
    }
    std::memcpy(out, s, 16);
  }
};

void gf128_mul(const uint8_t x[16], const uint8_t y[16], uint8_t out[16]) {
  uint8_t z[16]{};
  uint8_t v[16];
  std::memcpy(v, y, 16);
  for (int i = 0; i < 16; ++i) {
    for (int bit = 7; bit >= 0; --bit) {
      if ((x[i] >> bit) & 1) {
        for (int j = 0; j < 16; ++j) z[j] ^= v[j];
      }
      uint8_t lsb = v[15] & 1;
      for (int j = 15; j > 0; --j) v[j] = uint8_t((v[j] >> 1) | ((v[j - 1] & 1) << 7));
      v[0] = uint8_t(v[0] >> 1);
      if (lsb) v[0] ^= 0xe1;
    }
  }
  std::memcpy(out, z, 16);
}

void ghash_update(const uint8_t h[16], uint8_t acc[16], std::span<const uint8_t> data) {
  size_t off = 0;
  while (off < data.size()) {
    uint8_t blk[16]{};
    size_t n = std::min<size_t>(16, data.size() - off);
    std::memcpy(blk, data.data() + off, n);
    for (int i = 0; i < 16; ++i) acc[i] ^= blk[i];
    gf128_mul(acc, h, acc);
    off += n;
  }
}

void inc32(uint8_t ctr[16]) {
  uint32_t v = load_be32(ctr + 12) + 1;
  store_be32(ctr + 12, v);
}

void gctr(const Aes256Key& aes, const uint8_t icb[16], std::span<const uint8_t> in, uint8_t* out) {
  uint8_t cb[16];
  std::memcpy(cb, icb, 16);
  uint8_t ks[16];
  size_t off = 0;
  while (off < in.size()) {
    aes.encrypt_block(cb, ks);
    size_t n = std::min<size_t>(16, in.size() - off);
    for (size_t i = 0; i < n; ++i) out[off + i] = in[off + i] ^ ks[i];
    inc32(cb);
    off += n;
  }
}

constexpr char B64_STD[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
constexpr char B64_URL[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

int b64_val(unsigned char c, bool url) {
  if (c >= 'A' && c <= 'Z') return c - 'A';
  if (c >= 'a' && c <= 'z') return c - 'a' + 26;
  if (c >= '0' && c <= '9') return c - '0' + 52;
  if (!url && c == '+') return 62;
  if (!url && c == '/') return 63;
  if (url && c == '-') return 62;
  if (url && c == '_') return 63;
  return -1;
}

std::string encode_b64_impl(std::span<const uint8_t> data, const char* alpha, bool pad) {
  std::string out;
  out.reserve(((data.size() + 2) / 3) * 4);
  for (size_t i = 0; i < data.size(); i += 3) {
    uint32_t v = uint32_t(data[i]) << 16;
    if (i + 1 < data.size()) v |= uint32_t(data[i + 1]) << 8;
    if (i + 2 < data.size()) v |= uint32_t(data[i + 2]);
    out.push_back(alpha[(v >> 18) & 63]);
    out.push_back(alpha[(v >> 12) & 63]);
    if (i + 1 < data.size()) {
      out.push_back(alpha[(v >> 6) & 63]);
    } else if (pad) {
      out.push_back('=');
    }
    if (i + 2 < data.size()) {
      out.push_back(alpha[v & 63]);
    } else if (pad) {
      out.push_back('=');
    }
  }
  return out;
}

std::optional<Bytes> decode_b64_impl(std::string_view input, bool url) {
  std::string clean;
  clean.reserve(input.size());
  for (char c : input) {
    if (c == ' ' || c == '\n' || c == '\r' || c == '\t') continue;
    clean.push_back(c);
  }
  if (clean.empty()) return Bytes{};
  size_t pad = 0;
  if (url) {
    while (!clean.empty() && clean.back() == '=') {
      clean.pop_back();
      ++pad;
    }
    (void)pad;
    size_t rem = clean.size() % 4;
    if (rem == 1) return std::nullopt;
    if (rem == 2) clean += "==";
    if (rem == 3) clean += "=";
  } else {
    if (clean.size() % 4 != 0) return std::nullopt;
  }
  Bytes out;
  out.reserve((clean.size() / 4) * 3);
  for (size_t i = 0; i < clean.size(); i += 4) {
    int a = b64_val(uint8_t(clean[i]), url);
    int b = b64_val(uint8_t(clean[i + 1]), url);
    if (a < 0 || b < 0) return std::nullopt;
    bool c_pad = clean[i + 2] == '=';
    bool d_pad = clean[i + 3] == '=';
    if (c_pad && !d_pad) return std::nullopt;
    if ((c_pad || d_pad) && i + 4 != clean.size()) return std::nullopt;
    int c = c_pad ? 0 : b64_val(uint8_t(clean[i + 2]), url);
    int d = d_pad ? 0 : b64_val(uint8_t(clean[i + 3]), url);
    if (c < 0 || d < 0) return std::nullopt;
    uint32_t v = (uint32_t(a) << 18) | (uint32_t(b) << 12) | (uint32_t(c) << 6) | uint32_t(d);
    out.push_back(uint8_t((v >> 16) & 0xff));
    if (!c_pad) out.push_back(uint8_t((v >> 8) & 0xff));
    if (!d_pad) out.push_back(uint8_t(v & 0xff));
  }
  return out;
}

}  // namespace

void fill_random(std::span<uint8_t> out) {
  if (!out.empty()) {
    randombytes(out.data(), static_cast<unsigned long long>(out.size()));
  }
}

Bytes random_bytes(size_t n) {
  Bytes out(n);
  fill_random(out);
  return out;
}

std::string random_hex(size_t byte_len) {
  return hex_encode(random_bytes(byte_len));
}

bool constant_time_equal(std::span<const uint8_t> a, std::span<const uint8_t> b) {
  if (a.size() != b.size()) return false;
  volatile uint8_t diff = 0;
  for (size_t i = 0; i < a.size(); ++i) diff |= uint8_t(a[i] ^ b[i]);
  return diff == 0;
}

bool constant_time_equal(std::string_view a, std::string_view b) {
  return constant_time_equal(
      std::span<const uint8_t>(reinterpret_cast<const uint8_t*>(a.data()), a.size()),
      std::span<const uint8_t>(reinterpret_cast<const uint8_t*>(b.data()), b.size()));
}

std::string hex_encode(std::span<const uint8_t> data) {
  static constexpr char kHex[] = "0123456789abcdef";
  std::string out;
  out.reserve(data.size() * 2);
  for (uint8_t b : data) {
    out.push_back(kHex[b >> 4]);
    out.push_back(kHex[b & 0xf]);
  }
  return out;
}

std::optional<Bytes> hex_decode(std::string_view hex) {
  if (hex.size() % 2 != 0) return std::nullopt;
  auto nib = [](char c) -> int {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
  };
  Bytes out;
  out.reserve(hex.size() / 2);
  for (size_t i = 0; i < hex.size(); i += 2) {
    int hi = nib(hex[i]), lo = nib(hex[i + 1]);
    if (hi < 0 || lo < 0) return std::nullopt;
    out.push_back(uint8_t((hi << 4) | lo));
  }
  return out;
}

std::string base64_encode(std::span<const uint8_t> data) {
  return encode_b64_impl(data, B64_STD, true);
}

std::optional<Bytes> base64_decode(std::string_view b64) {
  return decode_b64_impl(b64, false);
}

std::optional<Bytes> base64_decode_canonical(std::string_view b64, size_t expected_len) {
  size_t expected_chars = ((expected_len + 2) / 3) * 4;
  if (b64.size() != expected_chars) return std::nullopt;
  for (char c : b64) {
    if (!((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ||
          c == '+' || c == '/' || c == '=')) {
      return std::nullopt;
    }
  }
  auto decoded = decode_b64_impl(b64, false);
  if (!decoded || decoded->size() != expected_len) return std::nullopt;
  if (base64_encode(*decoded) != b64) return std::nullopt;
  return decoded;
}

std::string base64url_encode(std::span<const uint8_t> data) {
  return encode_b64_impl(data, B64_URL, false);
}

std::optional<Bytes> base64url_decode(std::string_view b64u) {
  return decode_b64_impl(b64u, true);
}

std::array<uint8_t, 20> sha1(std::span<const uint8_t> data) {
  uint32_t h0 = 0x67452301u, h1 = 0xefcdab89u, h2 = 0x98badcfeu, h3 = 0x10325476u, h4 = 0xc3d2e1f0u;
  Bytes msg(data.begin(), data.end());
  uint64_t bit_len = uint64_t(msg.size()) * 8;
  msg.push_back(0x80);
  while ((msg.size() % 64) != 56) msg.push_back(0);
  uint8_t len_be[8];
  store_be64(len_be, bit_len);
  msg.insert(msg.end(), len_be, len_be + 8);
  for (size_t off = 0; off < msg.size(); off += 64) {
    uint32_t w[80];
    for (int i = 0; i < 16; ++i) w[i] = load_be32(msg.data() + off + i * 4);
    for (int i = 16; i < 80; ++i) w[i] = rotl32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    uint32_t a = h0, b = h1, c = h2, d = h3, e = h4;
    for (int i = 0; i < 80; ++i) {
      uint32_t f, k;
      if (i < 20) {
        f = (b & c) | ((~b) & d);
        k = 0x5a827999u;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1u;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdcu;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6u;
      }
      uint32_t tmp = rotl32(a, 5) + f + e + k + w[i];
      e = d;
      d = c;
      c = rotl32(b, 30);
      b = a;
      a = tmp;
    }
    h0 += a; h1 += b; h2 += c; h3 += d; h4 += e;
  }
  std::array<uint8_t, 20> out;
  store_be32(out.data() + 0, h0);
  store_be32(out.data() + 4, h1);
  store_be32(out.data() + 8, h2);
  store_be32(out.data() + 12, h3);
  store_be32(out.data() + 16, h4);
  return out;
}

std::array<uint8_t, 32> sha256(std::span<const uint8_t> data) {
  uint32_t h[8] = {0x6a09e667u, 0xbb67ae85u, 0x3c6ef372u, 0xa54ff53au,
                   0x510e527fu, 0x9b05688cu, 0x1f83d9abu, 0x5be0cd19u};
  auto compress = [&](const uint8_t* blk) {
    uint32_t w[64];
    for (int i = 0; i < 16; ++i) w[i] = load_be32(blk + i * 4);
    for (int i = 16; i < 64; ++i) {
      uint32_t s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >> 3);
      uint32_t s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >> 10);
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    uint32_t a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (int i = 0; i < 64; ++i) {
      uint32_t S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      uint32_t ch = (e & f) ^ ((~e) & g);
      uint32_t t1 = hh + S1 + ch + K_SHA256[i] + w[i];
      uint32_t S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
      uint32_t t2 = S0 + maj;
      hh = g; g = f; f = e; e = d + t1;
      d = c; c = b; b = a; a = t1 + t2;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d;
    h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  };
  size_t off = 0;
  while (off + 64 <= data.size()) {
    compress(data.data() + off);
    off += 64;
  }
  uint8_t tail[128]{};
  size_t rem = data.size() - off;
  if (rem) std::memcpy(tail, data.data() + off, rem);
  tail[rem] = 0x80;
  size_t total = rem < 56 ? 64 : 128;
  store_be64(tail + total - 8, uint64_t(data.size()) * 8);
  compress(tail);
  if (total == 128) compress(tail + 64);

  std::array<uint8_t, 32> out;
  for (int i = 0; i < 8; ++i) store_be32(out.data() + i * 4, h[i]);
  return out;
}

std::string sha256_hex(std::span<const uint8_t> data) {
  auto d = sha256(data);
  return hex_encode(d);
}

std::string sha256_hex(std::string_view data) {
  return sha256_hex(std::span<const uint8_t>(reinterpret_cast<const uint8_t*>(data.data()), data.size()));
}

std::array<uint8_t, 32> hmac_sha256(std::span<const uint8_t> key, std::span<const uint8_t> data) {
  uint8_t k[64]{};
  if (key.size() > 64) {
    auto hk = sha256(key);
    std::memcpy(k, hk.data(), 32);
  } else if (!key.empty()) {
    std::memcpy(k, key.data(), key.size());
  }
  Bytes inner(64 + data.size());
  for (int i = 0; i < 64; ++i) inner[i] = k[i] ^ 0x36;
  if (!data.empty()) std::memcpy(inner.data() + 64, data.data(), data.size());
  auto ih = sha256(inner);

  uint8_t outer[64 + 32];
  for (int i = 0; i < 64; ++i) outer[i] = k[i] ^ 0x5c;
  std::memcpy(outer + 64, ih.data(), 32);
  return sha256(std::span<const uint8_t>(outer, sizeof(outer)));
}

Bytes hkdf_sha256(std::span<const uint8_t> ikm,
                  std::span<const uint8_t> salt,
                  std::span<const uint8_t> info,
                  size_t length) {
  std::array<uint8_t, 32> zero_salt{};
  auto prk = hmac_sha256(salt.empty() ? std::span<const uint8_t>(zero_salt) : salt, ikm);
  Bytes okm;
  okm.reserve(length);
  std::array<uint8_t, 32> prev{};
  size_t prev_len = 0;
  uint8_t counter = 1;
  while (okm.size() < length) {
    Bytes buf;
    buf.reserve(prev_len + info.size() + 1);
    buf.insert(buf.end(), prev.begin(), prev.begin() + prev_len);
    buf.insert(buf.end(), info.begin(), info.end());
    buf.push_back(counter++);
    prev = hmac_sha256(prk, buf);
    prev_len = 32;
    size_t take = std::min<size_t>(32, length - okm.size());
    okm.insert(okm.end(), prev.begin(), prev.begin() + take);
  }
  return okm;
}

std::array<uint8_t, 32> pbkdf2_hmac_sha256(std::span<const uint8_t> password,
                                           std::span<const uint8_t> salt,
                                           uint32_t iterations) {
  Bytes salt_blk(salt.begin(), salt.end());
  salt_blk.resize(salt.size() + 4);
  store_be32(salt_blk.data() + salt.size(), 1);
  auto u = hmac_sha256(password, salt_blk);
  auto acc = u;
  for (uint32_t i = 1; i < iterations; ++i) {
    u = hmac_sha256(password, u);
    for (int j = 0; j < 32; ++j) acc[j] ^= u[j];
  }
  return acc;
}

AesGcmSealed aes256_gcm_seal(const std::array<uint8_t, 32>& key,
                             std::span<const uint8_t> iv12,
                             std::span<const uint8_t> aad,
                             std::span<const uint8_t> plaintext) {
  Aes256Key aes(key);
  uint8_t zero[16]{}, h[16];
  aes.encrypt_block(zero, h);
  uint8_t j0[16]{};
  std::memcpy(j0, iv12.data(), std::min<size_t>(12, iv12.size()));
  j0[15] = 1;
  uint8_t cb[16];
  std::memcpy(cb, j0, 16);
  inc32(cb);
  Bytes ct(plaintext.size());
  if (!plaintext.empty()) gctr(aes, cb, plaintext, ct.data());

  uint8_t acc[16]{};
  ghash_update(h, acc, aad);
  ghash_update(h, acc, ct);
  uint8_t lens[16];
  store_be64(lens, uint64_t(aad.size()) * 8);
  store_be64(lens + 8, uint64_t(ct.size()) * 8);
  ghash_update(h, acc, lens);

  uint8_t s[16];
  aes.encrypt_block(j0, s);
  Bytes tag(16);
  for (int i = 0; i < 16; ++i) tag[i] = acc[i] ^ s[i];
  return AesGcmSealed{Bytes(iv12.begin(), iv12.end()), std::move(tag), std::move(ct)};
}

std::optional<Bytes> aes256_gcm_open(const std::array<uint8_t, 32>& key,
                                     std::span<const uint8_t> iv12,
                                     std::span<const uint8_t> tag16,
                                     std::span<const uint8_t> aad,
                                     std::span<const uint8_t> ciphertext) {
  if (iv12.size() != 12 || tag16.size() != 16) return std::nullopt;
  Aes256Key aes(key);
  uint8_t zero[16]{}, h[16];
  aes.encrypt_block(zero, h);
  uint8_t j0[16]{};
  std::memcpy(j0, iv12.data(), 12);
  j0[15] = 1;

  uint8_t acc[16]{};
  ghash_update(h, acc, aad);
  ghash_update(h, acc, ciphertext);
  uint8_t lens[16];
  store_be64(lens, uint64_t(aad.size()) * 8);
  store_be64(lens + 8, uint64_t(ciphertext.size()) * 8);
  ghash_update(h, acc, lens);

  uint8_t s[16], calc[16];
  aes.encrypt_block(j0, s);
  for (int i = 0; i < 16; ++i) calc[i] = acc[i] ^ s[i];
  if (!constant_time_equal(std::span<const uint8_t>(calc, 16), tag16)) return std::nullopt;

  uint8_t cb[16];
  std::memcpy(cb, j0, 16);
  inc32(cb);
  Bytes pt(ciphertext.size());
  if (!ciphertext.empty()) gctr(aes, cb, ciphertext, pt.data());
  return pt;
}

X25519KeyPair x25519_keypair() {
  X25519KeyPair kp;
  crypto_box_keypair(kp.public_key.data(), kp.secret_key.data());
  return kp;
}

std::array<uint8_t, 32> box_beforenm(const std::array<uint8_t, 32>& peer_public,
                                     const std::array<uint8_t, 32>& my_secret) {
  std::array<uint8_t, 32> k;
  crypto_box_beforenm(k.data(), peer_public.data(), my_secret.data());
  return k;
}

Bytes secretbox_seal(std::span<const uint8_t> msg,
                     const std::array<uint8_t, 24>& nonce,
                     const std::array<uint8_t, 32>& key) {
  Bytes m(32 + msg.size(), 0);
  if (!msg.empty()) std::memcpy(m.data() + 32, msg.data(), msg.size());
  Bytes c(m.size(), 0);
  crypto_secretbox(c.data(), m.data(), m.size(), nonce.data(), key.data());
  // TweetNaCl puts 16 zero bytes before the 16-byte Poly1305 tag + ciphertext.
  return Bytes(c.begin() + 16, c.end());
}

std::optional<Bytes> secretbox_open(std::span<const uint8_t> box_mac_ct,
                                    const std::array<uint8_t, 24>& nonce,
                                    const std::array<uint8_t, 32>& key) {
  if (box_mac_ct.size() < 16) return std::nullopt;
  Bytes c(16 + box_mac_ct.size(), 0);
  std::memcpy(c.data() + 16, box_mac_ct.data(), box_mac_ct.size());
  Bytes m(c.size(), 0);
  if (crypto_secretbox_open(m.data(), c.data(), c.size(), nonce.data(), key.data()) != 0) {
    return std::nullopt;
  }
  return Bytes(m.begin() + 32, m.end());
}

}  // namespace sunshine::crypto
