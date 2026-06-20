/*
 * pipe_buffer_demo.c – Kernel Pipe Mechanics Demonstration
 * Day 02 – Advanced Shell & Stream Processing
 *
 * Demonstrates how struct pipe_inode_info buffer size affects read()/write()
 * syscall count and throughput. Tests 64 KB (default), 256 KB, and 1 MB
 * buffer sizes by:
 *   - Creating a pipe
 *   - Forking a producer child and consumer parent
 *   - Transferring 100 MB of data
 *   - Reporting: buffer size, write calls, read calls, throughput
 *
 * Prerequisites:
 *   Linux kernel 2.6.35+ (for F_SETPIPE_SZ support)
 *
 * Compile:
 *   gcc -O2 -Wall -Wextra -std=c99 -o pipe_buffer_demo pipe_buffer_demo.c
 *
 * Run:
 *   ./pipe_buffer_demo
 *   ./pipe_buffer_demo 10      # transfer 10 MB instead of 100 MB
 *
 * Expected output (varies by hardware):
 *   Buffer Size     | Write Calls | Read Calls | Throughput  | Elapsed
 *   64 KB (default) |        1600 |       1600 | 2847 MB/s   | 35 ms
 *   256 KB          |         400 |        400 | 3112 MB/s   | 32 ms
 *   1 MB            |         100 |        100 | 3204 MB/s   | 31 ms
 *
 * Architecture notes:
 *   The pipe ring buffer in struct pipe_inode_info has `buffers` slots (default 16).
 *   Each slot holds one kernel page (4096 bytes) → 16 × 4096 = 65536 bytes = 64 KB.
 *   F_SETPIPE_SZ increases the number of slots (up to pipe-max-size / 4096).
 *   More slots → larger contiguous writes before blocking → fewer write() syscalls.
 */

#define _GNU_SOURCE
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <fcntl.h>
#include <errno.h>
#include <time.h>
#include <sys/wait.h>
#include <sys/stat.h>

/* -------------------------------------------------------------------------
 * Constants
 * ---------------------------------------------------------------------- */
#define MB                (1024UL * 1024UL)
#define DEFAULT_XFER_MB   100UL

/* Buffer sizes to benchmark (bytes) */
static const size_t BUFFER_SIZES[] = {
    65536,    /* 64 KB  — kernel default (16 × 4096 pages) */
    262144,   /* 256 KB — 4× default                        */
    1048576,  /* 1 MB   — kernel maximum (pipe-max-size)    */
};
static const char *BUFFER_LABELS[] = {
    "64 KB (default)",
    "256 KB         ",
    "1 MB           ",
};
#define N_SIZES  (sizeof(BUFFER_SIZES) / sizeof(BUFFER_SIZES[0]))

/* Shared result structure placed in static memory (no IPC needed — we use
 * pipe write/read counter pair passed back from child via pipe end) */
typedef struct {
    long   write_calls;
    long   read_calls;
    long   bytes_written;
    long   elapsed_ms;
} Result;

/* -------------------------------------------------------------------------
 * Portable monotonic clock (millisecond resolution)
 * ---------------------------------------------------------------------- */
static long now_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return ts.tv_sec * 1000L + ts.tv_nsec / 1000000L;
}

/* -------------------------------------------------------------------------
 * run_benchmark: fork producer/consumer pair over a pipe with given bufsize
 * Returns 0 on success, -1 on error.
 * ---------------------------------------------------------------------- */
