#pragma once

#include "common/json_canon.hpp"
#include "daemon/rpc_server.hpp"
#include "net/mobile_e2ee_listener.hpp"
#include "storage/catalog_store.hpp"
#include "storage/layout_store.hpp"
#include "storage/secret_vault.hpp"
#include "storage/session_store.hpp"
#include "storage/settings_store.hpp"

#include <string>

namespace sunshine::daemon {

class RpcWorkbench {
 public:
  RpcWorkbench(std::string profile_dir,
               storage::CatalogStore& catalog,
               storage::LayoutStore& layout,
               storage::SessionStore& session,
               storage::SettingsStore& settings,
               storage::SecretVault& secrets,
               net::MobileE2eeListener& mobile,
               RpcSubscriptionTable& subs);

  json dispatch(const std::string& method,
                const json& params,
                const RpcContext& ctx,
                bool& handled);

 private:
  json cli_install_status() const;
  json cli_install();
  json cli_uninstall();

  std::string profile_dir_;
  storage::CatalogStore& catalog_;
  storage::LayoutStore& layout_;
  storage::SessionStore& session_;
  storage::SettingsStore& settings_;
  storage::SecretVault& secrets_;
  net::MobileE2eeListener& mobile_;
  RpcSubscriptionTable& subs_;
};

}  // namespace sunshine::daemon
