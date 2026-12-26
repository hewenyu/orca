#pragma once

#include <atomic>
#include <condition_variable>
#include <functional>
#include <mutex>
#include <queue>
#include <thread>
#include <vector>

namespace sunshine::net {

class ThreadPool {
 public:
  explicit ThreadPool(size_t workers = 4);
  ~ThreadPool();

  ThreadPool(const ThreadPool&) = delete;
  ThreadPool& operator=(const ThreadPool&) = delete;

  void submit(std::function<void()> task);
  void shutdown();

 private:
  void worker_loop();

  std::vector<std::thread> workers_;
  std::queue<std::function<void()>> queue_;
  std::mutex mu_;
  std::condition_variable cv_;
  bool stopping_ = false;
};

struct AbortToken {
  std::atomic<bool> cancelled{false};
  void cancel() { cancelled.store(true, std::memory_order_release); }
  bool is_cancelled() const { return cancelled.load(std::memory_order_acquire); }
};

using AbortTokenPtr = std::shared_ptr<AbortToken>;

}  // namespace sunshine::net
