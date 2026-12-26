#include "pty/prompt_receipts.hpp"

namespace sunshine::pty {

void PromptReceipts::supersede() {
  if (pending_.empty()) return;
  receipts_.at(pending_).result["prompt"]["observation"] = "unsupported";
  pending_.clear();
}

void PromptReceipts::observe(const json& activity) {
  auto provider = activity.is_object() ? activity.value("agentType", "") : "";
  if (provider != "codex" && provider != "claude" && provider != "antigravity") provider.clear();
  if (provider != provider_) {
    if (!pending_.empty()) {
      receipts_.at(pending_).result["prompt"]["observation"] = "incarnation_replaced";
      pending_.clear();
    }
    ++generation_;
    provider_ = provider;
    state_.clear();
  }
  auto next = provider.empty() ? "" : activity.at("mainAgent").value("state", "");
  if (next == state_) return;
  state_ = next;
  bool blocked = next == "waiting" || next == "blocked";
  if (next == "working") ++working_;
  if (blocked) ++permissions_;
  if (pending_.empty()) return;
  auto& delivery = receipts_.at(pending_).result.at("prompt");
  delivery["observation"] = blocked ? "permission" : "supported";
  if (next == "working") {
    delivery["stages"].push_back("turn_started");
    pending_.clear();
  }
}

void PromptReceipts::begin(const std::string& id, const std::string& fingerprint,
                           const std::string& incarnation, int64_t pasted_at, int64_t entered_at) {
  supersede();
  if (order_.size() == 256) {
    receipts_.erase(order_.front());
    order_.pop_front();
  }
  order_.push_back(id);
  const bool supported = !provider_.empty();
  json delivery{{"requestId", id}, {"processIncarnation", incarnation}, {"generation", generation_},
                {"provider", supported ? provider_ : "unsupported"},
                {"observation", supported ? "supported" : "unsupported"},
                {"baselineWorkingSequence", working_}, {"baselinePermissionSequence", permissions_},
                {"stages", json::array({"input_accepted"})},
                {"submit", {{"pastedAt", pasted_at}, {"enteredAt", entered_at}}}};
  receipts_[id] = {fingerprint, {{"prompt", std::move(delivery)}}};
  if (supported) pending_ = id;
}

json PromptReceipts::settle(const std::string& id, bool written, size_t bytes) {
  auto& reply = receipts_.at(id).result;
  reply["written"] = written;
  reply["bytesWritten"] = bytes;
  if (!written) {
    if (pending_ == id) pending_.clear();
    reply.erase("prompt");
  }
  return reply;
}

std::optional<json> PromptReceipts::lookup(const std::string& id, const std::string& fingerprint) const {
  auto it = receipts_.find(id);
  if (it == receipts_.end()) return std::nullopt;
  if (it->second.fingerprint != fingerprint) return json{{"error", "terminal_prompt_conflict"}};
  return it->second.result;
}

}  // namespace sunshine::pty
