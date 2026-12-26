#pragma once

#include <cstdint>
#include <optional>
#include <span>
#include <string>
#include <vector>

namespace sunshine::pty {

inline constexpr uint8_t kTerminalStreamKind = 0x74;  // 't'
inline constexpr uint8_t kTerminalStreamVersion = 1;
inline constexpr size_t kTerminalFrameHeaderBytes = 16;
inline constexpr uint8_t kTerminalInputFlagQueryReply = 1;

enum class TerminalOpcode : uint8_t {
  Output = 1,
  SnapshotStart = 2,
  SnapshotChunk = 3,
  SnapshotEnd = 4,
  Resized = 5,
  Error = 6,
  Input = 7,
  Resize = 8,
  Subscribe = 9,
  Unsubscribe = 10,
  SnapshotRequest = 11,
  Metadata = 12,
  Ack = 13,
  ClaimViewport = 14,
  OutputSpan = 15,
  SetOutputPaused = 16,
  WriteUnavailable = 17,
  InputAck = 18,
  PausedOutputDropped = 19,
  SetOutputCadence = 20,
};

struct TerminalFrame {
  TerminalOpcode opcode = TerminalOpcode::Output;
  uint32_t stream_id = 0;
  uint64_t seq = 0;  // 53-bit integer encoded as u32_le(high) at [8..11], u32_le(low) at [12..15]
  uint8_t flags = 0;
  std::vector<uint8_t> payload;
};

bool is_valid_terminal_opcode(uint8_t op);
// Encodes exact 16-byte header matching terminal-stream-protocol.ts (high u32 LE at offset 8, low u32 LE at offset 12!).
std::vector<uint8_t> encode_terminal_frame(TerminalOpcode opcode,
                                           uint32_t stream_id,
                                           uint64_t seq,
                                           std::span<const uint8_t> payload,
                                           uint8_t flags = 0);
std::vector<uint8_t> encode_terminal_frame_str(TerminalOpcode opcode,
                                               uint32_t stream_id,
                                               uint64_t seq,
                                               std::string_view payload,
                                               uint8_t flags = 0);
std::optional<TerminalFrame> decode_terminal_frame(std::span<const uint8_t> bytes);

}  // namespace sunshine::pty
