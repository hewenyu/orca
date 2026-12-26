#pragma once

#include "common/json_canon.hpp"

#include <cstdint>
#include <map>
#include <mutex>
#include <optional>
#include <string>

namespace sunshine::agents {

class AttachmentStore {
 public:
  explicit AttachmentStore(std::string profile_dir);
  ~AttachmentStore();

  json upload_start(const json& params);
  json upload_append(const json& params);
  json upload_commit(const json& params);
  json upload_abort(const json& params);
  json read(const json& params);
  json read_text_chunk(const json& params);

  static constexpr size_t kMaxChunkRawBytes = 384 * 1024;
  static constexpr size_t kMaxChunkB64Bytes = 512 * 1024;
  static constexpr uint64_t kMaxFileBytes = 50ULL * 1024 * 1024;
  static constexpr size_t kMaxImagesPerSession = 20;
  static constexpr uint64_t kMaxTotalImageBytes = 64ULL * 1024 * 1024;

 private:
  struct PendingUpload {
    std::string id;
    std::string session_id;
    std::string file_name;
    std::string mime_type;
    std::string temp_path;
    int fd = -1;
    std::optional<uint64_t> expected_size;
    uint64_t bytes_written = 0;
    uint32_t append_count = 0;  // 0-byte upload still requires >= 1 uploadAppend at offset 0.
  };

  struct StoredAttachment {
    std::string id;
    std::string session_id;
    std::string file_name;
    std::string mime_type;
    std::string path;
    uint64_t size = 0;
    std::string sha256;
  };

  std::optional<StoredAttachment> lookup(const json& params) const;
  std::string root_dir_;
  std::string index_dir_;
  std::mutex mu_;
  std::map<std::string, PendingUpload> pending_;
};

}  // namespace sunshine::agents
