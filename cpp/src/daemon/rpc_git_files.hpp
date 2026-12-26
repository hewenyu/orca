#pragma once

#include "common/json_canon.hpp"
#include "daemon/rpc_server.hpp"
#include "services/ai_vault_service.hpp"
#include "services/files_service.hpp"
#include "services/git_service.hpp"
#include "services/link_preview_service.hpp"
#include "services/ports_service.hpp"
#include "services/skills_service.hpp"
#include "services/trash_service.hpp"

#include <string>

namespace sunshine::daemon {

class RpcGitFiles {
 public:
  RpcGitFiles(services::FilesService& files,
              services::TrashService& trash,
              services::GitService& git,
              services::PortsService& ports,
              services::LinkPreviewService& links,
              services::SkillsService& skills,
              services::AiVaultService& vault,
              RpcSubscriptionTable& subs);

  json dispatch(const std::string& method,
                const json& params,
                const RpcContext& ctx,
                bool& handled);

 private:
  services::FilesService& files_;
  services::TrashService& trash_;
  services::GitService& git_;
  services::PortsService& ports_;
  services::LinkPreviewService& links_;
  services::SkillsService& skills_;
  services::AiVaultService& vault_;
  RpcSubscriptionTable& subs_;
};

}  // namespace sunshine::daemon
