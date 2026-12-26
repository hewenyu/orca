#pragma once

#include "common/json_canon.hpp"

#include <atomic>
#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace sunshine::services {

class FilesService {
 public:
  FilesService() = default;
  ~FilesService();

  json read_dir(const json& params);
  json read_preview(const json& params);
  json read(const json& params);
  json read_chunk(const json& params);
  json stat(const json& params);
  json write_if_unchanged(const json& params);
  json format_text(const json& params);
  json create_file(const json& params);
  json create_dir(const json& params);
  json create_dir_no_clobber(const json& params);
  json copy(const json& params);
  json remove(const json& params);
  json rename(const json& params);
  json list(const json& params);
  json list_all(const json& params);
  json search_paths(const json& params);
  json search(const json& params, std::atomic<bool>* cancel = nullptr);
  json browse_server_dir(const json& params);
  json paths_exist(const json& params);
  json resolve_terminal_path(const json& params);

  json upload_begin(const json& params);
  json save_chunk(const json& params);
  json upload_commit(const json& params);
  json save_abort(const json& params);

  std::string start_watch(const std::string& root_path,
                          const std::vector<std::string>& paths,
                          std::function<void(const json&)> on_event,
                          std::string& err);
  void stop_watch(const std::string& watch_id);
  void stop_all_watches();

 private:
  struct StagedUpload {
    std::string id;
    std::string target_path;
    std::string temp_path;
    std::string root_path;
    int fd = -1;
    uint64_t bytes_written = 0;
    int64_t created_ms = 0;
  };

  struct WatchHandle {
    std::string id;
    std::string root_path;
    std::atomic<bool> stop{false};
    int wake_fd[2]{-1, -1};
    std::thread worker;
  };

  std::shared_ptr<std::mutex> get_path_mutex(const std::string& key);
  std::shared_ptr<std::mutex> get_inode_mutex(const std::string& key);

  std::mutex locks_mu_;
  std::map<std::string, std::shared_ptr<std::mutex>> path_locks_;
  std::map<std::string, std::shared_ptr<std::mutex>> inode_locks_;

  std::mutex uploads_mu_;
  std::map<std::string, StagedUpload> uploads_;

  std::mutex watches_mu_;
  std::map<std::string, std::unique_ptr<WatchHandle>> watches_;
};

}  // namespace sunshine::services
