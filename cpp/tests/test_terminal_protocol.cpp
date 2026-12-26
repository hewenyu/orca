#include "pty/terminal_multiplex.hpp"
#include "pty/vt_emulator.hpp"
#include "pty/program_status.hpp"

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

  VtEmulator vt(120, 36);
  CHECK(vt.feed("\x1b]7501; ?", {}).query_replies.empty());
  auto probe = vt.feed(" \x1b\\", {});
  CHECK(probe.program_status_probed && probe.query_replies == kProgramStatusReply);
  auto batch = vt.feed("\x1b]7501;state=idle:app=codex\x1b\\"
                       "\x1b]7501;state=blocked:kind=question:progress=000028:app=claude-code:msg=562J5b6F5Zue562U\a", {});
  CHECK(batch.program_reports.size() == 2);
  if (batch.program_reports.size() != 2) return;
  const auto& blocked = batch.program_reports.back();
  CHECK(blocked.at("msg") == "等待回答");
  CHECK(blocked.at("kind") == "question" && blocked.at("progress") == 28);
  CHECK(!parse_program_status("state=blocked:id=bad//id:id=good"));
  CHECK(!parse_program_status("state=blocked:msg=QQo=:msg=QQ=="));
  CHECK(!parse_program_status("state=working:msg=/w=="));
  CHECK(!parse_program_status("state=done:msg=X"));
  CHECK(!parse_program_status("state=oops"));
  CHECK(!parse_program_status("state=idle:" + std::string(4077, 'x')));
  CHECK(!parse_program_status("state=working:app=" + std::string(33, 'a')));
  CHECK(!parse_program_status("state=working:progress=101")->contains("progress"));
  CHECK(!parse_program_status("state=done:kind=auth:progress=1")->contains("kind"));

  ProgramStatus program;
  auto idle = program.apply(batch.program_reports.front(), 1000);
  CHECK(idle && idle->at("sessionBoundary") && !idle->at("mainAgent").contains("outcome"));
  auto question = program.apply(blocked, 1010);
  CHECK(question && question->at("agentType") == "claude" && question->at("state") == "waiting");
  CHECK(!program.apply(blocked, 1020));
  auto apply = [&](const std::string& text) { return program.apply(parse_program_status(text).value(), 1050); };
  auto auth = apply("state=blocked:kind=auth:msg=YeKAi2I");
  CHECK(auth && auth->at("state") == "blocked" && auth->at("toolInput") == "ab");
  apply("state=working:id=worker/task");
  auto held = apply("state=done:app=codex:progress=50");
  CHECK(held && held->at("state") == "working" && held->at("mainAgent").at("outcome") == "success");
  CHECK(held && held->at("subagents")[0].at("agentType") == "codex");
  auto complete = apply("state=clear:id=worker");
  CHECK(complete && complete->at("state") == "done" && !complete->contains("subagents"));
  CHECK(complete && !complete->at("programStatus").contains("progress"));
  CHECK(apply("state=idle:app=codex")->at("mainAgent").at("outcome") == "success");
  auto reset = vt.feed("\x1b]133;A\a\x1b" "c", {});
  CHECK(reset.program_reports.size() == 2);
  CHECK(program.apply(reset.program_reports.at(0), 1100)->is_null());
  CHECK(apply("state=error")->at("mainAgent").at("outcome") == "failure");
  CHECK(!program.apply(reset.program_reports.at(0), 1200));
  CHECK(program.apply(reset.program_reports.at(1), 1300)->is_null());
  VtEmulator stream(80, 10);
  stream.feed("one\r\n\x1b[31mtwo\x1b[0m\npartial", {});
  CHECK(stream.stream().read(0, 1).at("tail") == sunshine::json::array({"one"}));
  CHECK(stream.stream().read(1, 10).at("tail") == sunshine::json::array({"two"}));
  CHECK(stream.stream().read(2, 0).at("tail").empty());
  CHECK(stream.stream().read({}, 1).at("tail") == sunshine::json::array({"partial"}));
  stream.feed(" ✓\r\n", {});
  stream.resize(4, 6);
  CHECK(stream.stream().read(2, 0).at("tail") == sunshine::json::array({"partial ✓"}));
  CHECK(stream.stream().read(2, 0).at("nextCursor") == "3");
  TerminalTail ring;
  for (int i = 0; i < 2001; ++i) ring.control('\n');
  CHECK(ring.read(0, 1).at("truncated") && ring.read(0, 1).at("oldestCursor") == "1");

  vt.feed("parent", {});
  vt.resize(89, 44);
  vt.feed("\x1b[?1049h\x1b[44;1Hready", {});
  CHECK(vt.alternate_screen());
  auto screen = vt.tail_lines(44, true);
  CHECK(screen.size() == 44 && screen.back() == "ready");
  VtEmulator restored(89, 44);
  restored.feed(vt.serialize_snapshot(), {});
  CHECK(restored.alternate_screen() && restored.tail_lines(44, true) == screen);
  vt.feed("\x1b[?1049l", {});
  CHECK(vt.tail_lines(1, true) == std::vector<std::string>{"parent"});
  vt.resize(4, 3);
  vt.feed("\x1b[2J\x1b[1;1Habc\xe2", {});
  CHECK(vt.tail_lines(1, true) == std::vector<std::string>{"abc"});
  vt.feed("\x9c\x93\x1b[1;2H\xe2\x97\x8f", {});
  CHECK(vt.tail_lines(1, true) == std::vector<std::string>{"a●c✓"});
}
