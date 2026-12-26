#include <errno.h>
#include <fcntl.h>
#include <stddef.h>
#include <stdint.h>
#include <unistd.h>
#if defined(__APPLE__)
#include <stdlib.h>
#elif defined(__linux__)
#include <sys/random.h>
#endif

void randombytes(unsigned char *ptr, unsigned long long length) {
  unsigned long long offset = 0;
  while (offset < length) {
    size_t chunk = (length - offset) > 256 ? 256 : (size_t)(length - offset);
#if defined(__APPLE__)
    arc4random_buf(ptr + offset, chunk);
    offset += chunk;
#elif defined(__linux__)
    ssize_t n = getrandom(ptr + offset, chunk, 0);
    if (n > 0) {
      offset += (unsigned long long)n;
      continue;
    }
    if (n < 0 && errno == EINTR) {
      continue;
    }
    int fd = open("/dev/urandom", O_RDONLY);
    if (fd >= 0) {
      ssize_t r = read(fd, ptr + offset, chunk);
      close(fd);
      if (r > 0) {
        offset += (unsigned long long)r;
        continue;
      }
    }
    _exit(111);
#else
    int fd = open("/dev/urandom", O_RDONLY);
    if (fd >= 0) {
      ssize_t r = read(fd, ptr + offset, chunk);
      close(fd);
      if (r > 0) {
        offset += (unsigned long long)r;
        continue;
      }
    }
    _exit(111);
#endif
  }
}

/* Satisfies unused streaming helper in vendored rongarret/tweetnacl fork. */
int crypto_hash_stream_read_block(unsigned char* buf) {
  (void)buf;
  return 0;
}
