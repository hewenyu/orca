#include "pty/terminal_multiplex.hpp"

#include <cstdint>
#include <string>

extern void report_failure(const char* file, int line, const std::string& expr);
#define CHECK(cond) do { if (!(cond)) report_failure(__FILE__, __LINE__, #cond); } while (0)

void run_terminal_protocol_tests() {
  using namespace sunshine::pty;

  // Verify exact 16-byte header layout: [0x74, 0x01, op, flags, u32_le(streamId), u32_le(seqHigh), u32_le(seqLow)].
  uint64_t seq = (0x01020304ULL << 32) | 0x05060708ULL;
  uint32_t stream_id = 0x11223344u;
  auto frame = encode_terminal_frame_str(TerminalOpcode::Output, stream_id, seq, "abc", 1);
  CHECK(frame.size() == kTerminalFrameHeaderBytes + 3);
  CHECK(frame[0] == 0x74 && frame[1] == 0x01);
  CHECK(frame[2] == static_cast<uint8_t>(TerminalOpcode::Output));
  CHECK(frame[3] == 1);
  // streamId LE at bytes 4..7
  CHECK(frame[4] == 0x44 && frame[5] == 0x33 && frame[6] == 0x22 && frame[7] == 0x11);
  // seq_high LE at bytes 8..11 (NOT native uint64_t LE!)
  CHECK(frame[8] == 0x04 && frame[9] == 0x03 && frame[10] == 0x02 && frame[11] == 0x01);
  // seq_low LE at bytes 12..15
  CHECK(frame[12] == 0x08 && frame[13] == 0x07 && frame[14] == 0x06 && frame[15] == 0x05);

  auto decoded = decode_terminal_frame(frame);
  CHECK(decoded.has_value());
  CHECK(decoded->opcode == TerminalOpcode::Output);
  CHECK(decoded->stream_id == stream_id);
  CHECK(decoded->seq == seq);
  CHECK(decoded->flags == 1);
  CHECK(std::string(decoded->payload.begin(), decoded->payload.end()) == "abc");

  CHECK(is_valid_terminal_opcode(1));
  CHECK(is_valid_terminal_opcode(20));
  CHECK(!is_valid_terminal_opcode(0));
  CHECK(!is_valid_terminal_opcode(21));
}
