#pragma once

#include <string_view>

namespace sunshine::brand {

inline constexpr std::string_view kProductName = "Sunshine";
inline constexpr std::string_view kAppId = "com.hewenyu.sunshine";
inline constexpr std::string_view kVersion = "0.2.0";
inline constexpr std::string_view kProtocolScheme = "sunshine";
inline constexpr std::string_view kLegacyProtocolScheme = "orca";
inline constexpr std::string_view kCliCommand = "sunshine";
inline constexpr std::string_view kDevCliCommand = "sunshine-dev";
inline constexpr std::string_view kCliCommandEnvVar = "SUNSHINE_CLI_COMMAND";
inline constexpr std::string_view kDefaultProfileDirName = ".sunshine";
inline constexpr std::string_view kLegacyProfileDirName = ".sunshine-v2";
inline constexpr std::string_view kRuntimeMetadataFile = "sunshine-runtime.json";
inline constexpr std::string_view kLegacyRuntimeMetadataFile = "orca-runtime.json";
inline constexpr std::string_view kRuntimeSocketFile = "sunshine-runtime.sock";
inline constexpr std::string_view kLegacyRuntimeSocketFile = "orca-runtime.sock";
inline constexpr std::string_view kDaemonLockFile = "sunshined.lock";
inline constexpr std::string_view kDevicesFile = "sunshine-devices.json";
inline constexpr std::string_view kKeypairFile = "sunshine-e2ee-keypair.json";
inline constexpr std::string_view kSecretBindingsFile = "project-secret-bindings.json";
inline constexpr std::string_view kKeybindingsFile = "keybindings.json";
inline constexpr std::string_view kRepoConfigDir = ".sunshine";
inline constexpr std::string_view kLegacyRepoConfigDir = ".orca";
inline constexpr std::string_view kRepoOrchestrationFile = "orchestration.json";
inline constexpr std::string_view kRepoHooksFile = "sunshine.yaml";
inline constexpr std::string_view kLegacyRepoHooksFile = "orca.yaml";
inline constexpr std::string_view kRepoIssueCommandFile = "issue-command";
inline constexpr std::string_view kE2eeProtocol = "sunshine-mobile-e2ee";
inline constexpr std::string_view kE2eeTranscriptDomain = "sunshine-mobile-e2ee/v2/transcript";
inline constexpr std::string_view kE2eeSaltLabel = "sunshine-mobile-e2ee/v2/salt";
inline constexpr std::string_view kE2eeInfoLabel = "sunshine-mobile-e2ee/v2/session";
inline constexpr std::string_view kSessionAddressPrefix = "sunshine_session_id:";
inline constexpr std::string_view kLegacySessionAddressPrefix = "orca_session_id:";
inline constexpr std::string_view kTermProgram = "Sunshine";
inline constexpr std::string_view kCliSkillName = "sunshine-cli";
inline constexpr std::string_view kOrchestrationSkillName = "sunshine-orchestration";
inline constexpr std::string_view kCliSkillDigest =
    "a816afb7ccb82386c2aec23a5c430ffe884515a47d7c23df9478de6aca11e44e";
inline constexpr std::string_view kOrchestrationSkillDigest =
    "b74f16c88df259a11f1efcb9b31060b647de5515dd1d6495d340aefc3897d2ec";
inline constexpr int kSingleInstanceExitCode = 3;
inline constexpr int kStrictTwoLayerMaxDepth = 1;
inline constexpr int kOrchestrationContractVersion = 1;

}  // namespace sunshine::brand
