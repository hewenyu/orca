#include "agents/attachment_store.hpp"

#include "common/fs_atomic.hpp"
#include "common/uuid.hpp"
#include "crypto/crypto.hpp"

#include <errno.h>
#include <fcntl.h>
#include <unistd.h>

#include <cstring>

namespace sunshine::agents {

AttachmentStore::AttachmentStore(std::string profile_dir)
    : root_dir_(fs::join_path(profile_dir, "agent-attachments")) {
  fs::ensure_dir(root_dir_, 0700);
}

AttachmentStore::~AttachmentStore() {
  std::lock_guard<std::mutex> lk(mu_);
  for (auto& [_, p] : pending_) {
    if (p.fd >= 0) ::close(p.fd);
    if (!p.temp_path.empty()) ::unlink(p.temp_path.c_str());
  }
}

json AttachmentStore::upload_start(const json& params) {
  std::string mime = params.value("mimeType", "application/octet-stream");
  uint64_t expected_size = params.value("size", uint64_t{0});
  if (expected_size > kMaxFileBytes) {
    return json{{"error", {{"code", "attachment_too_large"}, {"message", "Attachment exceeds 50 MiB limit"}}}};
  }
  std::string sid = params.value("sessionId", "");
  if (mime.starts_with("image/")) {
    std::lock_guard<std::mutex> lk(mu_);
    size_t img_count = 0;
    uint64_t img_bytes = 0;
    for (const auto& [_, s] : stored_) {
      if (s.session_id == sid && s.mime_type.starts_with("image/")) {
        img_count++;
        img_bytes += s.size;
      }
    }
    if (img_count >= kMaxImagesPerSession || img_bytes + expected_size > kMaxTotalImageBytes) {
      return json{{"error", {{"code", "image_cap_exceeded"}, {"message", "Image count or 64 MiB cap exceeded"}}}};
    }
  }
  fs::ensure_dir(root_dir_, 0700);
  std::string id = "att_" + generate_uuid_v4();
  std::string tmp = fs::join_path(root_dir_, id + ".part");
  int fd = ::open(tmp.c_str(), O_WRONLY | O_CREAT | O_EXCL, 0600);
  if (fd < 0) {
    return json{{"error", {{"code", "io_error"}, {"message", std::strerror(errno)}}}};
  }
  std::lock_guard<std::mutex> lk(mu_);
  pending_[id] = PendingUpload{
      id, sid, params.value("fileName", "attachment"), mime, tmp, fd, 0, 0,
  };
  return json{{"uploadId", id}, {"maxChunkBytes", kMaxChunkRawBytes}, {"offset", 0}};
}

json AttachmentStore::upload_append(const json& params) {
  std::string id = params.value("uploadId", "");
  uint64_t offset = params.value("offset", uint64_t{0});
  std::string b64 = params.value("data", params.value("chunk", ""));
  if (b64.size() > kMaxChunkB64Bytes) {
    return json{{"error", {{"code", "chunk_too_large"}, {"message", "Base64 chunk exceeds 512 KiB"}}}};
  }
  auto raw = crypto::base64_decode(b64);
  if (!raw) {
    return json{{"error", {{"code", "invalid_base64"}, {"message", "Invalid base64 chunk"}}}};
  }
  if (raw->size() > kMaxChunkRawBytes) {
    return json{{"error", {{"code", "chunk_too_large"}, {"message", "Decoded chunk exceeds 384 KiB"}}}};
  }

  std::lock_guard<std::mutex> lk(mu_);
  auto it = pending_.find(id);
  if (it == pending_.end()) {
    return json{{"error", {{"code", "not_found"}, {"message", "Upload not found"}}}};
  }
  PendingUpload& p = it->second;
  if (offset != p.bytes_written) {
    return json{{"error", {{"code", "offset_mismatch"}, {"message", "Expected offset " + std::to_string(p.bytes_written)}}}};
  }
  if (p.bytes_written + raw->size() > kMaxFileBytes) {
    return json{{"error", {{"code", "attachment_too_large"}, {"message", "Attachment exceeds 50 MiB limit"}}}};
  }
  size_t off = 0;
  while (off < raw->size()) {
    ssize_t w = ::write(p.fd, raw->data() + off, raw->size() - off);
    if (w < 0) {
      if (errno == EINTR) continue;
      return json{{"error", {{"code", "io_error"}, {"message", std::strerror(errno)}}}};
    }
    off += static_cast<size_t>(w);
  }
  p.bytes_written += raw->size();
  p.append_count++;
  return json{{"ok", true}, {"offset", p.bytes_written}, {"appendCount", p.append_count}};
}

json AttachmentStore::upload_commit(const json& params) {
  std::string id = params.value("uploadId", "");
  PendingUpload p;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto it = pending_.find(id);
    if (it == pending_.end()) {
      return json{{"error", {{"code", "not_found"}, {"message", "Upload not found"}}}};
    }
    // Pitfall #5: Even a 0-byte attachment requires >= 1 uploadAppend at offset 0 before commit.
    if (it->second.append_count == 0) {
      return json{{"error", {{"code", "upload_empty_append_required"},
                             {"message", "Call uploadAppend at offset 0 before uploadCommit"}}}};
    }
    p = std::move(it->second);
    pending_.erase(it);
  }
  ::fsync(p.fd);
  ::close(p.fd);
  std::string final_path = fs::join_path(root_dir_, p.id);
  if (::rename(p.temp_path.c_str(), final_path.c_str()) != 0) {
    int e = errno;
    ::unlink(p.temp_path.c_str());
    return json{{"error", {{"code", "io_error"}, {"message", std::strerror(e)}}}};
  }
  auto content = fs::read_file(final_path, kMaxFileBytes).value_or("");
  std::string sha = crypto::sha256_hex(content);
  {
    std::lock_guard<std::mutex> lk(mu_);
    stored_[p.id] = StoredAttachment{p.id, p.session_id, p.file_name, p.mime_type, final_path, p.bytes_written, sha};
  }
  return json{
      {"attachmentId", p.id},
      {"fileName", p.file_name},
      {"mimeType", p.mime_type},
      {"size", p.bytes_written},
      {"sha256", sha},
      {"path", final_path},
  };
}

