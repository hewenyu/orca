#include <cstdio>
#include <unistd.h>

#ifdef __APPLE__
#include <CoreFoundation/CoreFoundation.h>
#include <IOKit/pwr_mgt/IOPMLib.h>
#endif

// Sleep-inhibitor helper matching NSH keep-awake protocol: prints "ready\n" and blocks until stdin EOF.
int main() {
#ifdef __APPLE__
  IOPMAssertionID assertion_id = 0;
  CFStringRef reason = CFSTR("Sunshine active agent session");
  IOReturn success = IOPMAssertionCreateWithName(
      kIOPMAssertionTypePreventUserIdleSystemSleep,
      kIOPMAssertionLevelOn,
      reason,
      &assertion_id);
#endif
  std::printf("ready\n");
  std::fflush(stdout);

  char buf[256];
  while (::read(STDIN_FILENO, buf, sizeof(buf)) > 0) {
  }

#ifdef __APPLE__
  if (success == kIOReturnSuccess) {
    IOPMAssertionRelease(assertion_id);
  }
#endif
  return 0;
}
