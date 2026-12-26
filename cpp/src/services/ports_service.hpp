#pragma once

#include "common/json_canon.hpp"

#include <string>
#include <vector>

namespace sunshine::services {

struct ListeningPort {
  int port = 0;
  std::string address;
  int pid = 0;
  std::string process_name;
  std::string command_line;
  std::string cwd;
};

class PortsService {
 public:
  std::vector<ListeningPort> list_listening_ports() const;

  json scan(const json& params);
  json scan_host(const json& params);
  json kill_host(const json& params);
  json probe_page(const json& params);
};

}  // namespace sunshine::services
