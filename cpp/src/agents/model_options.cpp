#include "agents/model_catalog.hpp"

#include "agents/harness_process.hpp"

#include <algorithm>
#include <set>

namespace sunshine::agents {
namespace {
bool valid_id(const std::string& id) {
  return !id.empty() && id.size() <= 512 && id.front() != '-' &&
      std::none_of(id.begin(), id.end(), [](unsigned char c) { return c < 32 || c == 127; });
}

json option(const std::string& id, const std::string& label, bool selected) {
  return {{"id", id}, {"label", label.empty() ? id : label},
          {"isDefault", selected}, {"efforts", json::array()}};
}

void add_efforts(json& row, const json& levels) {
  if (!levels.is_array()) return;
  std::set<std::string> seen;
  for (const auto& level : levels) {
    auto name = level.is_string() ? level.get<std::string>() : string_field(level, "reasoningEffort");
    if (valid_id(name) && seen.insert(name).second) {
      row["efforts"].push_back({{"value", name}, {"label", name}});
    }
  }
}

std::string base_model(const std::string& model) {
  if (model.ends_with("[1m]") || model.ends_with("[1M]")) return model.substr(0, model.size() - 4);
  return model;
}
}  // namespace

json codex_model_options(const json& entries) {
  json models = json::array();
  if (!entries.is_array()) return models;
  std::set<std::string> seen;
  for (const auto& entry : entries) {
    if (!entry.is_object() || entry.value("hidden", json(false)) == true) continue;
    auto id = string_field(entry, "model", string_field(entry, "id"));
    if (!valid_id(id) || !seen.insert(id).second) continue;
    auto row = option(id, string_field(entry, "displayName"), entry.value("isDefault", json(false)) == true);
    add_efforts(row, entry.value("supportedReasoningEfforts", json::array()));
    auto level = string_field(entry, "defaultReasoningEffort");
    if (valid_id(level)) row["defaultEffort"] = level;
    if (auto description = string_field(entry, "description"); !description.empty()) row["description"] = description;
    models.push_back(std::move(row));
  }
  return models;
}

json claude_model_options(const json& entries) {
  json models = json::array();
  if (!entries.is_array()) return models;
  std::set<std::string> seen;
  auto add = [&](const json& entry, const std::string& id, std::string label, bool selected) {
    if (id == "default" || !valid_id(id) || !seen.insert(id).second) return;
    auto row = option(id, label, selected);
    auto resolved = string_field(entry, "resolvedModel");
    if (valid_id(resolved)) row["resolvedModel"] = resolved;
    if (entry.value("supportsEffort", json(true)) == true) {
      add_efforts(row, entry.value("supportedEffortLevels", json::array()));
    }
    if (entry.contains("supportsAutoMode") && entry["supportsAutoMode"].is_boolean()) {
      row["supportsAutoMode"] = entry["supportsAutoMode"];
    }
    models.push_back(std::move(row));
  };
  const json* fallback = nullptr;
  for (const auto& entry : entries) {
    auto id = string_field(entry, "value");
    if (!valid_id(id)) continue;
    if (id == "default") {
      fallback = &entry;
      continue;
    }
    auto resolved = string_field(entry, "resolvedModel");
    if (valid_id(resolved) && base_model(id) != base_model(resolved)) id = resolved;
    add(entry, id, string_field(entry, "displayName"), false);
  }
  if (fallback) {
    auto target = string_field(*fallback, "resolvedModel");
    if (valid_id(target) && target != "default") {
      auto match = std::find_if(models.begin(), models.end(), [&](const json& row) {
        return seen.contains(target) ? row["id"] == target : base_model(string_field(row, "id")) == base_model(target);
      });
      if (match != models.end()) (*match)["isDefault"] = true;
      else add(*fallback, target, target, true);
    }
  }
  for (const auto& entry : entries) {
    auto id = string_field(entry, "value");
    if (valid_id(id) && id != "default") add(entry, id, id, false);
  }
  return models;
}

json agy_model_options(const json& models) {
  json rows = json::array();
  if (!models.is_object() || !models.contains("availableModels") || !models["availableModels"].is_array()) return rows;
  std::set<std::string> seen;
  for (const auto& entry : models["availableModels"]) {
    auto id = string_field(entry, "modelId");
    if (!valid_id(id) || !seen.insert(id).second) continue;
    rows.push_back(option(id, string_field(entry, "name"), id == string_field(models, "currentModelId")));
  }
  return rows;
}
}  // namespace sunshine::agents
