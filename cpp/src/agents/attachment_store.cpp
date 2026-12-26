#include "agents/attachment_store.hpp"

#include "agents/harness_process.hpp"
#include "common/fs_atomic.hpp"
#include "common/utf_hash.hpp"
#include "common/uuid.hpp"
#include "crypto/crypto.hpp"

#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

#include <algorithm>
#include <cerrno>
#include <cctype>
#include <cstring>

namespace sunshine::agents {
namespace {

json error(const std::string& code, const std::string& message) {
  return {{"error", {{"code", code}, {"message", message}}}};
}

bool valid_leaf(const std::string& name) {
  return !name.empty() && name.size() <= 200 && name != "." && name != ".." &&
         name != ".upload.part" && std::none_of(name.begin(), name.end(), [](unsigned char ch) {
           return ch < 32 || ch == 127 || ch == '/' || ch == '\\';
         });
}

bool upload_id(const std::string& id) {
  if (id.size() != 36) return false;
  for (size_t i = 0; i < id.size(); ++i) {
    bool dash = i == 8 || i == 13 || i == 18 || i == 23;
    if (dash ? id[i] != '-' : !std::isxdigit(static_cast<unsigned char>(id[i]))) return false;
  }
  return true;
}

std::string mime_type(std::string name, const std::string& fallback) {
  std::transform(name.begin(), name.end(), name.begin(), [](unsigned char c) { return std::tolower(c); });
  if (name.ends_with(".png")) return "image/png";
  if (name.ends_with(".jpg") || name.ends_with(".jpeg")) return "image/jpeg";
  if (name.ends_with(".gif")) return "image/gif";
  if (name.ends_with(".webp")) return "image/webp";
  return fallback.starts_with("image/") ? "application/octet-stream" : fallback;
}

std::string encode(std::string_view bytes) {
  return crypto::base64_encode({reinterpret_cast<const uint8_t*>(bytes.data()), bytes.size()});
}

std::optional<std::string> committed_bytes(const std::string& root, const std::string& id,
                                            const std::string& name, uint64_t size) {
  auto dir = fs::join_path(root, id);
  if (!fs::is_trusted_private_dir(root) || !fs::is_trusted_private_dir(dir)) return std::nullopt;
  int base = ::open(dir.c_str(), O_DIRECTORY | O_RDONLY | O_CLOEXEC | O_NOFOLLOW);
  if (base < 0) return std::nullopt;
  int fd = ::openat(base, name.c_str(), O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK);
  ::close(base);
  if (fd < 0) return std::nullopt;
  struct stat st {};
  if (::fstat(fd, &st) != 0 || !S_ISREG(st.st_mode) || st.st_size < 0 ||
      static_cast<uint64_t>(st.st_size) != size || size > AttachmentStore::kMaxFileBytes) {
    ::close(fd);
    return std::nullopt;
  }
  std::string bytes(size, '\0');
  size_t done = 0;
  while (done < size) {
    auto n = ::read(fd, bytes.data() + done, size - done);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) break;
    done += static_cast<size_t>(n);
  }
  ::close(fd);
  if (done != size) return std::nullopt;
  return bytes;
}

}  // namespace

AttachmentStore::AttachmentStore(std::string profile_dir)
    : root_dir_(fs::join_path(profile_dir, "agent-session-attachments")),
      index_dir_(fs::join_path(profile_dir, "agent-session-attachment-index")) {}

AttachmentStore::~AttachmentStore() {
  std::lock_guard lock(mu_);
  for (auto& [_, p] : pending_) {
    if (p.fd >= 0) ::close(p.fd);
    ::unlink(p.temp_path.c_str());
    ::rmdir(fs::join_path(root_dir_, p.id).c_str());
  }
}

