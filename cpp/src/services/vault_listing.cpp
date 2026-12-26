#include "services/ai_vault_service.hpp"

#include "common/fs_atomic.hpp"
#include "crypto/crypto.hpp"
#include "services/vault_transcript.hpp"
#include "services/vault_claude.hpp"

#include <algorithm>
#include <charconv>
#include <ctime>
#include <iomanip>
#include <sstream>

namespace sunshine::services {
namespace {

std::string iso_from_ms(int64_t ms) {
  std::time_t secs = static_cast<std::time_t>(ms / 1000);
  struct tm utc {};
  ::gmtime_r(&secs, &utc);
  std::ostringstream oss;
  oss << std::put_time(&utc, "%Y-%m-%dT%H:%M:%S") << "."
      << std::setw(3) << std::setfill('0') << std::abs(ms % 1000) << "Z";
  return oss.str();
}

std::string normalize_agent_name(const std::string& p) {
  if (p == "agy") return "antigravity";
  return p;
}

bool hidden_reference(const std::string& agent, const std::string& file, const json& params) {
  return agent == "antigravity" && file.ends_with(".jsonl") &&
         file.find("/antigravity-cli/brain/") == std::string::npos &&
         !params.value("includeAntigravityIdeSessions", false);
}

bool path_matches_scopes(const std::string& cwd, const std::string& file_path, const json& scopes) {
  if (!scopes.is_array() || scopes.empty()) return true;
  for (const auto& s : scopes) {
    if (!s.is_string()) continue;
    std::string sp = s.get<std::string>();
    if (sp.empty()) continue;
    while (sp.size() > 1 && sp.back() == '/') sp.pop_back();
    if (sp == "/" && (cwd.starts_with('/') || file_path.starts_with('/'))) return true;
    if (!cwd.empty()) {
      if (cwd == sp || cwd.starts_with(sp + "/")) return true;
      const auto normalized = vault::composed_path(cwd);
      const auto scope = vault::composed_path(sp);
      if (normalized == scope || normalized.starts_with(scope + "/")) return true;
    }
    if (!file_path.empty() && file_path.starts_with(sp + "/")) return true;
  }
  return false;
}

}  // namespace

json AiVaultService::list_sessions(const json& params) {
  if (params.value("force", false) || !scanned_.load() ||
      include_ide_.load() != params.value("includeAntigravityIdeSessions", false)) {
    reindex(params);
  } else {
    std::lock_guard scan(scan_mu_);
    scan_sunshine_journals();
    scan_node_journal();
  }
  int limit = params.value("unlimited", false) ? 5000 : std::clamp(params.value("limit", 100), 1, 5000);
  json scope_paths = params.value("scopePaths", json::array());
  json out = json::array();
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(),
                   "SELECT id,session_id,provider,title,cwd,branch,codex_home,file_path,"
                   "mtime_ms,message_count,preview_json FROM vault_sessions ORDER BY mtime_ms DESC,id;");
  if (!st) return json{{"sessions", out}};
  while (out.size() < static_cast<size_t>(limit) && st.step() == SQLITE_ROW) {
    std::string cwd = st.col_is_null(4) ? "" : st.col_text(4);
    std::string fp = st.col_text(7);
    if (hidden_reference(st.col_text(2), fp, params) || !path_matches_scopes(cwd, fp, scope_paths)) continue;
    std::string iso = iso_from_ms(st.col_int64(8));
    auto meta = json::parse(st.col_text(10), nullptr, false);
    auto prev = meta.is_object() ? meta.value("messages", json::array()) : meta;
    if (!prev.is_array()) prev = json::array();
    out.push_back(json{
        {"id", st.col_text(0)},
        {"sessionId", st.col_text(1)},
        {"agent", normalize_agent_name(st.col_text(2))},
        {"executionHostId", "local"},
        {"title", st.col_text(3)},
        {"cwd", st.col_is_null(4) ? json(nullptr) : json(cwd)},
        {"branch", st.col_is_null(5) ? json(nullptr) : json(st.col_text(5))},
        {"codexHome", st.col_is_null(6) ? json(nullptr) : json(st.col_text(6))},
        {"filePath", fp},
        {"modifiedAt", iso},
        {"updatedAt", iso},
        {"messageCount", st.col_int64(9)},
        {"previewMessages", prev},
    });
    for (const auto* key : {"structuredSession", "legacyJournal", "managedTranscript", "lastUserPrompt", "previewMessagesTruncated"}) {
      if (meta.contains(key)) out.back()[key] = meta[key];
    }
  }
  return json{{"sessions", out}};
}

