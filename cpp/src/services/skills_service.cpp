#include "services/skills_service.hpp"

#include "common/fs_atomic.hpp"
#include "crypto/crypto.hpp"
#include "services/bundled_skills_data.hpp"

#include <dirent.h>
#include <sys/stat.h>
#include <unistd.h>

#include <algorithm>
#include <cstring>
#include <set>
#include <sstream>
#include <vector>

namespace sunshine::services {
namespace {

int64_t mtime_ms_of(const struct stat& st) {
#ifdef __APPLE__
  return static_cast<int64_t>(st.st_mtimespec.tv_sec) * 1000LL +
         static_cast<int64_t>(st.st_mtimespec.tv_nsec) / 1000000LL;
#else
  return static_cast<int64_t>(st.st_mtim.tv_sec) * 1000LL +
         static_cast<int64_t>(st.st_mtim.tv_nsec) / 1000000LL;
#endif
}

std::string canonical_skills_root() {
  return fs::join_path(fs::home_dir(), ".agents/skills");
}

std::string claude_skills_root() {
  return fs::join_path(fs::home_dir(), ".claude/skills");
}

std::string agy_skills_root() {
  return fs::join_path(fs::home_dir(), ".gemini/config/skills");
}

bool is_bundled_name(std::string_view name) {
  for (size_t i = 0; i < skills_data::kBundledStubCount; ++i) {
    if (skills_data::kBundledStubs[i].name == name) return true;
  }
  return false;
}

const skills_data::SkillStub* find_stub(std::string_view name) {
  for (size_t i = 0; i < skills_data::kBundledStubCount; ++i) {
    if (skills_data::kBundledStubs[i].name == name) return &skills_data::kBundledStubs[i];
  }
  return nullptr;
}

void parse_frontmatter(const std::string& content, std::string& name_out, std::string& desc_out) {
  if (!content.starts_with("---\n") && !content.starts_with("---\r\n")) return;
  auto end = content.find("\n---", 3);
  if (end == std::string::npos) return;
  std::istringstream iss(content.substr(4, end - 4));
  std::string line;
  bool in_desc = false;
  std::string desc;
  while (std::getline(iss, line)) {
    if (!line.empty() && line.back() == '\r') line.pop_back();
    if (in_desc) {
      if (!line.empty() && (line[0] == ' ' || line[0] == '\t')) {
        if (!desc.empty()) desc.push_back(' ');
        desc += trim(line);
        continue;
      }
      in_desc = false;
    }
    if (line.starts_with("name:")) {
      name_out = trim(line.substr(5));
    } else if (line.starts_with("description:")) {
      std::string v = trim(line.substr(12));
      if (v == ">-" || v == ">" || v == "|-" || v == "|") {
        in_desc = true;
      } else {
        desc = v;
      }
    }
  }
  desc_out = trim(desc);
}

bool remove_dir_tree(const std::string& path, std::string& err) {
  struct stat lst {};
  if (::lstat(path.c_str(), &lst) != 0) {
    err = std::strerror(errno);
    return false;
  }
  if (S_ISLNK(lst.st_mode) || !S_ISDIR(lst.st_mode)) {
    if (::unlink(path.c_str()) != 0) {
      err = std::strerror(errno);
      return false;
    }
    return true;
  }
  DIR* dir = ::opendir(path.c_str());
  if (!dir) {
    err = std::strerror(errno);
    return false;
  }
  while (struct dirent* ent = ::readdir(dir)) {
    std::string n(ent->d_name);
    if (n == "." || n == "..") continue;
    if (!remove_dir_tree(fs::join_path(path, n), err)) {
      ::closedir(dir);
      return false;
    }
  }
  ::closedir(dir);
  if (::rmdir(path.c_str()) != 0) {
    err = std::strerror(errno);
    return false;
  }
  return true;
}

void scan_skills_root(const std::string& root_dir,
                      const std::string& source,
                      std::set<std::string>& seen_keys,
                      json& out) {
  DIR* dir = ::opendir(root_dir.c_str());
  if (!dir) return;
  std::vector<std::string> names;
  while (struct dirent* ent = ::readdir(dir)) {
    std::string n(ent->d_name);
    if (n == "." || n == ".." || (!n.empty() && n[0] == '.')) continue;
    names.push_back(std::move(n));
  }
  ::closedir(dir);
  std::sort(names.begin(), names.end());

  for (const auto& entry : names) {
    std::string skill_dir = fs::join_path(root_dir, entry);
    struct stat lst {};
    if (::lstat(skill_dir.c_str(), &lst) != 0) continue;
    bool is_symlink = S_ISLNK(lst.st_mode);
    std::string skill_md = fs::join_path(skill_dir, "SKILL.md");
    struct stat mst {};
    if (::stat(skill_md.c_str(), &mst) != 0 || !S_ISREG(mst.st_mode)) continue;
    std::string key = source + ":" + entry;
    if (!seen_keys.insert(key).second) continue;

    std::string content = fs::read_file(skill_md, 1024 * 1024).value_or("");
    std::string sha = crypto::sha256_hex(content);
    std::string parsed_name = entry;
    std::string parsed_desc;
    parse_frontmatter(content, parsed_name, parsed_desc);

    bool bundled = false;
    bool bundled_current = false;
    if (const auto* stub = find_stub(entry)) {
      bundled = true;
      bundled_current = (sha == stub->sha256);
    }

    bool deletable = (source == "user" && !is_symlink && !bundled);
    out.push_back(json{
        {"id", key},
        {"name", parsed_name.empty() ? entry : parsed_name},
        {"dirName", entry},
        {"description", parsed_desc},
        {"path", skill_dir},
        {"skillFilePath", skill_md},
        {"source", bundled ? "bundled" : (is_symlink ? "symlink" : source)},
        {"isBundled", bundled},
        {"isBundledCurrent", bundled_current},
        {"isSymlink", is_symlink},
        {"isDeletable", deletable},
        {"sha256", sha},
        {"mtimeMs", mtime_ms_of(mst)},
    });
  }
}

bool symlink_points_to(const std::string& link_path, const std::string& target_path) {
  struct stat lst {};
  if (::lstat(link_path.c_str(), &lst) != 0 || !S_ISLNK(lst.st_mode)) return false;
  char buf[4096];
  ssize_t n = ::readlink(link_path.c_str(), buf, sizeof(buf) - 1);
  if (n <= 0) return false;
  buf[n] = '\0';
  return std::string(buf) == target_path;
}

}  // namespace

json SkillsService::codex_folders(const std::string& cwd, const std::string& codex_home) {
  std::set<std::string> seen;
  json skills = json::array();
  const auto home = codex_home.empty() ? fs::join_path(fs::home_dir(), ".codex") : codex_home;
  scan_skills_root(fs::join_path(home, "skills"), "codex", seen, skills);
  scan_skills_root(canonical_skills_root(), "user", seen, skills);
  scan_skills_root(fs::join_path(cwd, ".agents/skills"), "project", seen, skills);
  return skills;
}

json SkillsService::discover(const json& params) {
  std::set<std::string> seen;
  json skills = json::array();
  scan_skills_root(canonical_skills_root(), "user", seen, skills);
  scan_skills_root(claude_skills_root(), "claude", seen, skills);
  scan_skills_root(agy_skills_root(), "antigravity", seen, skills);

  std::string wt = params.value("worktreePath", params.value("cwd", ""));
  if (!wt.empty()) {
    scan_skills_root(fs::join_path(wt, ".agents/skills"), "project", seen, skills);
    scan_skills_root(fs::join_path(wt, ".claude/skills"), "project-claude", seen, skills);
  }
  return json{{"skills", skills}, {"bundledRoot", canonical_skills_root()}};
}

json SkillsService::compute_plan() {
  json actions = json::array();
  std::string canon = canonical_skills_root();
  std::vector<std::string> link_roots = {claude_skills_root(), agy_skills_root()};

  for (size_t i = 0; i < skills_data::kBundledStubCount; ++i) {
    const auto& stub = skills_data::kBundledStubs[i];
    std::string dir = fs::join_path(canon, std::string(stub.name));
    std::string skill_md = fs::join_path(dir, "SKILL.md");
    std::string status = "install";
    if (auto cur = fs::read_file(skill_md, 1024 * 1024)) {
      std::string sha = crypto::sha256_hex(*cur);
      status = (sha == stub.sha256) ? "up-to-date" : "update";
    }
    actions.push_back(json{
        {"kind", "file"},
        {"name", std::string(stub.name)},
        {"targetPath", skill_md},
        {"action", status},
        {"expectedDigest", std::string(stub.sha256)},
    });
    for (const auto& lroot : link_roots) {
      std::string lpath = fs::join_path(lroot, std::string(stub.name));
      std::string lstatus = symlink_points_to(lpath, dir) ? "up-to-date" : "link";
      actions.push_back(json{
          {"kind", "symlink"},
          {"name", std::string(stub.name)},
          {"targetPath", lpath},
          {"linkTarget", dir},
          {"action", lstatus},
      });
    }
  }
  json plan{{"actions", actions}, {"canonicalRoot", canon}};
  plan["planDigest"] = canonical_sha256(plan);
  return plan;
}

json SkillsService::plan_bundled_orca(const json&) {
  return compute_plan();
}

json SkillsService::execute_bundled_orca(const json& params) {
  std::string expected = params.value("expectedPlanDigest", "");
  json plan = compute_plan();
  std::string actual = plan.value("planDigest", "");
  if (expected.empty() || expected != actual) {
    return json{{"ok", false},
                {"error", {{"code", "stale_plan_digest"},
                           {"message", "Bundled skill install plan changed; re-plan before executing"}}},
                {"planDigest", actual}};
  }
  json installed = json::array();
  for (size_t i = 0; i < skills_data::kBundledStubCount; ++i) {
    const auto& stub = skills_data::kBundledStubs[i];
    std::string dir = fs::join_path(canonical_skills_root(), std::string(stub.name));
    std::string skill_md = fs::join_path(dir, "SKILL.md");
    if (!fs::ensure_dir(dir, 0755) || !fs::write_file_atomic(skill_md, stub.text, 0644)) {
      return json{{"ok", false},
                  {"error", {{"code", "io_error"}, {"message", "Failed writing " + skill_md}}}};
    }
    for (const std::string& lroot : {claude_skills_root(), agy_skills_root()}) {
      if (!fs::ensure_dir(lroot, 0755)) continue;
      std::string lpath = fs::join_path(lroot, std::string(stub.name));
      if (!symlink_points_to(lpath, dir)) {
        struct stat lst {};
        if (::lstat(lpath.c_str(), &lst) == 0 && S_ISLNK(lst.st_mode)) ::unlink(lpath.c_str());
        if (::lstat(lpath.c_str(), &lst) != 0) {
          (void)::symlink(dir.c_str(), lpath.c_str());
        }
      }
    }
    installed.push_back(std::string(stub.name));
  }
  return json{{"ok", true}, {"installed", installed}, {"planDigest", actual}};
}

json SkillsService::auto_update_bundled_orca(const json&) {
  json updated = json::array();
  for (size_t i = 0; i < skills_data::kBundledStubCount; ++i) {
    const auto& stub = skills_data::kBundledStubs[i];
    std::string dir = fs::join_path(canonical_skills_root(), std::string(stub.name));
    std::string skill_md = fs::join_path(dir, "SKILL.md");
    auto cur = fs::read_file(skill_md, 1024 * 1024);
    if (!cur) continue;
    if (crypto::sha256_hex(*cur) == stub.sha256) continue;
    if (fs::write_file_atomic(skill_md, stub.text, 0644)) {
      updated.push_back(std::string(stub.name));
    }
  }
  return json{{"ok", true}, {"updated", updated}};
}

json SkillsService::preview_delete(const json& params) {
  std::string path = params.value("path", "");
  if (path.empty()) {
    return json{{"error", {{"code", "invalid_params"}, {"message", "Missing skill path"}}}};
  }
  std::string canon = fs::realpath_safe(canonical_skills_root());
  std::string dir_name = fs::base_name(path);
  if (is_bundled_name(dir_name)) {
    return json{{"allowed", false},
                {"error", {{"code", "bundled_skill_protected"}, {"message", "Cannot delete bundled skill"}}}};
  }
  struct stat lst {};
  if (::lstat(path.c_str(), &lst) != 0) {
    return json{{"allowed", false},
                {"error", {{"code", "not_found"}, {"message", "Skill directory not found"}}}};
  }
  if (S_ISLNK(lst.st_mode)) {
    return json{{"allowed", false},
                {"error", {{"code", "unowned_skill"}, {"message", "Cannot delete symlinked or plugin skill"}}}};
  }
  std::string parent = fs::realpath_safe(fs::parent_dir(path));
  if (canon.empty() || parent != canon) {
    return json{{"allowed", false},
                {"error", {{"code", "unowned_skill"}, {"message", "Skill is outside ~/.agents/skills"}}}};
  }
  std::string skill_md = fs::join_path(path, "SKILL.md");
  struct stat mst {};
  if (::stat(skill_md.c_str(), &mst) != 0) {
    return json{{"allowed", false},
                {"error", {{"code", "not_found"}, {"message", "SKILL.md not found"}}}};
  }
  return json{
      {"allowed", true},
      {"path", path},
      {"name", dir_name},
      {"expectedMtimeMs", mtime_ms_of(mst)},
      {"targets", json::array({path})},
  };
}

json SkillsService::remove(const json& params) {
  std::string path = params.value("path", "");
  if (!params.contains("expectedMtimeMs") || !params["expectedMtimeMs"].is_number()) {
    return json{{"ok", false},
                {"error", {{"code", "missing_mtime"}, {"message", "expectedMtimeMs is required"}}}};
  }
  int64_t expected_mtime = params["expectedMtimeMs"].get<int64_t>();
  json preview = preview_delete(params);
  if (!preview.value("allowed", false)) {
    return json{{"ok", false}, {"error", preview.value("error", json::object())}};
  }
  int64_t actual_mtime = preview.value("expectedMtimeMs", int64_t{-1});
  if (actual_mtime != expected_mtime) {
    return json{{"ok", false},
                {"error", {{"code", "stale_skill_preview"},
                           {"message", "Skill changed since preview; refresh before deleting"}}}};
  }
  std::string err;
  if (!remove_dir_tree(path, err)) {
    return json{{"ok", false}, {"error", {{"code", "io_error"}, {"message", err}}}};
  }
  return json{{"ok", true}, {"deletedPath", path}};
}

json SkillsService::cli_list() {
  json arr = json::array();
  for (size_t i = 0; i < skills_data::kBundledGuideCount; ++i) {
    const auto& g = skills_data::kBundledGuides[i];
    json refs = json::array();
    for (size_t j = 0; j < g.ref_count; ++j) refs.push_back(std::string(g.refs[j].name));
    arr.push_back(json{
        {"name", std::string(g.name)},
        {"description", std::string(g.description)},
        {"references", refs},
    });
  }
  return json{{"skills", arr}};
}

json SkillsService::cli_get(const std::string& name,
                            const std::string& reference,
                            bool list_references,
                            bool full) {
  for (size_t i = 0; i < skills_data::kBundledGuideCount; ++i) {
    const auto& g = skills_data::kBundledGuides[i];
    if (g.name != name) continue;
    if (list_references) {
      json refs = json::array();
      for (size_t j = 0; j < g.ref_count; ++j) refs.push_back(std::string(g.refs[j].name));
      return json{{"name", name}, {"references", refs}};
    }
    if (!reference.empty()) {
      for (size_t j = 0; j < g.ref_count; ++j) {
        if (g.refs[j].name == reference || ("references/" + std::string(g.refs[j].name)) == reference) {
          return json{{"name", name}, {"reference", std::string(g.refs[j].name)}, {"markdown", std::string(g.refs[j].markdown)}};
        }
      }
      return json{{"error", {{"code", "not_found"}, {"message", "Unknown reference: " + reference}}}};
    }
    std::string md(g.markdown);
    if (full && g.ref_count > 0) {
      for (size_t j = 0; j < g.ref_count; ++j) {
        md += "\n\n---\n\n# Reference: " + std::string(g.refs[j].name) + "\n\n";
        md += std::string(g.refs[j].markdown);
      }
    }
    return json{{"name", name}, {"description", std::string(g.description)}, {"markdown", md}};
  }
  return json{{"error", {{"code", "not_found"}, {"message", "Unknown bundled skill: " + name}}}};
}

}  // namespace sunshine::services