static int run_benchmark(size_t buf_size, size_t total_bytes, Result *out) {
    int data_pipe[2];   /* Producer writes here; consumer reads */
    int result_pipe[2]; /* Consumer sends result counts back to parent */

    if (pipe2(data_pipe, 0) < 0)   { perror("pipe2 data");   return -1; }
    if (pipe2(result_pipe, 0) < 0) { perror("pipe2 result"); return -1; }

    /* Attempt to set pipe buffer to requested size (Linux 2.6.35+) */
    if (buf_size > 65536) {
        int rc = fcntl(data_pipe[0], F_SETPIPE_SZ, (int)buf_size);
        if (rc < 0) {
            /* Non-fatal: fall back to default. Print warning. */
            fprintf(stderr, "  Warning: F_SETPIPE_SZ(%zu) failed: %s\n",
                    buf_size, strerror(errno));
        }
    }

    /* Allocate a write buffer filled with deterministic data */
    char *wbuf = malloc(buf_size);
    if (!wbuf) { perror("malloc wbuf"); return -1; }
    memset(wbuf, 0xA5, buf_size);  /* pattern 0xA5 = 0b10100101 */

    pid_t pid = fork();
    if (pid < 0) { perror("fork"); free(wbuf); return -1; }

    if (pid == 0) {
        /* ---- CHILD: PRODUCER ---- */
        close(data_pipe[0]);
        close(result_pipe[0]);
        free(wbuf);

        char *prod_buf = malloc(buf_size);
        if (!prod_buf) _exit(1);
        memset(prod_buf, 0xA5, buf_size);

        long write_calls = 0;
        size_t written = 0;

        while (written < total_bytes) {
            size_t chunk = buf_size;
            if (written + chunk > total_bytes)
                chunk = total_bytes - written;

            ssize_t w;
            size_t off = 0;
            while (off < chunk) {
                w = write(data_pipe[1], prod_buf + off, chunk - off);
                if (w < 0) {
                    if (errno == EINTR) continue;
                    _exit(2);
                }
                off += (size_t)w;
                write_calls++;
            }
            written += chunk;
        }

        close(data_pipe[1]);

        /* Send write_calls count back to parent */
        write(result_pipe[1], &write_calls, sizeof(write_calls));
        close(result_pipe[1]);
        free(prod_buf);
        _exit(0);
    }

    /* ---- PARENT: CONSUMER ---- */
    close(data_pipe[1]);
    close(result_pipe[1]);

    char *rbuf = malloc(buf_size);
    if (!rbuf) { perror("malloc rbuf"); free(wbuf); return -1; }

    long read_calls = 0;
    size_t total_read = 0;
    long t0 = now_ms();

    ssize_t r;
    while ((r = read(data_pipe[0], rbuf, buf_size)) > 0) {
        read_calls++;
        total_read += (size_t)r;
    }
    long elapsed = now_ms() - t0;

    close(data_pipe[0]);

    /* Collect producer's write_call count */
    long child_writes = 0;
    read(result_pipe[0], &child_writes, sizeof(child_writes));
    close(result_pipe[0]);

    /* Wait for producer */
    int status;
    waitpid(pid, &status, 0);

    out->write_calls   = child_writes;
    out->read_calls    = read_calls;
    out->bytes_written = (long)total_read;
    out->elapsed_ms    = elapsed;

    free(wbuf);
    free(rbuf);
    return 0;
}

/* -------------------------------------------------------------------------
 * main
 * ---------------------------------------------------------------------- */
int main(int argc, char *argv[]) {
    size_t xfer_mb = DEFAULT_XFER_MB;
    if (argc >= 2) {
        xfer_mb = (size_t)atol(argv[1]);
        if (xfer_mb == 0 || xfer_mb > 4096) {
            fprintf(stderr, "Transfer size must be 1–4096 MB.\n");
            return 1;
        }
    }

    size_t total_bytes = xfer_mb * MB;

    printf("Pipe Buffer Size Benchmark\n");
    printf("Transfer size: %zu MB\n\n", xfer_mb);

    printf("  %-18s | %11s | %10s | %11s | %7s\n",
           "Buffer Size", "Write Calls", "Read Calls", "Throughput", "Elapsed");
    printf("  %s\n",
           "-------------------|-------------|------------|-------------|--------");

    for (size_t i = 0; i < N_SIZES; i++) {
        Result r;
        if (run_benchmark(BUFFER_SIZES[i], total_bytes, &r) != 0) {
            fprintf(stderr, "  Benchmark failed for buffer size %zu\n", BUFFER_SIZES[i]);
            continue;
        }

        double mb_sec = (r.elapsed_ms > 0)
            ? ((double)r.bytes_written / MB) / ((double)r.elapsed_ms / 1000.0)
            : 0.0;

        printf("  %-18s | %11ld | %10ld | %8.0f MB/s | %4ld ms\n",
               BUFFER_LABELS[i],
               r.write_calls,
               r.read_calls,
               mb_sec,
               r.elapsed_ms);
    }

    printf("\nArchitecture notes:\n");
    printf("  - Each row shows one fork/pipe/consumer cycle.\n");
    printf("  - write_calls ≈ total_bytes / buffer_size (each write fills the buffer).\n");
    printf("  - Larger buffers reduce syscall overhead but require more kernel memory.\n");
    printf("  - F_SETPIPE_SZ requires Linux 2.6.35+. Check: cat /proc/sys/fs/pipe-max-size\n");

    return 0;
}
