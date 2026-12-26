#include "pty/terminal_multiplex.hpp"

#include <cstring>

namespace sunshine::pty {

namespace {

inline void put_u32_le(uint8_t* p, uint32_t v) {
  p[0] = uint8_t(v & 0xff);
  p[1] = uint8_t((v >> 8) & 0xff);
  p[2] = uint8_t((v >> 16) & 0xff);
  p[3] = uint8_t((v >> 24) & 0xff);
}

inline uint32_t get_u32_le(const uint8_t* p) {
  return uint32_t(p[0]) | (uint32_t(p[1]) << 8) | (uint32_t(p[2]) << 16) | (uint32_t(p[3]) << 24);
}

}  // namespace

bool is_valid_terminal_opcode(uint8_t op) {
  return op >= 1 && op <= 20;
}

std::vector<uint8_t> encode_terminal_frame(TerminalOpcode opcode,
                                           uint32_t stream_id,
                                           uint64_t seq,
                                           std::span<const uint8_t> payload,
                                           uint8_t flags) {
  std::vector<uint8_t> out(kTerminalFrameHeaderBytes + payload.size());
  out[0] = kTerminalStreamKind;
  out[1] = kTerminalStreamVersion;
  out[2] = static_cast<uint8_t>(opcode);
  out[3] = flags;
  put_u32_le(out.data() + 4, stream_id);
  // IMPORTANT: high 32 bits LE at bytes 8..11, low 32 bits LE at bytes 12..15.
  put_u32_le(out.data() + 8, static_cast<uint32_t>(seq >> 32));
  put_u32_le(out.data() + 12, static_cast<uint32_t>(seq & 0xffffffffu));
  if (!payload.empty()) {
    std::memcpy(out.data() + kTerminalFrameHeaderBytes, payload.data(), payload.size());
  }
  return out;
}

std::vector<uint8_t> encode_terminal_frame_str(TerminalOpcode opcode,
                                               uint32_t stream_id,
                                               uint64_t seq,
                                               std::string_view payload,
                                               uint8_t flags) {
  return encode_terminal_frame(
      opcode, stream_id, seq,
      std::span<const uint8_t>(reinterpret_cast<const uint8_t*>(payload.data()), payload.size()),
      flags);
}

std::optional<TerminalFrame> decode_terminal_frame(std::span<const uint8_t> bytes) {
  if (bytes.size() < kTerminalFrameHeaderBytes) return std::nullopt;
  if (bytes[0] != kTerminalStreamKind || bytes[1] != kTerminalStreamVersion) return std::nullopt;
  if (!is_valid_terminal_opcode(bytes[2])) return std::nullopt;
  TerminalFrame f;
  f.opcode = static_cast<TerminalOpcode>(bytes[2]);
  f.flags = bytes[3];
  f.stream_id = get_u32_le(bytes.data() + 4);
  uint32_t high = get_u32_le(bytes.data() + 8);
  uint32_t low = get_u32_le(bytes.data() + 12);
  f.seq = (uint64_t(high) << 32) | uint64_t(low);
  f.payload.assign(bytes.begin() + static_cast<ptrdiff_t>(kTerminalFrameHeaderBytes), bytes.end());
  return f;
}

}  // namespace sunshine::pty