json AiVaultService::list_subagent_sessions(const json&) {
  return json{{"sessions", json::array()}, {"issues", json::array()}};
}

json AiVaultService::search(const json& params) {
  if (!search_enabled_.load()) {
    return json{{"kind", "disabled"}, {"hits", json::array()}, {"page", {{"hasMore", false}}}};
  }
  if (!scanned_.load() || params.value("freshness", "") == "wait-until-current") {
    reindex(params);
  } else {
    std::lock_guard scan(scan_mu_);
    scan_node_journal();
  }
  std::string query = trim(params.value("query", ""));
  int limit = std::clamp(params.value("limit", 50), 1, 200);
  json filters = params.value("filters", json::object());
  json scope_paths = filters.value("scopePaths", json::array());
  json agents_filter = filters.value("agents", json::array());
  json hits = json::array();

  std::istringstream words(query);
  std::string token, fts_q;
  while (words >> token) {
    if (!fts_q.empty()) fts_q += " AND ";
    fts_q += '"';
    for (char c : token) {
      if (c == '"') fts_q += '"';
      fts_q += c;
    }
    fts_q += "\"*";
  }
  if (fts_q.empty() || fts_q.size() > 4096) {
    return json{{"kind", "results"}, {"hits", hits}, {"page", {{"hasMore", false}}}};
  }
  const auto key = crypto::sha256_hex(json::array({query, filters}).dump()).substr(0, 16) + ":";
  const auto cursor = vault::field(params, "cursor");
  size_t skip = 0;
  if (!cursor.empty()) {
    if (!cursor.starts_with(key)) return {{"kind", "stale-cursor"}};
    auto last = cursor.data() + cursor.size();
    auto parsed = std::from_chars(cursor.data() + key.size(), last, skip);
    if (parsed.ec != std::errc{} || parsed.ptr != last) return {{"kind", "stale-cursor"}};
  }
  size_t seen = 0;
  json page{{"hasMore", false}};
  std::lock_guard lock(db_.mutex());
  std::string sql =
      "SELECT s.id,s.session_id,s.provider,s.title,s.cwd,s.branch,s.file_path,s.mtime_ms,s.message_count,"
      "snippet(vault_fts,4,'[[',']]',' … ',32),s.preview_json "
      "FROM vault_fts JOIN vault_sessions s ON s.row_id=vault_fts.rowid AND s.id=vault_fts.id "
      "WHERE vault_fts MATCH ?1 ORDER BY ";
  if (vault::field(filters, "sort") == "relevance") sql += "rank,";
  sql += "s.mtime_ms DESC,s.id";
  storage::Stmt st(db_.raw(), sql.c_str());
  if (!st) return json{{"kind", "results"}, {"hits", hits}, {"page", page}};
  st.bind_text(1, fts_q);
  while (st.step() == SQLITE_ROW) {
    std::string agent = normalize_agent_name(st.col_text(2));
    if (agents_filter.is_array() && !agents_filter.empty()) {
      bool ok = false;
      for (const auto& a : agents_filter) {
        if (a.is_string() && a.get<std::string>() == agent) ok = true;
      }
      if (!ok) continue;
    }
    std::string cwd = st.col_is_null(4) ? "" : st.col_text(4);
    std::string fp = st.col_text(6);
    if (hidden_reference(agent, fp, params) || !path_matches_scopes(cwd, fp, scope_paths)) continue;
    if (seen++ < skip) continue;
    if (hits.size() == static_cast<size_t>(limit)) {
      page = {{"hasMore", true}, {"cursor", key + std::to_string(skip + hits.size())}};
      break;
    }
    bool present = fs::path_exists(fp);
    auto snip = vault::prefix(st.col_text(9), 600);
    hits.push_back(json{
        {"agent", agent},
        {"executionHostId", "local"},
        {"sessionId", st.col_text(1)},
        {"title", st.col_text(3)},
        {"cwd", st.col_is_null(4) ? json(nullptr) : json(cwd)},
        {"branch", st.col_is_null(5) ? json(nullptr) : json(st.col_text(5))},
        {"updatedAt", iso_from_ms(st.col_int64(7))},
        {"messageCount", st.col_int64(8)},
        {"source", {{"presence", present ? "present" : "missing"}, {"filePath", fp}}},
        {"evidence", {{"snippet", snip}}},
    });
    auto meta = json::parse(st.col_text(10), nullptr, false);
    if (meta.contains("structuredSession")) hits.back()["structuredSession"] = meta["structuredSession"];
  }
  return json{{"kind", "results"}, {"hits", hits}, {"page", page}};
}

}  // namespace sunshine::services