json AttachmentStore::upload_start(const json& p) {
  auto name = string_field(p, "name", string_field(p, "fileName", "attachment"));
  auto sid = string_field(p, "sessionId");
  if (!valid_leaf(name) || sid.empty()) return error("invalid_params", "Invalid session or attachment name");
  auto mime = mime_type(name, string_field(p, "mimeType", "application/octet-stream"));
  std::optional<uint64_t> expected;
  if (p.contains("byteLength") || p.contains("size")) {
    const auto& size = p.at(p.contains("byteLength") ? "byteLength" : "size");
    if (!size.is_number_integer() || size.get<uint64_t>() > kMaxFileBytes) {
      return error("attachment_too_large", "Expected a byte length between 0 and 50 MiB");
    }
    expected = size.get<uint64_t>();
  }
  auto id = generate_uuid_v4();
  auto dir = fs::join_path(root_dir_, id);
  if (!fs::ensure_dir(root_dir_, 0700) || !fs::is_trusted_private_dir(root_dir_) ||
      !fs::ensure_dir(index_dir_, 0700) || !fs::is_trusted_private_dir(index_dir_) ||
      ::mkdir(dir.c_str(), 0700) != 0) return error("io_error", "Cannot prepare the chat attachment directory");
  auto tmp = fs::join_path(dir, ".upload.part");
  int fd = ::open(tmp.c_str(), O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC | O_NOFOLLOW, 0600);
  if (fd < 0) {
    ::rmdir(dir.c_str());
    return error("io_error", "Cannot create upload file");
  }
  std::lock_guard lock(mu_);
  pending_[id] = PendingUpload{id, sid, name, mime, tmp, fd, expected};
  return {{"uploadId", id}, {"maxChunkBytes", kMaxChunkRawBytes}, {"offset", 0}};
}

json AttachmentStore::upload_append(const json& p) {
  auto id = string_field(p, "uploadId");
  auto offset = p.value("offset", uint64_t{0});
  auto key = p.contains("contentBase64") ? "contentBase64" : p.contains("data") ? "data" : "chunk";
  if (!p.contains(key) || !p.at(key).is_string()) return error("invalid_base64", "Missing upload bytes");
  const auto& base64 = p.at(key).get_ref<const std::string&>();
  if (base64.size() > kMaxChunkB64Bytes) return error("chunk_too_large", "Upload chunk exceeds 384 KiB");
  auto bytes = crypto::base64_decode(base64);
  if (!bytes || bytes->size() > kMaxChunkRawBytes || crypto::base64_encode(*bytes) != base64) {
    return error("invalid_base64", "Invalid base64 chunk");
  }
  std::lock_guard lock(mu_);
  auto it = pending_.find(id);
  if (it == pending_.end()) return error("not_found", "Upload not found");
  auto& upload = it->second;
  if (offset != upload.bytes_written) return error("offset_mismatch", "Unexpected attachment byte offset");
  if (offset + bytes->size() > upload.expected_size.value_or(kMaxFileBytes)) {
    return error("length_mismatch", "Upload exceeds declared length or 50 MiB");
  }
  size_t off = 0;
  while (off < bytes->size()) {
    auto n = ::pwrite(upload.fd, bytes->data() + off, bytes->size() - off, offset + off);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return error("io_error", "Cannot write attachment bytes");
    off += static_cast<size_t>(n);
  }
  upload.bytes_written += bytes->size();
  ++upload.append_count;
  return {{"ok", true}, {"offset", upload.bytes_written}, {"appendCount", upload.append_count}};
}

json AttachmentStore::upload_commit(const json& params) {
  auto id = string_field(params, "uploadId");
  PendingUpload p;
  {
    std::lock_guard lock(mu_);
    auto it = pending_.find(id);
    if (it == pending_.end()) return error("not_found", "Upload not found");
    if (it->second.append_count == 0) {
      return error("upload_empty_append_required", "Even an empty file needs a first uploadAppend");
    }
    if (it->second.expected_size && it->second.bytes_written != *it->second.expected_size) {
      return error("length_mismatch", "Attachment upload is incomplete");
    }
    p = std::move(it->second);
    pending_.erase(it);
  }
  bool flushed = ::fsync(p.fd) == 0;
  bool closed = ::close(p.fd) == 0;
  auto dir = fs::join_path(root_dir_, id);
  auto path = fs::join_path(dir, p.file_name);
  if (!flushed || !closed || ::rename(p.temp_path.c_str(), path.c_str()) != 0) {
    ::unlink(p.temp_path.c_str());
    ::rmdir(dir.c_str());
    return error("io_error", "Unable to commit upload");
  }
  auto content = committed_bytes(root_dir_, id, p.file_name, p.bytes_written);
  auto sha = content ? crypto::sha256_hex(*content) : "";
  json metadata{{"sessionId", p.session_id}, {"name", p.file_name}, {"size", p.bytes_written},
                {"mimeType", p.mime_type}, {"sha256", sha}};
  if (!content || !fs::write_file_atomic(fs::join_path(index_dir_, id + ".json"), metadata.dump(), 0600)) {
    ::unlink(path.c_str());
    ::rmdir(dir.c_str());
    return error("io_error", "Cannot verify or index attachment");
  }
  return {{"attachmentId", id}, {"path", path}, {"name", p.file_name}, {"fileName", p.file_name},
          {"mimeType", p.mime_type}, {"size", p.bytes_written}, {"byteLength", p.bytes_written}, {"sha256", sha}};
}

