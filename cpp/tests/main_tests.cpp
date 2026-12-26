#include <iostream>
#include <string>

void run_crypto_e2ee_tests();
void run_common_tests();
void run_terminal_protocol_tests();
void run_storage_orchestration_tests();
void run_agent_adapter_tests();
void run_http_ws_local_tests();

int g_test_failures = 0;

void report_failure(const char* file, int line, const std::string& expr) {
  std::cerr << "FAIL " << file << ":" << line << ": " << expr << "\n";
  ++g_test_failures;
}

int main() {
  run_crypto_e2ee_tests();
  run_common_tests();
  run_terminal_protocol_tests();
  run_storage_orchestration_tests();
  run_agent_adapter_tests();
  run_http_ws_local_tests();
  if (g_test_failures > 0) {
    std::cerr << g_test_failures << " test assertion(s) failed.\n";
    return 1;
  }
  std::cout << "ALL sunshine_cpp_tests PASSED\n";
  return 0;
}