json AttachmentStore::upload_abort(const json& params) {
  std::string id = params.value("uploadId", "");
  std::lock_guard<std::mutex> lk(mu_);
  auto it = pending_.find(id);
  if (it != pending_.end()) {
    if (it->second.fd >= 0) ::close(it->second.fd);
    ::unlink(it->second.temp_path.c_str());
    pending_.erase(it);
  }
  return json{{"ok", true}};
}

json AttachmentStore::read(const json& params) {
  std::string id = params.value("attachmentId", params.value("id", ""));
  StoredAttachment s;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto it = stored_.find(id);
    if (it == stored_.end()) {
      return json{{"error", {{"code", "not_found"}, {"message", "Attachment not found"}}}};
    }
    s = it->second;
  }
  auto bytes = fs::read_file(s.path, kMaxFileBytes);
  if (!bytes) return json{{"error", {{"code", "not_found"}, {"message", "Attachment file missing"}}}};
  std::vector<uint8_t> raw(bytes->begin(), bytes->end());
  return json{
      {"attachmentId", s.id},
      {"fileName", s.file_name},
      {"mimeType", s.mime_type},
      {"size", s.size},
      {"sha256", s.sha256},
      {"data", crypto::base64_encode(raw)},
  };
}

json AttachmentStore::read_text_chunk(const json& params) {
  std::string id = params.value("attachmentId", params.value("id", ""));
  size_t offset = static_cast<size_t>(params.value("offset", int64_t{0}));
  size_t length = static_cast<size_t>(params.value("length", int64_t{65536}));
  StoredAttachment s;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto it = stored_.find(id);
    if (it == stored_.end()) {
      return json{{"error", {{"code", "not_found"}, {"message", "Attachment not found"}}}};
    }
    s = it->second;
  }
  auto bytes = fs::read_file(s.path, kMaxFileBytes).value_or("");
  if (offset > bytes.size()) offset = bytes.size();
  std::string slice = bytes.substr(offset, length);
  return json{
      {"attachmentId", s.id},
      {"offset", offset},
      {"text", slice},
      {"eof", offset + slice.size() >= bytes.size()},
  };
}

}  // namespace sunshine::agents