json AttachmentStore::upload_abort(const json& params) {
  std::lock_guard lock(mu_);
  auto node = pending_.extract(string_field(params, "uploadId"));
  if (!node.empty()) {
    auto& p = node.mapped();
    ::close(p.fd);
    ::unlink(p.temp_path.c_str());
    ::rmdir(fs::join_path(root_dir_, p.id).c_str());
  }
  return {{"ok", true}};
}

std::optional<AttachmentStore::StoredAttachment> AttachmentStore::lookup(const json& p) const {
  auto path = string_field(p, "path");
  auto id = string_field(p, "attachmentId", string_field(p, "id"));
  if (!path.empty()) {
    auto prefix = root_dir_ + "/";
    if (!path.starts_with(prefix)) return std::nullopt;
    id = path.substr(prefix.size(), 36);
  }
  if (!upload_id(id) || !fs::is_trusted_private_dir(index_dir_)) return std::nullopt;
  auto record = fs::read_file(fs::join_path(index_dir_, id + ".json"), 8192);
  if (!record) return std::nullopt;
  auto meta = json::parse(*record, nullptr, false);
  if (!meta.is_object()) return std::nullopt;
  auto name = string_field(meta, "name");
  auto owner = string_field(meta, "sessionId");
  if (!valid_leaf(name) || (p.contains("sessionId") && p["sessionId"] != owner)) return std::nullopt;
  auto actual = fs::join_path(fs::join_path(root_dir_, id), name);
  if (!path.empty() && actual != path) return std::nullopt;
  return StoredAttachment{id, owner, name, string_field(meta, "mimeType"), actual,
                          meta.value("size", kMaxFileBytes + 1), string_field(meta, "sha256")};
}

json AttachmentStore::read(const json& p) {
  auto s = lookup(p);
  if (!s) return error("not_found", "Chat attachment not found");
  auto bytes = committed_bytes(root_dir_, s->id, s->file_name, s->size);
  if (!bytes || crypto::sha256_hex(*bytes) != s->sha256) return error("not_found", "Chat attachment missing or changed");
  json result{{"attachmentId", s->id}, {"fileName", s->file_name}, {"name", s->file_name},
              {"mimeType", s->mime_type}, {"size", s->size}, {"byteLength", s->size},
              {"isImage", s->mime_type.starts_with("image/")}, {"isBinary", true}, {"sha256", s->sha256}};
  result[p.contains("path") ? "content" : "data"] = encode(*bytes);
  return result;
}

json AttachmentStore::read_text_chunk(const json& p) {
  auto s = lookup(p);
  if (!s) return error("not_found", "Chat attachment not found");
  size_t offset = p.value("offset", size_t{0});
  size_t length = p.value("length", size_t{65536});
  if (offset > s->size || length == 0 || length > kMaxChunkRawBytes) return error("invalid_range", "Invalid attachment range");
  if (p.contains("expectedSnapshot") && p["expectedSnapshot"] != s->sha256) {
    return error("changed", "Attachment changed");
  }
  auto bytes = committed_bytes(root_dir_, s->id, s->file_name, s->size);
  if (!bytes || crypto::sha256_hex(*bytes) != s->sha256) return error("changed", "Chat attachment missing or changed");
  std::string_view chunk = std::string_view(*bytes).substr(offset, length);
  json result{{"attachmentId", s->id}, {"offset", offset}, {"size", s->size}, {"snapshot", s->sha256},
              {"contentBase64", encode(chunk)}, {"bytesRead", chunk.size()}, {"eof", offset + chunk.size() == s->size}};
  if (is_valid_utf8(chunk)) result["text"] = chunk;
  return result;
}

}  // namespace sunshine::agents
