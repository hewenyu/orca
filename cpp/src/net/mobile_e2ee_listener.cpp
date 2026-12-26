#include "net/mobile_e2ee_listener.hpp"

#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "common/log.hpp"
#include "common/uuid.hpp"

#include <arpa/inet.h>
#include <ifaddrs.h>
#include <net/if.h>
#include <netinet/in.h>

#include <algorithm>
#include <cstring>
#include <thread>

namespace sunshine::net {

namespace {

void append_u32_be(crypto::Bytes& out, uint32_t v) {
  out.push_back(uint8_t((v >> 24) & 0xff));
  out.push_back(uint8_t((v >> 16) & 0xff));
  out.push_back(uint8_t((v >> 8) & 0xff));
  out.push_back(uint8_t(v & 0xff));
}

void append_u64_be(uint8_t* dst, uint64_t v) {
  for (int i = 7; i >= 0; --i) {
    dst[i] = uint8_t(v & 0xff);
    v >>= 8;
  }
}

void append_bytes(crypto::Bytes& out, std::span<const uint8_t> b) {
  out.insert(out.end(), b.begin(), b.end());
}

void append_str(crypto::Bytes& out, std::string_view s) {
  out.insert(out.end(), reinterpret_cast<const uint8_t*>(s.data()),
             reinterpret_cast<const uint8_t*>(s.data()) + s.size());
}

void append_field(crypto::Bytes& out, std::string_view name, std::span<const uint8_t> val) {
  append_u32_be(out, static_cast<uint32_t>(name.size()));
  append_str(out, name);
  append_u32_be(out, static_cast<uint32_t>(val.size()));
  append_bytes(out, val);
}

void append_field_str(crypto::Bytes& out, std::string_view name, std::string_view val) {
  append_field(out, name,
               std::span<const uint8_t>(reinterpret_cast<const uint8_t*>(val.data()), val.size()));
}

void append_field_u32(crypto::Bytes& out, std::string_view name, uint32_t val) {
  crypto::Bytes b;
  append_u32_be(b, val);
  append_field(out, name, b);
}

crypto::Bytes encode_u32_list(const std::vector<uint32_t>& xs) {
  crypto::Bytes b;
  append_u32_be(b, static_cast<uint32_t>(xs.size()));
  for (uint32_t x : xs) append_u32_be(b, x);
  return b;
}

crypto::Bytes encode_str_list(const std::vector<std::string>& ss) {
  crypto::Bytes b;
  append_u32_be(b, static_cast<uint32_t>(ss.size()));
  for (const auto& s : ss) {
    append_u32_be(b, static_cast<uint32_t>(s.size()));
    append_str(b, s);
  }
  return b;
}

bool has_exact_keys(const json& obj, std::vector<std::string> expected) {
  if (!obj.is_object()) return false;
  std::vector<std::string> actual;
  actual.reserve(obj.size());
  for (auto it = obj.begin(); it != obj.end(); ++it) actual.push_back(it.key());
  std::sort(actual.begin(), actual.end());
  std::sort(expected.begin(), expected.end());
  return actual == expected;
}

std::string protocol_domain(const std::string& protocol) {
  return protocol + "/v2/transcript";
}

E2eeKeySchedule derive_schedule(const std::string& protocol,
                                const std::array<uint8_t, 32>& shared_secret,
                                std::span<const uint8_t> transcript,
                                const std::array<uint8_t, 32>& client_nonce,
                                const std::array<uint8_t, 32>& desktop_nonce) {
  auto th = crypto::sha256(transcript);
  crypto::Bytes salt_in;
  std::string salt_label = protocol + "/v2/salt";
  append_str(salt_in, salt_label);
  salt_in.push_back(0);
  append_bytes(salt_in, client_nonce);
  append_bytes(salt_in, desktop_nonce);
  auto salt = crypto::sha256(salt_in);

  crypto::Bytes info;
  std::string info_label = protocol + "/v2/session";
  append_str(info, info_label);
  info.push_back(0);
  append_bytes(info, th);

  auto okm = crypto::hkdf_sha256(shared_secret, salt, info, 96);
  E2eeKeySchedule sched;
  std::memcpy(sched.mobile_to_desktop_key.data(), okm.data(), 32);
  std::memcpy(sched.desktop_to_mobile_key.data(), okm.data() + 32, 32);
  std::memcpy(sched.session_id.data(), okm.data() + 64, 32);
  sched.transcript_hash = th;
  sched.transcript_hash_b64 = crypto::base64_encode(th);
  return sched;
}

crypto::Bytes encode_v2_transcript(const json& hello,
                                   const json& ready,
                                   const std::array<uint8_t, 32>& client_pub,
                                   const std::array<uint8_t, 32>& desktop_pub,
                                   const std::array<uint8_t, 32>& client_nonce,
                                   const std::array<uint8_t, 32>& desktop_nonce) {
  const auto& hctx = hello.at("context");
  const auto& rctx = ready.at("context");
  std::string proto = hctx.at("protocol").get<std::string>();
  crypto::Bytes out;
  auto push_ctx = [&](const std::string& pfx, const json& ctx) {
    append_field_str(out, pfx + ".context.protocol", ctx.at("protocol").get<std::string>());
    append_field_str(out, pfx + ".context.initiator", ctx.at("initiator").get<std::string>());
    append_field_str(out, pfx + ".context.responder", ctx.at("responder").get<std::string>());
    append_field_str(out, pfx + ".context.transport", ctx.at("transport").get<std::string>());
    append_field_str(out, pfx + ".context.relay-host-id", ctx.value("relayHostId", std::string{}));
  };

  append_field_str(out, "domain", protocol_domain(proto));
  append_field_str(out, "mobile-to-desktop.type", hello.at("type").get<std::string>());
  append_field_u32(out, "mobile-to-desktop.version", hello.at("v").get<uint32_t>());
  append_field(out, "mobile-to-desktop.client-public-key", client_pub);
  append_field(out, "mobile-to-desktop.client-nonce", client_nonce);
  append_field(out, "mobile-to-desktop.capabilities.framing", encode_u32_list({2}));
  append_field(out, "mobile-to-desktop.capabilities.payload-kinds", encode_str_list({"text", "binary"}));
  if (hello.at("capabilities").contains("ciphers")) {
    append_field(out, "mobile-to-desktop.capabilities.ciphers",
                 encode_str_list(hello.at("capabilities").at("ciphers").get<std::vector<std::string>>()));
  }
  push_ctx("mobile-to-desktop", hctx);

  append_field_str(out, "desktop-to-mobile.type", ready.at("type").get<std::string>());
  append_field_u32(out, "desktop-to-mobile.version", ready.at("v").get<uint32_t>());
  append_field(out, "desktop-to-mobile.desktop-public-key", desktop_pub);
  append_field(out, "desktop-to-mobile.client-nonce-echo", client_nonce);
  append_field(out, "desktop-to-mobile.desktop-nonce", desktop_nonce);
  append_field_u32(out, "desktop-to-mobile.selection.framing", 2);
  append_field(out, "desktop-to-mobile.selection.payload-kinds", encode_str_list({"text", "binary"}));
  if (ready.at("selection").contains("cipher")) {
    append_field_str(out, "desktop-to-mobile.selection.cipher",
                     ready.at("selection").at("cipher").get<std::string>());
  }
  push_ctx("desktop-to-mobile", rctx);
  return out;
}

std::array<uint8_t, 42> build_header(const std::array<uint8_t, 32>& sid,
                                     bool mobile_to_desktop,
                                     bool is_binary,
                                     uint64_t counter) {
  std::array<uint8_t, 42> hdr{};
  std::memcpy(hdr.data(), sid.data(), 32);
  hdr[32] = mobile_to_desktop ? 0 : 1;
  hdr[33] = is_binary ? 1 : 0;
  append_u64_be(hdr.data() + 34, counter);
  return hdr;
}

std::array<uint8_t, 24> build_nacl_nonce(const std::array<uint8_t, 32>& sid,
                                         bool mobile_to_desktop,
                                         bool is_binary,
                                         uint64_t counter) {
  std::array<uint8_t, 24> n{};
  std::memcpy(n.data(), sid.data(), 12);
  n[12] = 2;
  n[13] = mobile_to_desktop ? 0 : 1;
  n[14] = is_binary ? 1 : 0;
  n[15] = 0;
  append_u64_be(n.data() + 16, counter);
  return n;
}

std::array<uint8_t, 12> build_gcm_iv(const std::array<uint8_t, 32>& sid,
                                     bool mobile_to_desktop,
                                     bool is_binary,
                                     uint64_t counter) {
  std::array<uint8_t, 12> iv{};
  iv[0] = sid[0];
  iv[1] = sid[1];
  iv[2] = 2;
  uint8_t dir = mobile_to_desktop ? 0 : 1;
  uint8_t kind = is_binary ? 1 : 0;
  iv[3] = uint8_t((dir << 1) | kind);
  append_u64_be(iv.data() + 4, counter);
  return iv;
}

bool valid_context(const json& ctx) {
  if (!ctx.is_object()) return false;
  std::string transport = ctx.value("transport", "");
  if (transport != "direct" && transport != "relay") return false;
  std::vector<std::string> req_keys = {"protocol", "initiator", "responder", "transport"};
  if (transport == "relay") req_keys.push_back("relayHostId");
  if (!has_exact_keys(ctx, req_keys)) return false;
  std::string proto = ctx.value("protocol", "");
  if (proto != brand::kE2eeProtocol && proto != "orca-mobile-e2ee") return false;
  return ctx.value("initiator", "") == "mobile" && ctx.value("responder", "") == "desktop";
}

bool valid_capabilities(const json& caps) {
  if (!caps.is_object()) return false;
  bool has_ciphers = caps.contains("ciphers");
  std::vector<std::string> keys = has_ciphers
                                      ? std::vector<std::string>{"framing", "payloadKinds", "ciphers"}
                                      : std::vector<std::string>{"framing", "payloadKinds"};
  if (!has_exact_keys(caps, keys)) return false;
  if (caps.at("framing") != json::array({2})) return false;
  if (caps.at("payloadKinds") != json::array({"text", "binary"})) return false;
  if (has_ciphers) {
    const auto& cs = caps.at("ciphers");
    if (!cs.is_array() || cs.empty() || cs.size() > 2) return false;
    for (const auto& c : cs) {
      if (!c.is_string()) return false;
      std::string s = c.get<std::string>();
      if (s != "xsalsa20-poly1305" && s != "aes-256-gcm") return false;
    }
  }
  return true;
}

std::string sha256_token(const std::string& token) {
  return crypto::sha256_hex(token);
}

const std::set<std::string> kDesktopOnlySettingKeys = {
    "desktopExperiments",
    "desktopSourceControl",
    "desktopShell",
    "nativeChatInlineVisuals",
    "nativeChatInheritShellEnvironment",
    "nativeChatShellEnvironmentVariables",
    "nativeChatPromptSuggestions",
    "terminalDefaultShell",
    "terminalDefaultShellArgs",
    "personalAgentSlots",
    "chatNaming"};

const std::set<std::string> kMobileAllowlist = {
    "status.get",
    "pairing.exchangeTicket",
    "pairing.getDirectEndpoints",
    "pairing.getEndpoints",
    "pairing.registerDeviceKey",
    "settings.get",
    "settings.update",
    "settings.getAgentLaunch",
    "settings.getTerminalQuickCommands",
    "settings.updateTerminalQuickCommands",
    "settings.mutateNativeChatSessionOptions",
    "repo.list",
    "repo.add",
    "repo.create",
    "repo.clone",
    "repo.cloneCancellable",
    "repo.cloneCancel",
    "repo.checkCloneTarget",
    "repo.update",
    "repo.hooks",
    "repo.searchRefs",
    "repo.baseRefDefault",
    "repo.defaultCreateParent",
    "repo.gitAvailable",
    "repo.sparsePresets",
    "repo.saveSparsePreset",
    "project.list",
    "projectGroup.list",
    "projectHostSetup.list",
    "folderWorkspace.list",
    "folderWorkspace.create",
    "folderWorkspace.delete",
    "worktree.list",
    "worktree.show",
    "worktree.create",
    "worktree.set",
    "worktree.rm",
    "worktree.activate",
    "worktree.ps",
    "worktree.sleep",
    "worktree.lineageList",
    "worktree.forceDeleteBranch",
    "worktree.listRetiredNames",
    "worktree.prefetchCreateBase",
    "worktree.resolveMrBase",
    "worktree.resolvePrBase",
    "worktree.runApprovedSetup",
    "files.readDir",
    "files.readPreview",
    "files.read",
    "files.readChunk",
    "files.stat",
    "files.writeIfUnchanged",
    "files.createFile",
    "files.createDir",
    "files.copy",
    "files.delete",
    "files.rename",
    "files.list",
    "files.listAll",
    "files.search",
    "files.searchPaths",
    "files.uploadBegin",
    "files.saveChunk",
    "files.uploadCommit",
    "files.saveAbort",
    "git.status",
    "git.diff",
    "git.stage",
    "git.unstage",
    "git.bulkStage",
    "git.bulkUnstage",
    "git.discard",
    "git.commit",
    "git.fetch",
    "git.pull",
    "git.push",
    "git.checkout",
    "git.rebaseFromBase",
    "git.abortRebase",
    "git.completeMerge",
    "git.abortMerge",
    "git.resolveConflict",
    "git.history",
    "git.branchCompare",
    "git.branchDiff",
    "git.commitCompare",
    "git.commitDiff",
    "git.checkIgnored",
    "git.atRiskLocalFiles",
    "git.discoverCommitMessageModels",
    "git.generateCommitMessage",
    "git.cancelGenerateCommitMessage",
    "git.generatePullRequestFields",
    "git.cancelGeneratePullRequestFields",
    "git.localBranches",
    "git.upstreamStatus",
    "git.fastForward",
    "git.forkSync",
    "git.remoteCommitUrl",
    "terminal.multiplex",
    "terminal.subscribe",
    "terminal.unsubscribe",
    "terminal.create",
    "terminal.list",
    "terminal.read",
    "terminal.send",
    "terminal.close",
    "terminal.closeTab",
    "terminal.closeAll",
    "terminal.rename",
    "terminal.focus",
    "terminal.inspectProcess",
    "terminal.setDisplayMode",
    "terminal.getDisplayMode",
    "terminal.getAutoRestoreFit",
    "terminal.setAutoRestoreFit",
    "terminal.updateViewport",
    "terminal.ackOutput",
    "terminal.openInputSession",
    "terminal.wait",
    "session.readTerminalScrollback",
    "session.tabs.list",
    "session.tabs.listAll",
    "session.tabs.createTerminal",
    "session.tabs.reopenClosed",
    "orchestration.workerDockRead",
    "orchestration.workerDockSubscribe",
    "orchestration.workerApprovalsSubscribe",
    "orchestration.workerApprovalsUnsubscribe",
    "orchestration.approvalAnswer",
    "orchestration.partyLocation",
    "orchestration.partyOpen",
    "orchestration.workerAutoClose",
    "orchestration.workerKeepOpen",
    "orchestration.workerTerminalUserInput",
    "orchestration.workerChatTouch",
    "aiVault.listSessions",
    "aiVault.prepareSessionHandoffPrompt",
    "aiVault.prepareSessionResume",
    "aiVault.resolveSessionTitles",
    "aiVault.searchSessions",
    "aiVault.searchStatus",
    "skills.discover",
    "rpc.cancel",
};

const std::set<std::string> kMobileAllowPrefixes = {
    "hostedReview.", "github.", "gitlab.", "agentSession.", "agentSessionAttachment.",
    "notifications.", "preflight."};

}  // namespace

std::optional<json> E2eeV2Session::accept_hello(const json& hello,
                                                const crypto::X25519KeyPair& host_kp,
                                                const std::array<uint8_t, 32>& desktop_nonce) {
  if (!has_exact_keys(hello, {"type", "v", "clientPublicKeyB64", "clientNonceB64", "capabilities", "context"})) {
    return std::nullopt;
  }
  if (hello.value("type", "") != "e2ee_hello" || hello.value("v", 0) != 2) return std::nullopt;
  if (!valid_capabilities(hello.at("capabilities")) || !valid_context(hello.at("context"))) {
    return std::nullopt;
  }
  auto cpub_opt = crypto::base64_decode_canonical(hello.at("clientPublicKeyB64").get<std::string>(), 32);
  auto cn_opt = crypto::base64_decode_canonical(hello.at("clientNonceB64").get<std::string>(), 32);
  if (!cpub_opt || !cn_opt) return std::nullopt;

  std::array<uint8_t, 32> cpub{}, cn{};
  std::memcpy(cpub.data(), cpub_opt->data(), 32);
  std::memcpy(cn.data(), cn_opt->data(), 32);

  protocol = hello.at("context").at("protocol").get<std::string>();
  json selection = {{"framing", 2}, {"payloadKinds", json::array({"text", "binary"})}};
  if (hello.at("capabilities").contains("ciphers")) {
    auto cs = hello.at("capabilities").at("ciphers").get<std::vector<std::string>>();
    cipher = (std::find(cs.begin(), cs.end(), "xsalsa20-poly1305") != cs.end())
                 ? "xsalsa20-poly1305"
                 : cs[0];
    selection["cipher"] = cipher;
  } else {
    cipher = "xsalsa20-poly1305";
  }

  json ready = {
      {"type", "e2ee_ready"},
      {"v", 2},
      {"desktopPublicKeyB64", crypto::base64_encode(host_kp.public_key)},
      {"clientNonceB64", hello.at("clientNonceB64")},
      {"desktopNonceB64", crypto::base64_encode(desktop_nonce)},
      {"selection", selection},
      {"context", hello.at("context")}};

  auto shared = crypto::box_beforenm(cpub, host_kp.secret_key);
  auto transcript = encode_v2_transcript(hello, ready, cpub, host_kp.public_key, cn, desktop_nonce);
  schedule = derive_schedule(protocol, shared, transcript, cn, desktop_nonce);
  inbound_counter = 0;
  outbound_counter = 0;
  return ready;
}

json E2eeV2Session::make_hello(const crypto::X25519KeyPair& client_kp,
                               const std::array<uint8_t, 32>& client_nonce,
                               const std::string& protocol,
                               const std::string& transport,
                               const std::vector<std::string>& ciphers) {
  json caps = {{"framing", json::array({2})}, {"payloadKinds", json::array({"text", "binary"})}};
  if (!ciphers.empty()) caps["ciphers"] = ciphers;
  return {
      {"type", "e2ee_hello"},
      {"v", 2},
      {"clientPublicKeyB64", crypto::base64_encode(client_kp.public_key)},
      {"clientNonceB64", crypto::base64_encode(client_nonce)},
      {"capabilities", caps},
      {"context",
       {{"protocol", protocol},
        {"initiator", "mobile"},
        {"responder", "desktop"},
        {"transport", transport}}}};
}

bool E2eeV2Session::accept_ready(const json& hello,
                                 const json& ready,
                                 const crypto::X25519KeyPair& client_kp,
                                 const std::array<uint8_t, 32>& pinned_host_pub) {
  if (!has_exact_keys(ready, {"type", "v", "desktopPublicKeyB64", "clientNonceB64", "desktopNonceB64", "selection", "context"})) {
    return false;
  }
  if (ready.value("type", "") != "e2ee_ready" || ready.value("v", 0) != 2) return false;
  if (ready.at("clientNonceB64") != hello.at("clientNonceB64")) return false;
  if (ready.at("context") != hello.at("context")) return false;
  auto dpub_opt = crypto::base64_decode_canonical(ready.at("desktopPublicKeyB64").get<std::string>(), 32);
  auto cn_opt = crypto::base64_decode_canonical(hello.at("clientNonceB64").get<std::string>(), 32);
  auto dn_opt = crypto::base64_decode_canonical(ready.at("desktopNonceB64").get<std::string>(), 32);
  if (!dpub_opt || !cn_opt || !dn_opt) return false;
  if (!crypto::constant_time_equal(*dpub_opt, pinned_host_pub)) return false;

  std::array<uint8_t, 32> cpub = client_kp.public_key, dpub{}, cn{}, dn{};
  std::memcpy(dpub.data(), dpub_opt->data(), 32);
  std::memcpy(cn.data(), cn_opt->data(), 32);
  std::memcpy(dn.data(), dn_opt->data(), 32);

  protocol = hello.at("context").at("protocol").get<std::string>();
  cipher = ready.at("selection").value("cipher", std::string("xsalsa20-poly1305"));
  auto shared = crypto::box_beforenm(dpub, client_kp.secret_key);
  auto transcript = encode_v2_transcript(hello, ready, cpub, dpub, cn, dn);
  schedule = derive_schedule(protocol, shared, transcript, cn, dn);
  inbound_counter = 0;
  outbound_counter = 0;
  return true;
}

crypto::Bytes E2eeV2Session::seal_bytes(std::span<const uint8_t> payload,
                                        bool mobile_to_desktop,
                                        bool is_binary) {
  const uint64_t ctr = outbound_counter++;
  const auto& key = mobile_to_desktop ? schedule.mobile_to_desktop_key : schedule.desktop_to_mobile_key;
  auto hdr = build_header(schedule.session_id, mobile_to_desktop, is_binary, ctr);
  if (cipher == "aes-256-gcm") {
    auto iv = build_gcm_iv(schedule.session_id, mobile_to_desktop, is_binary, ctr);
    auto sealed = crypto::aes256_gcm_seal(key, iv, hdr, payload);
    crypto::Bytes out;
    out.reserve(12 + 16 + sealed.ct.size());
    append_bytes(out, sealed.iv);
    append_bytes(out, sealed.tag);
    append_bytes(out, sealed.ct);
    return out;
  }
  auto nonce = build_nacl_nonce(schedule.session_id, mobile_to_desktop, is_binary, ctr);
  crypto::Bytes pt(hdr.size() + payload.size());
  std::memcpy(pt.data(), hdr.data(), hdr.size());
  if (!payload.empty()) std::memcpy(pt.data() + hdr.size(), payload.data(), payload.size());
  auto box = crypto::secretbox_seal(pt, nonce, key);
  crypto::Bytes out;
  out.reserve(24 + box.size());
  append_bytes(out, nonce);
  append_bytes(out, box);
  return out;
}

std::optional<crypto::Bytes> E2eeV2Session::open_bytes(std::span<const uint8_t> frame,
                                                       bool mobile_to_desktop,
                                                       bool is_binary) {
  const uint64_t ctr = inbound_counter;
  const auto& key = mobile_to_desktop ? schedule.mobile_to_desktop_key : schedule.desktop_to_mobile_key;
  auto hdr = build_header(schedule.session_id, mobile_to_desktop, is_binary, ctr);
  if (cipher == "aes-256-gcm") {
    if (frame.size() < 28) return std::nullopt;
    auto iv = build_gcm_iv(schedule.session_id, mobile_to_desktop, is_binary, ctr);
    if (!crypto::constant_time_equal(frame.subspan(0, 12), iv)) return std::nullopt;
    auto pt = crypto::aes256_gcm_open(key, iv, frame.subspan(12, 16), hdr, frame.subspan(28));
    if (!pt) return std::nullopt;
    ++inbound_counter;
    return pt;
  }
  if (frame.size() < 24 + 16 + 42) return std::nullopt;
  auto nonce = build_nacl_nonce(schedule.session_id, mobile_to_desktop, is_binary, ctr);
  if (!crypto::constant_time_equal(frame.subspan(0, 24), nonce)) return std::nullopt;
  auto pt = crypto::secretbox_open(frame.subspan(24), nonce, key);
  if (!pt || pt->size() < 42) return std::nullopt;
  if (!crypto::constant_time_equal(std::span<const uint8_t>(pt->data(), 42), hdr)) return std::nullopt;
  ++inbound_counter;
  return crypto::Bytes(pt->begin() + 42, pt->end());
}

std::string E2eeV2Session::seal_text(std::string_view plaintext, bool mobile_to_desktop) {
  auto bytes = seal_bytes(
      std::span<const uint8_t>(reinterpret_cast<const uint8_t*>(plaintext.data()), plaintext.size()),
      mobile_to_desktop, false);
  return crypto::base64_encode(bytes);
}

std::optional<std::string> E2eeV2Session::open_text(std::string_view frame_b64, bool mobile_to_desktop) {
  auto raw = crypto::base64_decode(frame_b64);
  if (!raw) return std::nullopt;
  if (crypto::base64_encode(*raw) != frame_b64) return std::nullopt;
  auto pt = open_bytes(*raw, mobile_to_desktop, false);
  if (!pt) return std::nullopt;
  return std::string(reinterpret_cast<const char*>(pt->data()), pt->size());
}

MobileE2eeListener::MobileE2eeListener(std::string profile_dir, RpcCallback on_rpc, CloseCallback on_close)
    : profile_dir_(std::move(profile_dir)), on_rpc_(std::move(on_rpc)), on_close_(std::move(on_close)) {
  load_or_create_keypair();
  load_devices();
}

MobileE2eeListener::~MobileE2eeListener() {
  stop();
}

void MobileE2eeListener::load_or_create_keypair() {
  std::string path = fs::join_path(profile_dir_, brand::kKeypairFile);
  if (auto raw = fs::read_file(path)) {
    try {
      auto j = json::parse(*raw);
      auto pub = crypto::base64_decode_canonical(j.value("publicKeyB64", ""), 32);
      auto sec = crypto::base64_decode_canonical(j.value("secretKeyB64", ""), 32);
      if (pub && sec) {
        std::memcpy(host_kp_.public_key.data(), pub->data(), 32);
        std::memcpy(host_kp_.secret_key.data(), sec->data(), 32);
        return;
      }
    } catch (...) {
    }
  }
  host_kp_ = crypto::x25519_keypair();
  json j = {{"v", 1},
            {"publicKeyB64", crypto::base64_encode(host_kp_.public_key)},
            {"secretKeyB64", crypto::base64_encode(host_kp_.secret_key)}};
  fs::write_secure_file_atomic(path, j.dump(2));
}

void MobileE2eeListener::load_devices() {
  std::string path = fs::join_path(profile_dir_, brand::kDevicesFile);
  auto raw = fs::read_file(path);
  if (!raw) return;
  try {
    auto j = json::parse(*raw);
    json arr = j.is_array() ? j : j.value("devices", json::array());
    for (const auto& d : arr) {
      if (!d.is_object()) continue;
      PairedDeviceRecord r;
      r.device_id = d.value("deviceId", "");
      r.name = d.value("name", "Phone");
      r.scope = d.value("scope", "mobile");
      r.token_hash = d.value("tokenHash", "");
      r.exchange_token_hash = d.value("exchangeTokenHash", "");
      r.offer_expires_at = d.value("offerExpiresAt", int64_t(0));
      r.first_signed_in_at = d.value("firstSignedInAt", int64_t(0));
      r.created_at = d.value("createdAt", int64_t(0));
      r.revoked_at = d.value("revokedAt", int64_t(0));
      r.credential_revision = d.value("credentialRevision", 1);
      if (!r.device_id.empty()) devices_.push_back(std::move(r));
    }
  } catch (...) {
  }
}

void MobileE2eeListener::save_devices() const {
  json arr = json::array();
  for (const auto& r : devices_) {
    json d = {
        {"deviceId", r.device_id},
        {"name", r.name},
        {"scope", r.scope},
        {"tokenHash", r.token_hash},
        {"credentialRevision", r.credential_revision},
        {"createdAt", r.created_at}};
    if (!r.exchange_token_hash.empty()) d["exchangeTokenHash"] = r.exchange_token_hash;
    if (r.offer_expires_at > 0) d["offerExpiresAt"] = r.offer_expires_at;
    if (r.first_signed_in_at > 0) d["firstSignedInAt"] = r.first_signed_in_at;
    if (r.revoked_at > 0) d["revokedAt"] = r.revoked_at;
    arr.push_back(std::move(d));
  }
  json root = {{"v", 1}, {"devices", arr}};
  fs::write_secure_file_atomic(fs::join_path(profile_dir_, brand::kDevicesFile), root.dump(2));
}

json MobileE2eeListener::list_network_interfaces() const {
  json interfaces = json::array();
  struct ifaddrs* ifa = nullptr;
  if (getifaddrs(&ifa) == 0) {
    for (auto* cur = ifa; cur; cur = cur->ifa_next) {
      if (!cur->ifa_addr || cur->ifa_addr->sa_family != AF_INET) continue;
      if ((cur->ifa_flags & IFF_UP) == 0 || (cur->ifa_flags & IFF_LOOPBACK) != 0) continue;
      char buf[INET_ADDRSTRLEN]{};
      const auto* sin = reinterpret_cast<const struct sockaddr_in*>(cur->ifa_addr);
      if (!inet_ntop(AF_INET, &sin->sin_addr, buf, sizeof(buf))) continue;
      std::string ip(buf);
      if (!is_non_public_ipv4(ip) || ip.rfind("127.", 0) == 0) continue;
      std::string name(cur->ifa_name);
      bool is_tailscale = ip.rfind("100.", 0) == 0 && name.find("tail") != std::string::npos;
      std::string kind = is_tailscale ? "tailscale" : (name.rfind("tun", 0) == 0 || name.rfind("wg", 0) == 0 ? "vpn" : "lan");
      interfaces.push_back({
          {"name", name},
          {"address", ip},
          {"family", "IPv4"},
          {"kind", kind},
          {"tailscale", is_tailscale},
          {"hasDefaultRoute", interfaces.empty()},
          {"label", name + " (" + ip + ")"}});
    }
    freeifaddrs(ifa);
  }
  std::lock_guard<std::mutex> lock(mu_);
  json res = {
      {"interfaces", interfaces},
      {"mobileAddress", active_address_.empty() ? json(nullptr) : json(active_address_)},
      {"mobileEndpoint", active_address_.empty() ? json(nullptr) : json("ws://" + active_address_ + ":" + std::to_string(resolved_port_))}};
  return res;
}

std::string MobileE2eeListener::active_address() const {
  std::lock_guard<std::mutex> lock(mu_);
  return active_address_;
}

std::string MobileE2eeListener::active_endpoint() const {
  std::lock_guard<std::mutex> lock(mu_);
  if (active_address_.empty()) return "";
  return "ws://" + active_address_ + ":" + std::to_string(resolved_port_);
}

bool MobileE2eeListener::start_on_address(const std::string& address, std::string& error_out) {
  std::unique_ptr<HttpWsServer> old;
  {
    std::lock_guard<std::mutex> lock(mu_);
    if (!active_address_.empty() && active_address_ != address) {
      error_out = "Turn off mobile access before changing networks.";
      return false;
    }
    if (active_address_ == address && server_ && server_->running()) return true;
    if (address != "0.0.0.0" && !is_non_public_ipv4(address)) {
      error_out = "Address must be a private LAN, VPN, or Tailscale IPv4 address.";
      return false;
    }
    HttpWsConfig cfg;
    cfg.bind_ip = address;
    cfg.port = has_resolved_port_ ? resolved_port_ : 6768;
    cfg.accept_private_peers_only = true;
    cfg.max_ws_frame_bytes = 1048576;
    cfg.http_handler = [](const HttpRequest&) -> std::optional<HttpResponse> {
      return HttpResponse{404, "text/plain", {}, ""};
    };
    cfg.ws_verify = [](const HttpRequest& req) {
      return is_non_public_ipv4(req.remote_ip) ? 200 : 403;
    };
    cfg.on_ws_open = [this](WsConnectionPtr c) { handle_ws_open(std::move(c)); };
    cfg.on_ws_message = [this](WsConnectionPtr c, bool bin, std::string p) {
      handle_ws_message(std::move(c), bin, std::move(p));
    };
    cfg.on_ws_close = [this](WsConnectionPtr c, uint16_t code) { handle_ws_close(std::move(c), code); };

    auto srv = std::make_unique<HttpWsServer>(std::move(cfg));
    if (!srv->start()) {
      cfg = HttpWsConfig{};
      cfg.bind_ip = address;
      cfg.port = 0;
      cfg.accept_private_peers_only = true;
      cfg.max_ws_frame_bytes = 1048576;
      cfg.http_handler = [](const HttpRequest&) -> std::optional<HttpResponse> {
        return HttpResponse{404, "text/plain", {}, ""};
      };
      cfg.ws_verify = [](const HttpRequest& req) {
        return is_non_public_ipv4(req.remote_ip) ? 200 : 403;
      };
      cfg.on_ws_open = [this](WsConnectionPtr c) { handle_ws_open(std::move(c)); };
      cfg.on_ws_message = [this](WsConnectionPtr c, bool bin, std::string p) {
        handle_ws_message(std::move(c), bin, std::move(p));
      };
      cfg.on_ws_close = [this](WsConnectionPtr c, uint16_t code) { handle_ws_close(std::move(c), code); };
      srv = std::make_unique<HttpWsServer>(std::move(cfg));
      if (!srv->start()) {
        error_out = "Failed to bind mobile listener on " + address;
        return false;
      }
    }
    resolved_port_ = srv->bound_port();
    has_resolved_port_ = true;
    active_address_ = address;
    server_ = std::move(srv);
  }
  notify_subscribers();
  return true;
}

void MobileE2eeListener::stop() {
  std::unique_ptr<HttpWsServer> srv;
  {
    std::lock_guard<std::mutex> lock(mu_);
    srv = std::move(server_);
    active_address_.clear();
  }
  if (srv) {
    srv->stop(1001);
    notify_subscribers();
  }
}

json MobileE2eeListener::create_offer(const std::string& address, bool rotate, std::string& error_out) {
  std::lock_guard<std::mutex> lock(mu_);
  std::string addr = address.empty() ? active_address_ : address;
  if (addr.empty()) {
    error_out = "Mobile listener is not active.";
    return {{"available", false}};
  }
  uint16_t port = has_resolved_port_ ? resolved_port_ : 6768;
  std::string endpoint = "ws://" + addr + ":" + std::to_string(port);
  int64_t now = now_epoch_ms();
  int64_t expires = now + 600000;  // 10 min

  if (!rotate) {
    for (const auto& d : devices_) {
      if (d.revoked_at == 0 && d.first_signed_in_at == 0 && d.offer_expires_at > now) {
        // Cannot recover raw ticket from hash; create fresh if rotated or requested.
        break;
      }
    }
  }
  std::string device_id = generate_uuid_v4();
  std::string ticket = crypto::random_hex(24);
  PairedDeviceRecord rec;
  rec.device_id = device_id;
  rec.name = "Mobile Phone";
  rec.scope = "mobile";
  rec.token_hash = sha256_token(ticket);
  rec.offer_expires_at = expires;
  rec.created_at = now;
  devices_.push_back(rec);
  save_devices();

  std::string pub_b64 = crypto::base64_encode(host_kp_.public_key);
  json payload = {
      {"v", 2},
      {"endpoint", endpoint},
      {"deviceToken", ticket},
      {"publicKeyB64", pub_b64},
      {"pairedDeviceId", device_id},
      {"scope", "mobile"}};
  std::string pstr = payload.dump();
  std::string code = crypto::base64url_encode(
      std::span<const uint8_t>(reinterpret_cast<const uint8_t*>(pstr.data()), pstr.size()));
  std::string url = std::string(brand::kProtocolScheme) + "://pair?code=" + code;
  // Notify async outside lock.
  std::thread([this] { notify_subscribers(); }).detach();
  return {
      {"available", true},
      {"deviceId", device_id},
      {"endpoint", endpoint},
      {"pairingUrl", url},
      {"qr", url},
      {"publicKeyB64", pub_b64},
      {"expiresAt", expires}};
}

json MobileE2eeListener::list_devices() const {
  std::lock_guard<std::mutex> lock(mu_);
  json arr = json::array();
  for (const auto& d : devices_) {
    if (d.revoked_at > 0) continue;
    if (d.first_signed_in_at == 0) continue;
    arr.push_back({
        {"deviceId", d.device_id},
        {"name", d.name},
        {"scope", d.scope},
        {"createdAt", d.created_at},
        {"lastSeenAt", d.first_signed_in_at},
        {"credentialRevision", d.credential_revision},
        {"status", "active"}});
  }
  return {{"devices", arr}};
}

json MobileE2eeListener::revoke_device(const std::string& device_id) {
  bool found = false;
  {
    std::lock_guard<std::mutex> lock(mu_);
    for (auto& d : devices_) {
      if (d.device_id == device_id && d.revoked_at == 0) {
        d.revoked_at = now_epoch_ms();
        d.token_hash.clear();
        d.exchange_token_hash.clear();
        found = true;
        break;
      }
    }
    if (found) save_devices();
  }
  if (found) notify_subscribers();
  return {{"status", found ? "revoked" : "not_found"}, {"deviceId", device_id}};
}

json MobileE2eeListener::exchange_ticket(const std::string& device_id,
                                         const std::string& new_device_token,
                                         std::string& error_out) {
  if (new_device_token.size() < 32 || new_device_token.size() > 256) {
    error_out = "Invalid device token length.";
    return json();
  }
  std::lock_guard<std::mutex> lock(mu_);
  int64_t now = now_epoch_ms();
  for (auto& d : devices_) {
    if (d.device_id == device_id && d.revoked_at == 0) {
      if (d.first_signed_in_at > 0 && now > d.first_signed_in_at + 600000) {
        error_out = "Ticket exchange window expired.";
        return json();
      }
      d.exchange_token_hash = sha256_token(new_device_token);
      save_devices();
      return {{"deviceId", device_id}};
    }
  }
  error_out = "Device not found.";
  return json();
}

json MobileE2eeListener::get_direct_endpoints() const {
  std::lock_guard<std::mutex> lock(mu_);
  json eps = json::array();
  if (active_address_ == "0.0.0.0") {
    struct ifaddrs* ifa = nullptr;
    if (getifaddrs(&ifa) == 0) {
      for (auto* cur = ifa; cur; cur = cur->ifa_next) {
        if (!cur->ifa_addr || cur->ifa_addr->sa_family != AF_INET) continue;
        if ((cur->ifa_flags & IFF_UP) == 0 || (cur->ifa_flags & IFF_LOOPBACK) != 0) continue;
        char buf[INET_ADDRSTRLEN]{};
        const auto* sin = reinterpret_cast<const struct sockaddr_in*>(cur->ifa_addr);
        if (!inet_ntop(AF_INET, &sin->sin_addr, buf, sizeof(buf))) continue;
        std::string ip(buf);
        if (!is_non_public_ipv4(ip) || ip.rfind("127.", 0) == 0) continue;
        eps.push_back("ws://" + ip + ":" + std::to_string(resolved_port_));
      }
      freeifaddrs(ifa);
    }
  } else if (!active_address_.empty()) {
    eps.push_back("ws://" + active_address_ + ":" + std::to_string(resolved_port_));
  }
  return {{"endpoints", eps}};
}

void MobileE2eeListener::add_subscriber(std::function<void(const json&)> cb, uint64_t& id_out) {
  std::lock_guard<std::mutex> lock(mu_);
  id_out = next_sub_id_++;
  subscribers_[id_out] = std::move(cb);
}

void MobileE2eeListener::remove_subscriber(uint64_t id) {
  std::lock_guard<std::mutex> lock(mu_);
  subscribers_.erase(id);
}

void MobileE2eeListener::notify_subscribers() {
  std::vector<std::function<void(const json&)>> cbs;
  json snapshot;
  {
    std::lock_guard<std::mutex> lock(mu_);
    for (auto& [_, cb] : subscribers_) cbs.push_back(cb);
    json arr = json::array();
    for (const auto& d : devices_) {
      if (d.revoked_at > 0) continue;
      arr.push_back({{"deviceId", d.device_id}, {"name", d.name}, {"scope", d.scope}});
    }
    snapshot = {
        {"type", "changed"},
        {"devices", arr},
        {"mobileAddress", active_address_.empty() ? json(nullptr) : json(active_address_)}};
  }
  for (auto& cb : cbs) cb(snapshot);
}

std::optional<PairedDeviceRecord> MobileE2eeListener::verify_token(const std::string& token,
                                                                   bool& is_ticket_out) {
  is_ticket_out = false;
  if (token.empty()) return std::nullopt;
  std::string h = sha256_token(token);
  int64_t now = now_epoch_ms();
  std::lock_guard<std::mutex> lock(mu_);
  for (auto& d : devices_) {
    if (d.revoked_at > 0) continue;
    if (!d.token_hash.empty() && crypto::constant_time_equal(d.token_hash, h)) {
      if (d.first_signed_in_at == 0) {
        if (d.offer_expires_at > 0 && now > d.offer_expires_at) return std::nullopt;
        d.first_signed_in_at = now;
        save_devices();
        is_ticket_out = true;
      } else if (!d.exchange_token_hash.empty()) {
        is_ticket_out = true;
      }
      return d;
    }
    if (!d.exchange_token_hash.empty() && crypto::constant_time_equal(d.exchange_token_hash, h)) {
      return d;
    }
  }
  return std::nullopt;
}

void MobileE2eeListener::promote_exchange_token_if_needed(const std::string& token) {
  std::string h = sha256_token(token);
  bool changed = false;
  {
    std::lock_guard<std::mutex> lock(mu_);
    for (auto& d : devices_) {
      if (d.revoked_at == 0 && !d.exchange_token_hash.empty() &&
          crypto::constant_time_equal(d.exchange_token_hash, h)) {
        d.token_hash = d.exchange_token_hash;
        d.exchange_token_hash.clear();
        d.first_signed_in_at = now_epoch_ms();
        d.offer_expires_at = 0;
        d.credential_revision++;
        save_devices();
        changed = true;
        break;
      }
    }
  }
  if (changed) notify_subscribers();
}

void MobileE2eeListener::handle_ws_open(WsConnectionPtr conn) {
  auto st = std::make_shared<ConnState>();
  st->connected_at = now_epoch_ms();
  conn->set_context(st);
}

void MobileE2eeListener::handle_ws_message(WsConnectionPtr conn, bool is_binary, std::string payload) {
  auto st = std::static_pointer_cast<ConnState>(conn->get_context());
  if (!st) return;
  std::unique_lock<std::mutex> lock(st->mu);
  if (st->phase == ConnState::Phase::WaitHello) {
    if (is_binary) {
      conn->close(4002, "Expected hello");
      return;
    }
    if (now_epoch_ms() - st->connected_at > 10000) {
      conn->close(4002, "E2EE handshake timeout");
      return;
    }
    json hello;
    try {
      hello = json::parse(payload);
    } catch (...) {
      conn->close(4002, "Invalid hello JSON");
      return;
    }
    std::array<uint8_t, 32> dnonce{};
    crypto::fill_random(dnonce);
    auto ready = st->e2ee.accept_hello(hello, host_kp_, dnonce);
    if (!ready) {
      conn->close(4002, "Invalid E2EE hello");
      return;
    }
    st->phase = ConnState::Phase::WaitAuth;
    lock.unlock();
    conn->send_text(ready->dump());
    return;
  }

  if (st->phase == ConnState::Phase::WaitAuth) {
    if (is_binary) {
      conn->close(4003, "Expected encrypted auth text");
      return;
    }
    auto plain = st->e2ee.open_text(payload, true);
    if (!plain) {
      conn->close(4003, "Auth decrypt failed");
      return;
    }
    json auth_msg;
    try {
      auth_msg = json::parse(*plain);
    } catch (...) {
      conn->close(4001, "Bad auth JSON");
      return;
    }
    auto fail_auth = [&](const std::string& code, const std::string& dev_id = "") {
      json err = {{"code", code}};
      if (!dev_id.empty()) err["deviceId"] = dev_id;
      json rep = {{"type", "e2ee_error"}, {"error", err}};
      std::string sealed = st->e2ee.seal_text(rep.dump(), false);
      conn->send_text(sealed);
      conn->close(4001, code);
    };
    if (auth_msg.value("type", "") != "e2ee_auth" || auth_msg.value("v", 0) != 2 ||
        auth_msg.value("transcriptHashB64", "") != st->e2ee.schedule.transcript_hash_b64) {
      fail_auth("bad_auth");
      return;
    }
    std::string token = auth_msg.value("deviceToken", "");
    bool is_ticket = false;
    auto dev = verify_token(token, is_ticket);
    if (!dev) {
      fail_auth("unauthorized");
      return;
    }
    promote_exchange_token_if_needed(token);
    st->auth.device_id = dev->device_id;
    st->auth.device_token = token;
    st->auth.scope = dev->scope;
    st->auth.is_ticket = is_ticket;
    if (auth_msg.contains("clientCapabilities") && auth_msg.at("clientCapabilities").is_array()) {
      st->auth.client_capabilities = auth_msg.at("clientCapabilities").get<std::vector<std::string>>();
    }
    st->phase = ConnState::Phase::Authenticated;
    json ok = {{"type", "e2ee_authenticated"},
               {"v", 2},
               {"transcriptHashB64", st->e2ee.schedule.transcript_hash_b64}};
    std::string sealed = st->e2ee.seal_text(ok.dump(), false);
    lock.unlock();
    conn->send_text(sealed);
    return;
  }

  // Authenticated traffic.
  if (is_binary) {
    auto pt = st->e2ee.open_bytes(
        std::span<const uint8_t>(reinterpret_cast<const uint8_t*>(payload.data()), payload.size()),
        true, true);
    if (!pt) {
      if (++st->decrypt_failures >= 5) conn->close(4003, "Too many decrypt failures");
      return;
    }
    st->decrypt_failures = 0;
    // Dispatch binary terminal frame through RPC callback wrapped as __binary.
    json bin_req = {{"__binary", crypto::base64_encode(*pt)}};
    auto auth = st->auth;
    lock.unlock();
    if (on_rpc_) {
      on_rpc_(
          conn, auth, bin_req,
          [this, conn, st](const json& resp) {
            std::lock_guard<std::mutex> wl(st->mu);
            if (conn->is_open()) conn->send_text(st->e2ee.seal_text(resp.dump(), false));
          },
          [this, conn, st](const std::vector<uint8_t>& frame) {
            std::lock_guard<std::mutex> wl(st->mu);
            if (conn->is_open()) conn->send_binary(st->e2ee.seal_bytes(frame, false, true));
          });
    }
    return;
  }

  auto plain = st->e2ee.open_text(payload, true);
  if (!plain) {
    if (++st->decrypt_failures >= 5) conn->close(4003, "Too many decrypt failures");
    return;
  }
  st->decrypt_failures = 0;
  json req;
  try {
    req = json::parse(*plain);
  } catch (...) {
    json err = {{"id", "unknown"}, {"ok", false}, {"error", {{"code", "bad_request"}, {"message", "Invalid JSON"}}}};
    conn->send_text(st->e2ee.seal_text(err.dump(), false));
    return;
  }
  auto auth = st->auth;
  lock.unlock();

  // Re-verify token revocation on every RPC.
  bool is_ticket = false;
  if (!verify_token(auth.device_token, is_ticket)) {
    std::lock_guard<std::mutex> wl(st->mu);
    json err = {{"id", req.value("id", "unknown")},
                {"ok", false},
                {"error", {{"code", "unauthorized"}, {"message", "Device revoked"}}}};
    conn->send_text(st->e2ee.seal_text(err.dump(), false));
    conn->close(4001, "device_revoked");
    return;
  }
  if (on_rpc_) {
    on_rpc_(
        conn, auth, req,
        [conn, st](const json& resp) {
          std::lock_guard<std::mutex> wl(st->mu);
          if (conn->is_open()) conn->send_text(st->e2ee.seal_text(resp.dump(), false));
        },
        [conn, st](const std::vector<uint8_t>& frame) {
          std::lock_guard<std::mutex> wl(st->mu);
          if (conn->is_open()) conn->send_binary(st->e2ee.seal_bytes(frame, false, true));
        });
  }
}

void MobileE2eeListener::handle_ws_close(WsConnectionPtr conn, uint16_t /*code*/) {
  if (on_close_) on_close_(conn->id());
}

bool MobileE2eeListener::is_mobile_rpc_allowed(const std::string& method) {
  if (method == "agentSession.backgroundCommand") return false;
  if (kMobileAllowlist.count(method)) return true;
  for (const auto& pfx : kMobileAllowPrefixes) {
    if (method.rfind(pfx, 0) == 0) return true;
  }
  return false;
}

bool MobileE2eeListener::is_desktop_only_setting_key(const std::string& key) {
  return kDesktopOnlySettingKeys.count(key) > 0;
}

json MobileE2eeListener::redact_settings_for_mobile(const json& full_settings) {
  if (!full_settings.is_object()) return full_settings;
  json out = full_settings;
  for (const auto& k : kDesktopOnlySettingKeys) out.erase(k);
  return out;
}

}  // namespace sunshine::net
