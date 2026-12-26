#include "common/fs_atomic.hpp"
#include "common/json_canon.hpp"
#include "common/utf_hash.hpp"
#include "services/link_preview_service.hpp"

#include <string>

extern void report_failure(const char* file, int line, const std::string& expr);
#define CHECK(cond) do { if (!(cond)) report_failure(__FILE__, __LINE__, #cond); } while (0)

void run_common_tests() {
  using namespace sunshine;

  // Canonical JSON sorts object keys recursively.
  json a = {{"b", 2}, {"a", {{"z", 1}, {"y", 3}}}};
  json b = {{"a", {{"y", 3}, {"z", 1}}}, {"b", 2}};
  CHECK(canonical_json(a) == canonical_json(b));
  CHECK(canonical_sha256(a) == canonical_sha256(b));

  // Dual-lane FNV UTF-16 signature stability & surrogate pair length.
  std::string sig1 = disk_signature_of_utf8("hello");
  std::string sig2 = disk_signature_of_utf8("hello");
  std::string sig3 = disk_signature_of_utf8("world");
  CHECK(sig1 == sig2);
  CHECK(sig1 != sig3);
  // 😀 is 4 bytes UTF-8 but 2 UTF-16 code units.
  DiskBaselineSignatureBuilder builder;
  builder.update("\xF0\x9F\x98\x80");
  CHECK(builder.utf16_length() == 2);

  // RawLineSplitter keeps split multi-byte UTF-8 intact across chunks.
  RawLineSplitter splitter;
  std::string msg = "hi \xE4\xB8\xAD\xE6\x96\x87\n";
  auto p1 = splitter.push(msg.substr(0, 5));  // splits mid-UTF-8 char
  CHECK(p1.empty());
  auto p2 = splitter.push(msg.substr(5));
  CHECK(p2.size() == 1 && p2[0] == "hi \xE4\xB8\xAD\xE6\x96\x87");

  // Claude 200-char bucket name hashing.
  std::string short_b = claude_project_bucket_name("/tmp/demo");
  CHECK(short_b == "-tmp-demo");
  CHECK(claude_project_bucket_name("/tmp//demo///") == short_b);
  CHECK(claude_project_bucket_name("/tmp/工作 文档🎯/") == "-tmp--------");
  CHECK(claude_project_bucket_name("/a/é..字") == "-a-----");
  auto unicode = "/tmp/" + std::string(193, 'a') + "中文";
  CHECK(claude_project_bucket_name(unicode) == "-tmp-" + std::string(193, 'a') + "--");
  CHECK(claude_project_bucket_name(unicode + "🎯") ==
        "-tmp-" + std::string(193, 'a') + "---" + java31_hash_base36(unicode + "🎯"));
  std::string long_p = "/home/user/" + std::string(250, 'a');
  std::string long_b = claude_project_bucket_name(long_p);
  CHECK(long_b.size() > 200 && long_b.find('-') != std::string::npos);

  // LinkPreview SSRF guard blocks credentials, localhost, .local, .internal, loopback IP.
  std::string ip, scheme, host, path, err;
  int port = 0;
  CHECK(!services::LinkPreviewService::is_url_allowed_and_public("http://user:pass@example.com/", ip, scheme, host, port, path, err));
  CHECK(!services::LinkPreviewService::is_url_allowed_and_public("http://127.0.0.1:8080/", ip, scheme, host, port, path, err));
  CHECK(!services::LinkPreviewService::is_url_allowed_and_public("http://localhost/", ip, scheme, host, port, path, err));
  CHECK(!services::LinkPreviewService::is_url_allowed_and_public("http://printer.local/", ip, scheme, host, port, path, err));
  CHECK(!services::LinkPreviewService::is_url_allowed_and_public("http://meta.internal/", ip, scheme, host, port, path, err));
}
