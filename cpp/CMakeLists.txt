cmake_minimum_required(VERSION 3.20)
project(sunshine_cpp LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_C_STANDARD 11)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

if(APPLE)
  if(NOT CMAKE_OSX_ARCHITECTURES)
    set(CMAKE_OSX_ARCHITECTURES arm64)
  endif()
endif()

find_package(Threads REQUIRED)

add_library(sunshine_sqlite3 STATIC
  third_party/sqlite3/sqlite3.c
)
target_include_directories(sunshine_sqlite3 PUBLIC third_party/sqlite3)
target_compile_definitions(sunshine_sqlite3 PRIVATE
  SQLITE_ENABLE_FTS5
  SQLITE_ENABLE_JSON1
  SQLITE_THREADSAFE=1
  SQLITE_OMIT_LOAD_EXTENSION
)
target_compile_options(sunshine_sqlite3 PRIVATE -w)

add_library(sunshine_tweetnacl STATIC
  third_party/tweetnacl/tweetnacl.c
  src/crypto/randombytes.c
)
target_include_directories(sunshine_tweetnacl PUBLIC third_party/tweetnacl)
target_compile_options(sunshine_tweetnacl PRIVATE -w)

add_library(sunshine_zstd STATIC
  third_party/zstd/zstddeclib.c
)
target_include_directories(sunshine_zstd PUBLIC third_party/zstd)
target_compile_options(sunshine_zstd PRIVATE -w)

set(SUNSHINE_CORE_SOURCES
  src/crypto/crypto.cpp
  src/common/json_canon.cpp
  src/common/utf_hash.cpp
  src/common/fs_atomic.cpp
  src/common/process.cpp
  src/common/uuid.cpp
  src/common/log.cpp
  src/net/event_loop.cpp
  src/net/http_ws_server.cpp
  src/net/ndjson_unix.cpp
  src/net/mobile_e2ee_listener.cpp
  src/pty/vt_emulator.cpp
  src/pty/program_status.cpp
  src/pty/program_activity.cpp
  src/pty/prompt_receipts.cpp
  src/pty/codex_activity.cpp
  src/pty/terminal_tail.cpp
  src/pty/pty_host.cpp
  src/pty/pty_client.cpp
  src/pty/terminal_multiplex.cpp
  src/storage/profile_store.cpp
  src/storage/session_store.cpp
  src/storage/layout_store.cpp
  src/storage/settings_store.cpp
  src/storage/catalog_store.cpp
  src/storage/secret_vault.cpp
  src/services/files_service.cpp
  src/services/trash_service.cpp
  src/services/git_service.cpp
  src/services/ports_service.cpp
  src/services/link_preview_service.cpp
  src/services/skills_service.cpp
  src/services/ai_vault_service.cpp
  src/services/vault_transcript.cpp
  src/services/vault_journal.cpp
  src/services/vault_node.cpp
  src/services/vault_listing.cpp
  src/services/vault_provider.cpp
  src/services/vault_agy.cpp
  src/services/vault_claude.cpp
  src/services/vault_sources.cpp
  src/services/vault_files.cpp
  src/services/vault_actions.cpp
  src/orchestration/orchestration_db.cpp
  src/orchestration/two_layer_guard.cpp
  src/orchestration/personal_service.cpp
  src/orchestration/worker_dock.cpp
  src/orchestration/worker_frames.cpp
  src/orchestration/rpc_orchestration.cpp
  src/agents/journal_engine.cpp
  src/agents/journal_frames.cpp
  src/agents/journal_turns.cpp
  src/agents/journal_steers.cpp
  src/agents/journal_queue.cpp
  src/agents/journal_rewind.cpp
  src/agents/journal_continuation.cpp
  src/agents/session_queue.cpp
  src/agents/harness_process.cpp
  src/agents/launch_environment.cpp
  src/agents/model_catalog.cpp
  src/agents/model_options.cpp
  src/agents/agent_interaction.cpp
  src/agents/provider_retry.cpp
  src/agents/tool_journal.cpp
  src/agents/codex_tools.cpp
  src/agents/codex_file_diff.cpp
  src/agents/agent_forms.cpp
  src/agents/attachment_store.cpp
  src/agents/agent_hook_server.cpp
  src/agents/agy_acp_adapter.cpp
  src/agents/agy_notice.cpp
  src/agents/agy_step.cpp
  src/agents/agy_steering.cpp
  src/agents/codex_appserver_adapter.cpp
  src/agents/codex_skills.cpp
  src/agents/message_skills.cpp
  src/agents/claude_stream_adapter.cpp
  src/agents/claude_prompts.cpp
  src/agents/claude_turns.cpp
  src/agents/agent_session_service.cpp
  src/agents/agent_conversations.cpp
  src/agents/session_delivery.cpp
  src/agents/session_mutations.cpp
  src/daemon/rpc_server.cpp
  src/daemon/cli_installation.cpp
  src/daemon/rpc_workbench.cpp
  src/daemon/rpc_git_files.cpp
  src/daemon/rpc_terminal.cpp
  src/daemon/terminal_io.cpp
  src/daemon/terminal_stop.cpp
  src/daemon/daemon_app.cpp
  src/daemon/worker_launch.cpp
)

add_library(sunshine_core STATIC ${SUNSHINE_CORE_SOURCES})
target_include_directories(sunshine_core PUBLIC
  src
  third_party
  third_party/sqlite3
  third_party/tweetnacl
  third_party/zstd
)
target_compile_options(sunshine_core PRIVATE
  -Wall -Wextra -Wpedantic -Wno-unused-parameter -Wno-missing-field-initializers
)
target_link_libraries(sunshine_core PUBLIC
  sunshine_sqlite3
  sunshine_tweetnacl
  sunshine_zstd
  Threads::Threads
)
if(UNIX AND NOT APPLE)
  target_link_libraries(sunshine_core PUBLIC util dl m)
endif()
if(APPLE)
  target_link_libraries(sunshine_core PUBLIC
    "-framework CoreFoundation"
    "-framework IOKit"
    "-framework Security"
  )
endif()

add_executable(Sunshine src/launcher_main.cpp)
target_link_libraries(Sunshine PRIVATE sunshine_core)

add_executable(sunshined src/daemon_main.cpp)
target_link_libraries(sunshined PRIVATE sunshine_core)

add_executable(sunshine src/cli_main.cpp)
target_link_libraries(sunshine PRIVATE sunshine_core)

add_executable(sunshine-keep-awake src/keep_awake_main.cpp)
if(APPLE)
  target_link_libraries(sunshine-keep-awake PRIVATE
    "-framework CoreFoundation"
    "-framework IOKit"
  )
endif()

# Symlink/alias installed alongside sunshined for NSH desktop capability lookup.
add_custom_command(TARGET sunshined POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E create_symlink sunshined $<TARGET_FILE_DIR:sunshined>/sunshine-headless-daemon
)

enable_testing()
add_executable(sunshine_cpp_tests
  tests/main_tests.cpp
  tests/test_crypto_e2ee.cpp
  tests/test_common.cpp
  tests/test_terminal_protocol.cpp
  tests/test_storage_orchestration.cpp
  tests/test_agent_adapters.cpp
  tests/test_http_ws_local.cpp
)
target_link_libraries(sunshine_cpp_tests PRIVATE sunshine_core)
add_test(NAME sunshine_cpp_tests COMMAND sunshine_cpp_tests)
