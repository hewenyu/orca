#include "storage/layout_store.hpp"

#include "common/fs_atomic.hpp"
#include "common/uuid.hpp"

#include <algorithm>
#include <vector>

namespace sunshine::storage {
namespace {

std::string strip_id_prefix(const std::string& sel) {
  return (sel.rfind("id:", 0) == 0) ? sel.substr(3) : sel;
}

bool is_published_layout(const json& ws) {
  if (!ws.is_object()) return false;
  if (!ws.contains("worktreeId") || !ws["worktreeId"].is_string()) return false;
  if (!ws.contains("groups") || !ws["groups"].is_array()) return false;
  if (!ws.contains("tabs") || !ws["tabs"].is_array()) return false;
  if (!ws.contains("editorFiles") || !ws["editorFiles"].is_array()) return false;
  if (!ws.contains("browserTabs") || !ws["browserTabs"].is_array()) return false;
  for (const auto& g : ws["groups"]) {
    if (!g.is_object() || !g.contains("id") || !g["id"].is_string() ||
        !g.contains("tabIds") || !g["tabIds"].is_array()) {
      return false;
    }
  }
  return true;
}

bool tree_contains(const json& node, const char* id_key, const std::string& target) {
  if (!node.is_object()) return false;
  std::string t = node.value("type", "");
  if (t == "leaf") return node.value(id_key, "") == target;
  if (t == "split") {
    return tree_contains(node.value("first", json()), id_key, target) ||
           tree_contains(node.value("second", json()), id_key, target);
  }
  return false;
}

bool tree_split(json& node,
                const char* id_key,
                const std::string& target,
                const std::string& new_id,
                const std::string& direction,
                bool new_first,
                double ratio = 0.5) {
  if (!node.is_object()) return false;
  std::string t = node.value("type", "");
  if (t == "leaf") {
    if (node.value(id_key, "") != target) return false;
    json old_leaf = node;
    json new_leaf = json{{"type", "leaf"}, {id_key, new_id}};
    node = json{
        {"type", "split"},
        {"direction", direction},
        {"ratio", ratio},
        {"first", new_first ? new_leaf : old_leaf},
        {"second", new_first ? old_leaf : new_leaf},
    };
    return true;
  }
  if (t == "split") {
    if (node.contains("first") && tree_split(node["first"], id_key, target, new_id, direction, new_first, ratio)) {
      return true;
    }
    if (node.contains("second") && tree_split(node["second"], id_key, target, new_id, direction, new_first, ratio)) {
      return true;
    }
  }
  return false;
}

// Returns true if `target` was removed. Sets `node` to null if the whole subtree vanished.
bool tree_remove(json& node, const char* id_key, const std::string& target) {
  if (!node.is_object()) return false;
  std::string t = node.value("type", "");
  if (t == "leaf") {
    if (node.value(id_key, "") == target) {
      node = json(nullptr);
      return true;
    }
    return false;
  }
  if (t == "split") {
    if (node.contains("first") && tree_remove(node["first"], id_key, target)) {
      if (node["first"].is_null()) node = node.value("second", json(nullptr));
      return true;
    }
    if (node.contains("second") && tree_remove(node["second"], id_key, target)) {
      if (node["second"].is_null()) node = node.value("first", json(nullptr));
      return true;
    }
  }
  return false;
}

void tree_equalize(json& node) {
  if (!node.is_object() || node.value("type", "") != "split") return;
  node["ratio"] = 0.5;
  if (node.contains("first")) tree_equalize(node["first"]);
  if (node.contains("second")) tree_equalize(node["second"]);
}

void tree_apply_ratios(json& root, const json& ratios) {
  if (!root.is_object() || !ratios.is_array()) return;
  for (const auto& item : ratios) {
    if (!item.is_object() || !item.contains("ratio") || !item["ratio"].is_number()) continue;
    std::string path = item.value("path", "");
    json* cur = &root;
    if (!path.empty()) {
      size_t start = 0;
      while (cur && cur->is_object()) {
        size_t dot = path.find('.', start);
        std::string seg = (dot == std::string::npos) ? path.substr(start) : path.substr(start, dot - start);
        if (seg == "first" && cur->contains("first")) cur = &(*cur)["first"];
        else if (seg == "second" && cur->contains("second")) cur = &(*cur)["second"];
        else {
          cur = nullptr;
          break;
        }
        if (dot == std::string::npos) break;
        start = dot + 1;
      }
    }
    if (cur && cur->is_object() && cur->value("type", "") == "split") {
      double r = item["ratio"].get<double>();
      if (r > 0.05 && r < 0.95) (*cur)["ratio"] = r;
    }
  }
}

std::pair<std::string, bool> group_side_spec(const std::string& side) {
  if (side == "left") return {"horizontal", true};
  if (side == "right") return {"horizontal", false};
  if (side == "up") return {"vertical", true};
  return {"vertical", false};
}

std::pair<std::string, std::string> parse_pane_key(const json& cmd) {
  std::string tab_id = cmd.value("tabId", "");
  std::string leaf_id = cmd.value("leafId", "");
  std::string pane_key = cmd.value("paneKey", "");
  if (!pane_key.empty()) {
    if (auto pos = pane_key.find(':'); pos != std::string::npos) {
      if (tab_id.empty()) tab_id = pane_key.substr(0, pos);
      if (leaf_id.empty()) leaf_id = pane_key.substr(pos + 1);
    }
  }
  return {tab_id, leaf_id};
}

json* find_group(json& ws, const std::string& gid) {
  if (!ws.contains("groups") || !ws["groups"].is_array()) return nullptr;
  for (auto& g : ws["groups"]) {
    if (g.value("id", "") == gid) return &g;
  }
  return nullptr;
}

json* find_tab(json& ws, const std::string& tid) {
  if (!ws.contains("tabs") || !ws["tabs"].is_array()) return nullptr;
  for (auto& t : ws["tabs"]) {
    if (t.value("id", "") == tid) return &t;
  }
  return nullptr;
}

json* find_pane(json& tab, const std::string& lid) {
  if (!tab.contains("terminal") || !tab["terminal"].is_object()) return nullptr;
  auto& term = tab["terminal"];
  if (!term.contains("panes") || !term["panes"].is_array()) return nullptr;
  for (auto& p : term["panes"]) {
    if (p.value("leafId", "") == lid) return &p;
  }
  return nullptr;
}

void attach_group_to_layout(json& ws, const std::string& new_gid, const json& split_obj) {
  if (!ws.contains("groupLayout") || !ws["groupLayout"].is_object() || ws["groupLayout"].is_null()) {
    ws["groupLayout"] = json{{"type", "leaf"}, {"groupId", new_gid}};
    return;
  }
  if (tree_contains(ws["groupLayout"], "groupId", new_gid)) return;
  std::string beside;
  std::string side = "right";
  if (split_obj.is_object()) {
    beside = split_obj.value("besideGroupId", "");
    side = split_obj.value("direction", "right");
  }
  if (beside.empty() && !ws["groups"].empty()) {
    for (const auto& g : ws["groups"]) {
      std::string cand = g.value("id", "");
      if (cand != new_gid) {
        beside = cand;
        break;
      }
    }
  }
  auto [dir, new_first] = group_side_spec(side);
  if (!beside.empty() && tree_split(ws["groupLayout"], "groupId", beside, new_gid, dir, new_first)) {
    return;
  }
  ws["groupLayout"] = json{
      {"type", "split"},
      {"direction", dir},
      {"ratio", 0.5},
      {"first", new_first ? json{{"type", "leaf"}, {"groupId", new_gid}} : ws["groupLayout"]},
      {"second", new_first ? ws["groupLayout"] : json{{"type", "leaf"}, {"groupId", new_gid}}},
  };
}

void prune_empty_groups(json& ws, const std::string& keep_gid = "") {
  json next_groups = json::array();
  std::vector<std::string> removed;
  for (auto& g : ws["groups"]) {
    std::string gid = g.value("id", "");
    bool empty = !g.contains("tabIds") || !g["tabIds"].is_array() || g["tabIds"].empty();
    if (empty && gid != keep_gid) {
      removed.push_back(gid);
    } else {
      next_groups.push_back(std::move(g));
    }
  }
  ws["groups"] = std::move(next_groups);
  if (ws.contains("groupLayout") && ws["groupLayout"].is_object()) {
    for (const auto& gid : removed) {
      tree_remove(ws["groupLayout"], "groupId", gid);
    }
    if (ws["groupLayout"].is_null()) ws.erase("groupLayout");
  }
}

void upsert_editor_file(json& ws, const json& file_obj) {
  if (!file_obj.is_object()) return;
  std::string fp = file_obj.value("filePath", "");
  if (fp.empty()) return;
  for (auto& f : ws["editorFiles"]) {
    if (f.value("filePath", "") == fp) {
      f = file_obj;
      return;
    }
  }
  ws["editorFiles"].push_back(file_obj);
}

void collect_tab_ptys(const json& tab, std::vector<std::string>& out) {
  if (!tab.contains("terminal") || !tab["terminal"].is_object()) return;
  const auto& term = tab["terminal"];
  if (!term.contains("panes") || !term["panes"].is_array()) return;
  for (const auto& p : term["panes"]) {
    std::string pid = p.value("ptyId", "");
    if (!pid.empty()) out.push_back(pid);
  }
}

}  // namespace

LayoutStore::LayoutStore(ProfileStore& profile) : profile_(profile), epoch_(generate_uuid_v4()) {}

void LayoutStore::set_pty_hooks(SpawnPaneFn spawn_fn, ListLivePtysFn list_fn, StopPtyFn stop_fn) {
  std::lock_guard<std::mutex> lock(mu_);
  spawn_fn_ = std::move(spawn_fn);
  list_fn_ = std::move(list_fn);
  stop_fn_ = std::move(stop_fn);
}

void LayoutStore::load() {
  std::lock_guard<std::mutex> lock(mu_);
  epoch_ = generate_uuid_v4();
  seq_ = 1;
  json raw = profile_.load_parts_document("workspaceSession", 2);
  layouts_ = json::object();
  if (raw.is_object()) {
    for (auto it = raw.begin(); it != raw.end(); ++it) {
      if (is_published_layout(it.value())) {
        layouts_[it.key()] = it.value();
      }
    }
  }
  reported_views_ = json::object();
  pane_resumes_ = profile_.load_document("terminalResumeRecords", json::object());
  if (!pane_resumes_.is_object()) pane_resumes_ = json::object();
}

void LayoutStore::reconcile_live_ptys() {
  ListLivePtysFn list_fn;
  {
    std::lock_guard<std::mutex> lock(mu_);
    list_fn = list_fn_;
  }
  std::set<std::string> live = list_fn ? list_fn() : std::set<std::string>{};
  std::lock_guard<std::mutex> lock(mu_);
  bool dirty = false;
  for (auto it = layouts_.begin(); it != layouts_.end(); ++it) {
    auto& ws = it.value();
    if (!ws.contains("tabs") || !ws["tabs"].is_array()) continue;
    for (auto& tab : ws["tabs"]) {
      if (!tab.contains("terminal") || !tab["terminal"].is_object()) continue;
      auto& term = tab["terminal"];
      if (!term.contains("panes") || !term["panes"].is_array()) continue;
      for (auto& pane : term["panes"]) {
        std::string pid = pane.value("ptyId", "");
        if (!pid.empty() && live.count(pid)) {
          pane["ptyId"] = pid;
          pane["terminalHandle"] = pid;
          pane.erase("status");
          pane.erase("statusReason");
        } else {
          if (pane.contains("ptyId") || pane.contains("terminalHandle") ||
              pane.value("status", "") != "sleeping") {
            pane.erase("ptyId");
            pane.erase("terminalHandle");
            pane["status"] = "sleeping";
            dirty = true;
          }
        }
      }
    }
  }
  if (dirty) {
    ++seq_;
    profile_.save_parts_document("workspaceSession", 2, layouts_);
  }
}

void LayoutStore::ensure_workspace(const std::string& ws_id) {
  if (!layouts_.contains(ws_id) || !is_published_layout(layouts_[ws_id])) {
    layouts_[ws_id] = json{
        {"worktreeId", ws_id},
        {"groups", json::array()},
        {"tabs", json::array()},
        {"editorFiles", json::array()},
        {"browserTabs", json::array()},
    };
  }
}

json LayoutStore::snapshot() const {
  std::lock_guard<std::mutex> lock(mu_);
  json workspaces = json::array();
  for (auto it = layouts_.begin(); it != layouts_.end(); ++it) {
    workspaces.push_back(json{{"key", it.key()}, {"layout", it.value()}});
  }
  return json{
      {"type", "snapshot"},
      {"epoch", epoch_},
      {"seq", seq_},
      {"workspaces", workspaces},
  };
}

json LayoutStore::apply(const json& params, std::string& err_msg, const std::string& bound_pty) {
  json cmd = params.contains("command") && params["command"].is_object() ? params["command"] : params;
  std::string type = cmd.value("type", "");
  std::string ws_id = strip_id_prefix(cmd.value("workspace", params.value("workspaceId", "")));

  if (type == "renameTabs") {
    std::vector<json> events;
    json untitled = json::array();
    int64_t frame_seq = 0;
    {
      std::lock_guard<std::mutex> lock(mu_);
      if (cmd.contains("renames") && cmd["renames"].is_array()) {
        for (const auto& entry : cmd["renames"]) {
          std::string ews = strip_id_prefix(entry.value("workspace", ws_id));
          std::string tid = entry.value("tabId", "");
          if (ews.empty() || !layouts_.contains(ews)) continue;
          auto& ws = layouts_[ews];
          if (json* tab = find_tab(ws, tid)) {
            bool replace = entry.value("replaceExisting", false);
            if (replace || !tab->contains("generatedTitle") || (*tab)["generatedTitle"].is_null()) {
              (*tab)["generatedTitle"] = entry.contains("title") ? entry["title"] : json(nullptr);
              ++seq_;
              events.push_back(json{{"type", "workspace"}, {"key", ews}, {"seq", seq_}, {"layout", ws}});
            }
          }
        }
      }
      frame_seq = seq_;
      if (!events.empty()) profile_.save_parts_document("workspaceSession", 2, layouts_);
    }
    for (const auto& ev : events) notify(ev);
    return json{{"ok", true}, {"frameSeq", frame_seq}, {"result", {{"untitled", untitled}}}};
  }

  if (ws_id.empty()) {
    err_msg = "Missing workspace";
    return json{{"ok", false}, {"code", "invalid_params"}, {"message", err_msg}};
  }

  // Pane start/restart spawns/stops PTY outside mu_ to avoid blocking concurrent layout reads.
  if (type == "startPane" || type == "restartPane") {
    std::lock_guard lifecycle(pane_lifecycle_mu_);
    auto [tab_id, leaf_id] = parse_pane_key(cmd);
    bool restart = (type == "restartPane");
    std::string old_pty;
    std::string launch_agent;
    SpawnPaneFn spawn_fn;
    ListLivePtysFn list_fn;
    StopPtyFn stop_fn;
    {
      std::lock_guard<std::mutex> lock(mu_);
      if (!layouts_.contains(ws_id)) {
        return json{{"ok", false}, {"code", "workspace_not_found"}, {"message", "Workspace not found"}};
      }
      json* tab = find_tab(layouts_[ws_id], tab_id);
      if (!tab) {
        return json{{"ok", false}, {"code", "tab_not_found"}, {"message", "Tab not found"}};
      }
      json* pane = find_pane(*tab, leaf_id);
      if (!pane) {
        return json{{"ok", false}, {"code", "pane_not_found"}, {"message", "Pane not found"}};
      }
      old_pty = pane->value("ptyId", "");
      if (tab->contains("terminal") && (*tab)["terminal"].is_object()) {
        launch_agent = (*tab)["terminal"].value("launchAgent", "");
      }
      spawn_fn = spawn_fn_;
      list_fn = list_fn_;
      stop_fn = stop_fn_;
    }

    if (!restart && !old_pty.empty()) {
      std::set<std::string> live = list_fn ? list_fn() : std::set<std::string>{};
      if (live.count(old_pty)) {
        json ev;
        int64_t frame_seq = 0;
        {
          std::lock_guard<std::mutex> lock(mu_);
          if (layouts_.contains(ws_id)) {
            if (json* tab = find_tab(layouts_[ws_id], tab_id)) {
              if (json* pane = find_pane(*tab, leaf_id)) {
                pane->operator[]("ptyId") = old_pty;
                pane->operator[]("terminalHandle") = old_pty;
                pane->erase("status");
                pane->erase("statusReason");
                ++seq_;
                frame_seq = seq_;
                profile_.save_parts_document("workspaceSession", 2, layouts_);
                ev = json{{"type", "workspace"}, {"key", ws_id}, {"seq", seq_}, {"layout", layouts_[ws_id]}};
              }
            }
          }
        }
        if (!ev.is_null()) notify(ev);
        return json{
            {"ok", true},
            {"frameSeq", frame_seq},
            {"result", {{"tabId", tab_id}, {"leafId", leaf_id}, {"paneKey", tab_id + ":" + leaf_id}, {"ptyId", old_pty}, {"refused", json::array()}}},
        };
      }
    }

    std::string new_pty = spawn_fn ? spawn_fn(ws_id, tab_id, leaf_id, launch_agent) : "";
    if (restart && !old_pty.empty() && stop_fn) stop_fn(old_pty);

    if (new_pty.empty()) {
      json ev;
      int64_t frame_seq = 0;
      {
        std::lock_guard<std::mutex> lock(mu_);
        if (layouts_.contains(ws_id)) {
          if (json* tab = find_tab(layouts_[ws_id], tab_id)) {
            if (json* pane = find_pane(*tab, leaf_id)) {
              (*pane)["status"] = "failed";
              (*pane)["statusReason"] = "Unable to start terminal";
              ++seq_;
              frame_seq = seq_;
              ev = json{{"type", "workspace"}, {"key", ws_id}, {"seq", seq_}, {"layout", layouts_[ws_id]}};
            }
          }
        }
      }
      if (!ev.is_null()) notify(ev);
      return json{{"ok", false}, {"code", "invalid_params"}, {"frameSeq", frame_seq}, {"message", "Unable to start terminal"}};
    }

    bool bound = false;
    json ev;
    int64_t frame_seq = 0;
    {
      std::lock_guard<std::mutex> lock(mu_);
      if (layouts_.contains(ws_id)) {
        if (json* tab = find_tab(layouts_[ws_id], tab_id)) {
          if (json* pane = find_pane(*tab, leaf_id)) {
            int64_t gen = pane->value("ptyGeneration", int64_t(0)) + 1;
            (*pane)["ptyId"] = new_pty;
            (*pane)["terminalHandle"] = new_pty;
            (*pane)["ptyGeneration"] = gen;
            if (pane_resumes_.erase(tab_id + ":" + leaf_id)) {
              profile_.save_document("terminalResumeRecords", pane_resumes_);
            }
            pane->erase("status");
            pane->erase("statusReason");
            ++seq_;
            frame_seq = seq_;
            profile_.save_parts_document("workspaceSession", 2, layouts_);
            ev = json{{"type", "workspace"}, {"key", ws_id}, {"seq", seq_}, {"layout", layouts_[ws_id]}};
            bound = true;
          }
        }
      }
    }
    if (!bound) {
      if (stop_fn) stop_fn(new_pty);
      return json{{"ok", false}, {"code", "pane_not_found"}, {"message", "Pane closed during startup"}};
    }
    notify(ev);
    return json{
        {"ok", true},
        {"frameSeq", frame_seq},
        {"result", {{"tabId", tab_id}, {"leafId", leaf_id}, {"paneKey", tab_id + ":" + leaf_id}, {"ptyId", new_pty}, {"refused", json::array()}}},
    };
  }

  json ev;
  json result = json::object();
  int64_t frame_seq = 0;
  std::vector<std::string> ptys_to_stop;
  StopPtyFn stop_fn;
  bool should_notify = false;
  bool should_save = true;
  {
    std::lock_guard<std::mutex> lock(mu_);
    stop_fn = stop_fn_;
    ensure_workspace(ws_id);
    auto& ws = layouts_[ws_id];

    if (type == "createTerminalTab") {
      if (cmd.contains("initial") && !cmd["initial"].is_null() && !ws["tabs"].empty()) {
        return json{{"ok", true}, {"frameSeq", seq_}, {"result", {{"refused", json::array()}}}};
      }
      std::string tid = cmd.value("tabId", generate_uuid_v4());
      if (!bound_pty.empty() && find_tab(ws, tid)) {
        return json{{"ok", false}, {"code", "tab_exists"}, {"message", "Terminal tab already exists"}};
      }
      std::string lid = cmd.value("leafId", generate_uuid_v4());
      std::string gid = cmd.value("groupId", "");
      bool has_split = cmd.contains("split") && cmd["split"].is_object();
      if (gid.empty()) {
        if (!has_split && !ws["groups"].empty()) gid = ws["groups"][0].value("id", "");
        if (gid.empty()) gid = generate_uuid_v4();
      }
      json* grp = has_split ? nullptr : find_group(ws, gid);
      if (!grp) {
        ws["groups"].push_back(json{{"id", gid}, {"tabIds", json::array({tid})}});
        attach_group_to_layout(ws, gid, has_split ? cmd["split"] : json(nullptr));
      } else {
        auto& tab_ids = (*grp)["tabIds"];
        if (cmd.contains("index") && cmd["index"].is_number_integer()) {
          int idx = std::max(0, std::min(static_cast<int>(tab_ids.size()), cmd["index"].get<int>()));
          tab_ids.insert(tab_ids.begin() + idx, tid);
        } else {
          tab_ids.push_back(tid);
        }
      }
      json term = json{
          {"root", json{{"type", "leaf"}, {"leafId", lid}}},
          {"panes", json::array({json{{"leafId", lid}, {"status", "starting"}}})},
      };
      if (!bound_pty.empty()) {
        term["panes"][0] = {{"leafId", lid}, {"ptyId", bound_pty}, {"terminalHandle", bound_pty}, {"ptyGeneration", 1}};
      }
      if (cmd.contains("creation") && cmd["creation"].is_object()) {
        const auto& cr = cmd["creation"];
        if (cr.contains("launchAgent") && cr["launchAgent"].is_string() &&
            !cr["launchAgent"].get<std::string>().empty()) {
          term["launchAgent"] = cr["launchAgent"];
        }
      }
      if (cmd.contains("title") && cmd["title"].is_string()) {
        term["defaultTitle"] = cmd["title"];
      }
      json tab = json{
          {"id", tid},
          {"kind", "terminal"},
          {"entityId", tid},
          {"executionHostId", "local"},
          {"createdAt", cmd.value("createdAt", now_epoch_ms())},
          {"customTitle", cmd.contains("title") && cmd["title"].is_string() ? cmd["title"] : json(nullptr)},
          {"color", cmd.contains("color") && cmd["color"].is_string() ? cmd["color"] : json(nullptr)},
          {"terminal", term},
      };
      if (cmd.contains("quickCommandLabel") && cmd["quickCommandLabel"].is_string()) {
        tab["quickCommandLabel"] = cmd["quickCommandLabel"];
      }
      ws["tabs"].push_back(std::move(tab));
      result = json{{"tabId", tid}, {"leafId", lid}, {"paneKey", tid + ":" + lid}, {"groupId", gid}, {"refused", json::array()}};
      should_notify = true;
    } else if (type == "splitPane") {
      std::string tid = cmd.value("tabId", "");
      std::string lid = cmd.value("leafId", "");
      std::string new_lid = cmd.value("newLeafId", generate_uuid_v4());
      std::string dir = cmd.value("direction", "vertical");
      double ratio = cmd.value("ratio", 0.5);
      json* tab = find_tab(ws, tid);
      if (!tab || !tab->contains("terminal") || !(*tab)["terminal"].is_object()) {
        return json{{"ok", false}, {"code", "tab_not_found"}, {"message", "Terminal tab not found"}};
      }
      auto& term = (*tab)["terminal"];
      if (!term.contains("root") || !tree_split(term["root"], "leafId", lid, new_lid, dir, false, ratio)) {
        return json{{"ok", false}, {"code", "pane_not_found"}, {"message", "Pane not found"}};
      }
      term["panes"].push_back(json{{"leafId", new_lid}, {"status", "starting"}});
      result = json{{"tabId", tid}, {"leafId", new_lid}, {"paneKey", tid + ":" + new_lid}, {"refused", json::array()}};
      should_notify = true;
    } else if (type == "closePane") {
      auto [tid, lid] = parse_pane_key(cmd);
      json* tab = find_tab(ws, tid);
      if (!tab || !tab->contains("terminal") || !(*tab)["terminal"].is_object()) {
        return json{{"ok", false}, {"code", "tab_not_found"}, {"message", "Tab not found"}};
      }
      auto& term = (*tab)["terminal"];
      if (json* p = find_pane(*tab, lid)) {
        std::string pid = p->value("ptyId", "");
        if (!pid.empty()) ptys_to_stop.push_back(pid);
      }
      bool last = term.value("panes", json::array()).size() <= 1;
      if (last) {
        if (cmd.value("userPaneClose", false)) {
          return json{{"ok", false}, {"code", "last_pane"}, {"message", "Cannot close the last pane"}};
        }
        json next_tabs = json::array();
        for (auto& t : ws["tabs"]) {
          if (t.value("id", "") != tid) next_tabs.push_back(std::move(t));
        }
        ws["tabs"] = std::move(next_tabs);
        for (auto& g : ws["groups"]) {
          json next_ids = json::array();
          for (const auto& id : g["tabIds"]) {
            if (id.is_string() && id.get<std::string>() != tid) next_ids.push_back(id);
          }
          g["tabIds"] = std::move(next_ids);
        }
        prune_empty_groups(ws);
        result = json{{"tabClosed", true}, {"closed", json::array({tid})}, {"refused", json::array()}};
      } else {
        json next_panes = json::array();
        for (auto& p : term["panes"]) {
          if (p.value("leafId", "") != lid) next_panes.push_back(std::move(p));
        }
        term["panes"] = std::move(next_panes);
        if (term.contains("root")) tree_remove(term["root"], "leafId", lid);
        result = json{{"tabId", tid}, {"leafId", lid}, {"refused", json::array()}};
      }
      should_notify = true;
    } else if (type == "closeTabs") {
      std::set<std::string> ids;
      if (cmd.contains("tabIds") && cmd["tabIds"].is_array()) {
        for (const auto& d : cmd["tabIds"]) {
          if (d.is_string()) ids.insert(d.get<std::string>());
        }
      }
      bool refuse_pinned = cmd.value("refusePinned", false) && !cmd.value("force", false);
      json refused = json::array();
      json closed = json::array();
      json next_tabs = json::array();
      for (auto& t : ws["tabs"]) {
        std::string tid = t.value("id", "");
        if (ids.count(tid)) {
          if (refuse_pinned && t.value("isPinned", false)) {
            refused.push_back(json{{"tabId", tid}, {"code", "tab_pinned"}});
            next_tabs.push_back(std::move(t));
            continue;
          }
          collect_tab_ptys(t, ptys_to_stop);
          closed.push_back(tid);
        } else {
          next_tabs.push_back(std::move(t));
        }
      }
      ws["tabs"] = std::move(next_tabs);
      std::set<std::string> closed_set;
      for (const auto& c : closed) closed_set.insert(c.get<std::string>());
      for (auto& g : ws["groups"]) {
        json next_ids = json::array();
        for (const auto& id : g["tabIds"]) {
          if (id.is_string() && !closed_set.count(id.get<std::string>())) next_ids.push_back(id);
        }
        g["tabIds"] = std::move(next_ids);
      }
      prune_empty_groups(ws);
      result = json{{"closed", closed}, {"refused", refused}};
      should_notify = true;
    } else if (type == "createEmptyGroup") {
      std::string ngid = cmd.value("groupId", generate_uuid_v4());
      if (!find_group(ws, ngid)) {
        ws["groups"].push_back(json{{"id", ngid}, {"tabIds", json::array()}});
        attach_group_to_layout(ws, ngid, cmd.value("split", json(nullptr)));
      }
      result = json{{"groupId", ngid}, {"refused", json::array()}};
      should_notify = true;
      should_save = false;
    } else if (type == "closeEmptyGroup") {
      std::string gid = cmd.value("groupId", "");
      json next_groups = json::array();
      bool removed = false;
      for (auto& g : ws["groups"]) {
        if (g.value("id", "") == gid && g.value("tabIds", json::array()).empty()) {
          removed = true;
        } else {
          next_groups.push_back(std::move(g));
        }
      }
      ws["groups"] = std::move(next_groups);
      if (removed && ws.contains("groupLayout")) {
        tree_remove(ws["groupLayout"], "groupId", gid);
        if (ws["groupLayout"].is_null()) ws.erase("groupLayout");
      }
      result = json{{"groupId", gid}, {"refused", json::array()}};
      should_notify = removed;
      should_save = false;
    } else if (type == "splitGroup") {
      std::string tid = cmd.value("tabId", "");
      std::string beside = cmd.value("besideGroupId", "");
      std::string side = cmd.value("direction", "right");
      std::string ngid = cmd.value("groupId", generate_uuid_v4());
      for (auto& g : ws["groups"]) {
        json next_ids = json::array();
        for (const auto& id : g["tabIds"]) {
          if (id.is_string() && id.get<std::string>() != tid) next_ids.push_back(id);
        }
        g["tabIds"] = std::move(next_ids);
      }
      ws["groups"].push_back(json{{"id", ngid}, {"tabIds", json::array({tid})}});
      attach_group_to_layout(ws, ngid, json{{"besideGroupId", beside}, {"direction", side}});
      prune_empty_groups(ws, ngid);
      result = json{{"tabId", tid}, {"groupId", ngid}, {"refused", json::array()}};
      should_notify = true;
    } else if (type == "moveTab" || type == "moveTabs") {
      std::string to_gid = cmd.value("toGroupId", cmd.value("targetGroupId", ""));
      json moves = json::array();
      if (type == "moveTabs" && cmd.contains("moves") && cmd["moves"].is_array()) {
        moves = cmd["moves"];
      } else {
        moves.push_back(cmd);
      }
      for (const auto& m : moves) {
        std::string tid = m.value("tabId", "");
        if (tid.empty()) continue;
        if (json* t = find_tab(ws, tid); t && m.contains("isPinned") && m["isPinned"].is_boolean()) {
          (*t)["isPinned"] = m["isPinned"];
        }
        for (auto& g : ws["groups"]) {
          json next_ids = json::array();
          for (const auto& id : g["tabIds"]) {
            if (id.is_string() && id.get<std::string>() != tid) next_ids.push_back(id);
          }
          g["tabIds"] = std::move(next_ids);
        }
        json* tg = find_group(ws, to_gid);
        if (!tg && !to_gid.empty()) {
          ws["groups"].push_back(json{{"id", to_gid}, {"tabIds", json::array()}});
          attach_group_to_layout(ws, to_gid, json(nullptr));
          tg = find_group(ws, to_gid);
        }
        if (tg) {
          auto& ids = (*tg)["tabIds"];
          int idx = m.value("index", static_cast<int>(ids.size()));
          idx = std::max(0, std::min(static_cast<int>(ids.size()), idx));
          ids.insert(ids.begin() + idx, tid);
        }
      }
      prune_empty_groups(ws, to_gid);
      result = json{{"refused", json::array()}};
      should_notify = true;
    } else if (type == "renameTab") {
      std::string tid = cmd.value("tabId", "");
      if (json* t = find_tab(ws, tid)) {
        std::string kind = cmd.value("kind", "custom");
        if (kind == "custom") (*t)["customTitle"] = cmd.contains("title") ? cmd["title"] : json(nullptr);
        else if (kind == "generated") (*t)["generatedTitle"] = cmd.contains("title") ? cmd["title"] : json(nullptr);
        else if (kind == "aiVault") (*t)["aiVaultTitle"] = cmd.contains("title") ? cmd["title"] : json(nullptr);
        should_notify = true;
      }
      result = json{{"tabId", tid}, {"refused", json::array()}};
    } else if (type == "renamePane") {
      std::string tid = cmd.value("tabId", "");
      std::string lid = cmd.value("leafId", "");
      if (json* t = find_tab(ws, tid)) {
        if (json* p = find_pane(*t, lid)) {
          if (!cmd.contains("title") || cmd["title"].is_null()) p->erase("title");
          else (*p)["title"] = cmd["title"];
          should_notify = true;
        }
      }
      result = json{{"tabId", tid}, {"leafId", lid}, {"refused", json::array()}};
    } else if (type == "setTabProps") {
      std::string tid = cmd.value("tabId", "");
      if (json* t = find_tab(ws, tid)) {
        for (const char* k : {"color", "isPinned", "viewMode"}) {
          if (cmd.contains(k)) (*t)[k] = cmd[k];
        }
        if (cmd.value("clearLaunchAgent", false) && t->contains("terminal")) {
          (*t)["terminal"].erase("launchAgent");
        }
        should_notify = true;
      }
      result = json{{"tabId", tid}, {"refused", json::array()}};
    } else if (type == "equalizePanes") {
      std::string tid = cmd.value("tabId", "");
      if (json* t = find_tab(ws, tid); t && t->contains("terminal") && (*t)["terminal"].contains("root")) {
        tree_equalize((*t)["terminal"]["root"]);
        should_notify = true;
      }
      result = json{{"tabId", tid}, {"refused", json::array()}};
    } else if (type == "setPaneRatios") {
      std::string tid = cmd.value("tabId", "");
      if (json* t = find_tab(ws, tid); t && t->contains("terminal")) {
        if (cmd.contains("root") && cmd["root"].is_object()) {
          (*t)["terminal"]["root"] = cmd["root"];
          should_notify = true;
        } else if (cmd.contains("ratios") && (*t)["terminal"].contains("root")) {
          tree_apply_ratios((*t)["terminal"]["root"], cmd["ratios"]);
          should_notify = true;
        }
      }
      result = json{{"tabId", tid}, {"refused", json::array()}};
    } else if (type == "setGroupRatios") {
      if (cmd.contains("groupLayout") && cmd["groupLayout"].is_object()) {
        ws["groupLayout"] = cmd["groupLayout"];
        should_notify = true;
      } else if (cmd.contains("ratios") && ws.contains("groupLayout")) {
        tree_apply_ratios(ws["groupLayout"], cmd["ratios"]);
        should_notify = true;
      }
      result = json{{"refused", json::array()}};
    } else if (type == "openEditorTab") {
      std::string tid = cmd.value("tabId", generate_uuid_v4());
      std::string fid = cmd.value("fileId", tid);
      std::string gid = cmd.value("groupId", "");
      if (gid.empty()) {
        gid = ws["groups"].empty() ? generate_uuid_v4() : ws["groups"][0].value("id", "");
      }
      json* grp = find_group(ws, gid);
      if (!grp) {
        ws["groups"].push_back(json{{"id", gid}, {"tabIds", json::array({tid})}});
        attach_group_to_layout(ws, gid, cmd.value("split", json(nullptr)));
      } else {
        (*grp)["tabIds"].push_back(tid);
      }
      if (cmd.contains("file") && cmd["file"].is_object()) upsert_editor_file(ws, cmd["file"]);
      json tab = json{
          {"id", tid},
          {"kind", cmd.value("contentType", "editor")},
          {"entityId", fid},
          {"executionHostId", "local"},
          {"createdAt", cmd.value("createdAt", now_epoch_ms())},
          {"customTitle", nullptr},
          {"color", nullptr},
      };
      if (cmd.value("preview", false)) tab["isPreview"] = true;
      if (cmd.contains("view") && cmd["view"].is_object()) tab["editorView"] = cmd["view"];
      ws["tabs"].push_back(std::move(tab));
      result = json{{"tabId", tid}, {"groupId", gid}, {"refused", json::array()}};
      should_notify = true;
    } else if (type == "promotePreviewTab") {
      std::string tid = cmd.value("tabId", "");
      if (json* t = find_tab(ws, tid)) {
        t->erase("isPreview");
        should_notify = true;
      }
      result = json{{"tabId", tid}, {"refused", json::array()}};
    } else if (type == "renameEditorFiles") {
      json renamed = json::object();
      if (cmd.contains("renames") && cmd["renames"].is_array()) {
        for (const auto& r : cmd["renames"]) {
          std::string old_id = r.value("fileId", "");
          std::string new_id = r.value("newFileId", "");
          if (old_id.empty() || new_id.empty()) continue;
          for (auto& t : ws["tabs"]) {
            if (t.value("entityId", "") == old_id) {
              t["entityId"] = new_id;
              renamed[t.value("id", "")] = t.value("id", "");
            }
          }
          if (r.contains("record") && r["record"].is_object() && r["record"].contains("file")) {
            std::string from = r["record"].value("fromFilePath", old_id);
            for (auto& f : ws["editorFiles"]) {
              if (f.value("filePath", "") == from) f = r["record"]["file"];
            }
          }
        }
      }
      result = json{{"renamedTabIds", renamed}, {"refused", json::array()}};
      should_notify = true;
    } else if (type == "openAgentSessionTab") {
      std::string tid = cmd.value("tabId", generate_uuid_v4());
      std::string sid = cmd.value("sessionId", "");
      std::string gid = cmd.value("groupId", "");
      if (gid.empty()) {
        gid = ws["groups"].empty() ? generate_uuid_v4() : ws["groups"][0].value("id", "");
      }
      json* grp = find_group(ws, gid);
      if (!grp) {
        ws["groups"].push_back(json{{"id", gid}, {"tabIds", json::array({tid})}});
        attach_group_to_layout(ws, gid, cmd.value("split", json(nullptr)));
      } else {
        (*grp)["tabIds"].push_back(tid);
      }
      json tab = json{
          {"id", tid},
          {"kind", "agent-session"},
          {"entityId", sid},
          {"executionHostId", "local"},
          {"createdAt", cmd.value("createdAt", now_epoch_ms())},
          {"customTitle", nullptr},
          {"color", nullptr},
          {"agentSessionAgent", cmd.value("agent", "codex")},
      };
      ws["tabs"].push_back(std::move(tab));
      result = json{{"tabId", tid}, {"groupId", gid}, {"refused", json::array()}};
      should_notify = true;
    } else if (type == "sleep" || type == "wake" || type == "setDefaultTabsApplied" ||
               type == "applyDefaultTabs") {
      result = json{{"refused", json::array()}};
      should_save = false;
    } else {
      err_msg = "Unsupported layout command: " + type;
      return json{{"ok", false}, {"code", "invalid_params"}, {"message", err_msg}};
    }

    if (should_notify) {
      ++seq_;
      if (should_save) profile_.save_parts_document("workspaceSession", 2, layouts_);
      ev = json{{"type", "workspace"}, {"key", ws_id}, {"seq", seq_}, {"layout", ws}};
    }
    frame_seq = seq_;
  }
  if (should_notify) notify(ev);
  if (stop_fn) {
    for (const auto& pid : ptys_to_stop) stop_fn(pid);
  }
  return json{{"ok", true}, {"frameSeq", frame_seq}, {"result", result}};
}

void LayoutStore::report_view(const json& params, uint64_t conn_id) {
  std::lock_guard lock(mu_);
  reported_views_[std::to_string(conn_id)] = params;
}

void LayoutStore::drop_view(uint64_t conn_id) {
  std::lock_guard lock(mu_);
  reported_views_.erase(std::to_string(conn_id));
}

json LayoutStore::pane_resume(const std::string& workspace, const std::string& pane_key) const {
  std::lock_guard lock(mu_);
  auto it = pane_resumes_.find(pane_key);
  if (it == pane_resumes_.end() || it->value("worktreeId", "") != workspace) return nullptr;
  return *it;
}

bool LayoutStore::hibernate_pane(const json& row, uint64_t conn_id, const std::function<bool()>& stop) {
  std::lock_guard lifecycle(pane_lifecycle_mu_);
  auto ws = row.value("worktreeId", "");
  auto key = row.value("paneKey", "");
  auto [tab_id, leaf_id] = parse_pane_key(row);
  json event;
  {
    std::lock_guard lock(mu_);
    if (ws.empty() || !layouts_.contains(ws) || key != tab_id + ":" + leaf_id) return false;
    auto tab = find_tab(layouts_[ws], tab_id);
    auto pane = tab ? find_pane(*tab, leaf_id) : nullptr;
    if (!pane || pane->contains("status") || pane->value("ptyId", "") != row.value("terminalHandle", "")) {
      return false;
    }
    bool background = false;
    for (const auto& [id, report] : reported_views_.items()) {
      if (!report.contains("viewByWorkspace") || !report.at("viewByWorkspace").is_object()) continue;
      const auto& views = report.at("viewByWorkspace");
      for (const auto& view : views) {
        if (!view.contains("activeTabByGroup") || !view.at("activeTabByGroup").is_object()) continue;
        for (const auto& selected : view.at("activeTabByGroup")) {
          if (selected == tab_id) return false;
          if (id == std::to_string(conn_id) && selected.is_string()) background = true;
        }
      }
    }
    if (!background) return false;
    // Persist the proven anchor before asking the PTY host to stop that incarnation.
    pane_resumes_[key] = {{"worktreeId", ws}, {"session", row.at("providerSession")}};
    if (!profile_.save_document("terminalResumeRecords", pane_resumes_) || !stop()) {
      pane_resumes_.erase(key);
      profile_.save_document("terminalResumeRecords", pane_resumes_);
      return false;
    }
    pane->erase("terminalHandle");
    pane->erase("ptyId");
    (*pane)["status"] = "sleeping";
    profile_.save_parts_document("workspaceSession", 2, layouts_);
    event = {{"type", "workspace"}, {"key", ws}, {"seq", ++seq_}, {"layout", layouts_[ws]}};
  }
  notify(event);
  return true;
}

void LayoutStore::mark_stopped(const std::string& ws, const std::set<std::string>& ids) {
  json event;
  {
    std::lock_guard lock(mu_);
    if (!layouts_.contains(ws)) return;
    auto& layout = layouts_[ws];
    if (!layout.contains("tabs") || !layout["tabs"].is_array()) return;
    bool dirty = false;
    for (auto& tab : layout["tabs"]) {
      if (!tab.contains("terminal")) continue;
      auto& term = tab["terminal"];
      if (!term.contains("panes") || !term["panes"].is_array()) continue;
      for (auto& pane : term["panes"]) {
        if (!ids.contains(pane.value("ptyId", ""))) continue;
        pane.erase("ptyId");
        pane.erase("terminalHandle");
        pane.erase("statusReason");
        pane["status"] = "sleeping";
        dirty = true;
      }
    }
    if (!dirty) return;
    profile_.save_parts_document("workspaceSession", 2, layouts_);
    event = {{"type", "workspace"}, {"key", ws}, {"seq", ++seq_}, {"layout", layout}};
  }
  notify(event);
}

uint64_t LayoutStore::subscribe(std::function<void(const json&)> cb) {
  std::lock_guard<std::mutex> lock(mu_);
  uint64_t id = next_sub_++;
  subs_[id] = std::move(cb);
  return id;
}

void LayoutStore::unsubscribe(uint64_t id) {
  std::lock_guard<std::mutex> lock(mu_);
  subs_.erase(id);
}

void LayoutStore::notify(const json& ev) {
  std::vector<std::function<void(const json&)>> cbs;
  {
    std::lock_guard<std::mutex> lock(mu_);
    for (auto& [_, cb] : subs_) cbs.push_back(cb);
  }
  for (auto& cb : cbs) cb(ev);
}

}  // namespace sunshine::storage
