#pragma once

#include "common/json_canon.hpp"
#include "daemon/rpc_server.hpp"
#include "pty/pty_client.hpp"
#include "storage/catalog_store.hpp"
#include "storage/layout_store.hpp"
#include "storage/session_store.hpp"
#include "storage/settings_store.hpp"

#include <map>
#include <mutex>
#include <optional>
#include <set>
#include <string>

namespace sunshine::agents { class AgentHookServer; }

namespace sunshine::daemon {

class RpcTerminal {
 public:
  RpcTerminal(pty::PtyClient& pty,
              agents::AgentHookServer& hooks,
              storage::SettingsStore& settings,
              storage::CatalogStore& catalog,
              storage::SessionStore& session,
              storage::LayoutStore& layout,
              RpcSubscriptionTable& subs);

  json dispatch(const std::string& method,
                const json& params,
                const RpcContext& ctx,
                bool& handled);

  void handle_binary_frame(uint64_t conn_id, const std::vector<uint8_t>& bytes);
  void handle_pty_event(const json& ev);
  void drop_conn(uint64_t conn_id);
  json launch_agent(const json& params);
  bool has_terminal(const std::string& handle);

  std::string spawn_for_pane(const std::string& ws_id,
                             const std::string& tab_id,
                             const std::string& leaf_id,
                             const std::string& launch_agent);
  void kill_pty(const std::string& pty_id);
  std::set<std::string> list_live_pty_ids_if_running();

 private:
  struct MultiplexConn {
    uint64_t conn_id = 0;
    bool mobile = false;
    std::string sub_id;
    EventSink emit_event;
    BinarySink send_binary;
    std::map<uint32_t, std::string> stream_to_handle;
    std::map<std::string, std::set<uint32_t>> handle_to_stream;
    std::map<std::string, uint64_t> stream_seq;
  };

  json list_terminals(const json& params);
  json terminal_io(const std::string& method, const json& params, const std::atomic<bool>* cancel);
  bool hibernate_terminal(const json& params, uint64_t conn_id);
  json create_terminal(const json& params, const std::string& program = {},
                       const json& args = json::array());
  json stop_terminals(const std::string& method, const json& params);

  pty::PtyClient& pty_;
  agents::AgentHookServer& hooks_;
  storage::SettingsStore& settings_;
  storage::CatalogStore& catalog_;
  storage::SessionStore& session_;
  storage::LayoutStore& layout_;
  RpcSubscriptionTable& subs_;

  std::mutex mu_;
  std::map<uint64_t, MultiplexConn> mux_by_conn_;
  std::map<uint64_t, std::pair<std::string, EventSink>> term_subs_;
  uint64_t next_sub_ = 1;
  std::optional<int64_t> auto_restore_fit_ms_;
};

}  // namespace sunshine::daemon
