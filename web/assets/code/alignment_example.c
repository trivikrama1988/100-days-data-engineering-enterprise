#define _GNU_SOURCE
#include <fcntl.h>
#include <stdlib.h>
#include <unistd.h>
#include <stdio.h>
#include <errno.h>
#include <string.h>

int main() {
    int fd = open("/tmp/test_direct", O_WRONLY | O_CREAT | O_DIRECT, 0644);
    if (fd < 0) { perror("open"); return 1; }

    // Unaligned buffer – will cause EINVAL
    void *buf = malloc(4000);
    ssize_t ret = write(fd, buf, 4000);
    if (ret < 0) printf("Unaligned write error: %s\n", strerror(errno));

    // Aligned buffer
    void *aligned_buf;
    posix_memalign(&aligned_buf, 512, 4096);
    lseek(fd, 0, SEEK_SET);
    ret = write(fd, aligned_buf, 4096);
    if (ret < 0) printf("Aligned write error: %s\n", strerror(errno));
    else printf("Aligned write succeeded (wrote %ld bytes)\n", ret);

    free(buf);
    free(aligned_buf);
    close(fd);
    return 0;
}