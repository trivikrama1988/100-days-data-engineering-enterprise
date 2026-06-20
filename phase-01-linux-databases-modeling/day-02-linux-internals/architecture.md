---
title: day-02-streams
phase: phase-01-linux-databases-modeling
day: 2
difficulty: advanced
estimated_hours: 8
version: 2026.1
tags:
  - shell
  - commands
prerequisites:
  - day-01-linux
last_updated: 2026-05-24T22:10:00Z
---

# Architecture: Kernel Pipe Mechanics

This document is a deep dive into the kernel implementation of Unix pipes, process forking, and redirection mechanics. It does not repeat the practical examples from the README but instead focuses on the internal data structures and system calls.

## 1. Pipe Kernel Data Structure

In the Linux kernel, a pipe is represented by `struct pipe_inode_info` (defined in `linux/pipe_fs_i.h`). Key fields:

```c
struct pipe_inode_info {
    struct page **bufs;        // circular buffer of pages
    unsigned int head;         // head of the circular buffer
    unsigned int tail;         // tail of the circular buffer
    unsigned int ring_size;    // number of pages in the buffer
    unsigned int max_usage;    // maximum number of used pages
    wait_queue_head_t rd_wait; // reader wait queue
    wait_queue_head_t wr_wait; // writer wait queue
    unsigned int readers;      // number of open readers
    unsigned int writers;      // number of open writers
    unsigned int files;        // reference count
};
```

- `bufs` points to an array of `struct page` (each 4KB on x86). The total buffer size is `ring_size * PAGE_SIZE`.
- `head` and `tail` implement a circular buffer. `head` points to where the next write will occur, `tail` to the next read.
- **Blocking**: `rd_wait` and `wr_wait` are wait queues where processes sleep when the pipe is empty or full.

## 2. Pipe Creation System Call

The `pipe2()` syscall creates a pipe and returns two file descriptors:

```c
int pipe2(int pipefd[2], int flags);
```

Kernel steps:
1. Allocate a new `struct file` for the read end and write end.
2. Allocate a new `struct pipe_inode_info`.
3. Allocate a set of pages for the circular buffer (`ring_size` default 16 pages → 64KB).
4. Wire up `pipefd[0]` to the read end and `pipefd[1]` to the write end.
5. Return the file descriptors to user space.

`flags` can be `O_NONBLOCK` or `O_CLOEXEC`.

## 3. Write Path – `pipe_write()`

When a process calls `write(fd, buf, count)` on the write end:

1. Lock the pipe mutex.
2. If there is no reader (`readers == 0`), send `SIGPIPE` and return `-EPIPE`.
3. While there are bytes left to write:
   - Wait until space is available (`head - tail < ring_size`). If non‑blocking and no space, return `-EAGAIN`.
   - Copy data from user space into the pipe pages (one page at a time).
   - Update `head` and wake up readers on the `rd_wait` queue.
4. Unlock mutex, return number of bytes written.

## 4. Read Path – `pipe_read()`

On `read(fd, buf, count)`:

1. Lock the pipe mutex.
2. While no data available (`head == tail`):
   - If `writers == 0`, return 0 (EOF).
   - If non‑blocking, return `-EAGAIN`.
   - Sleep on `rd_wait`.
3. Copy data from pipe pages to user buffer.
4. Update `tail` and wake up writers on `wr_wait`.
5. Unlock mutex, return number of bytes read.

## 5. `dup2()` and Redirection

The shell uses `dup2(oldfd, newfd)` to reassign file descriptors. For the pipeline `cmd1 | cmd2`:

1. `pipe(p)` creates `p[0]` (read) and `p[1]` (write).
2. For the left child (`cmd1`):
   - `dup2(p[1], STDOUT_FILENO)` – redirect stdout to pipe write end.
   - `close(p[0])`, `close(p[1])`.
3. For the right child (`cmd2`):
   - `dup2(p[0], STDIN_FILENO)` – redirect stdin from pipe read end.
   - `close(p[0])`, `close(p[1])`.
4. Parent closes both ends.

## 6. Named Pipes (FIFOs)

- Created by `mkfifo` – creates a special file in the filesystem.
- Opening a FIFO blocks until both ends are opened (unless `O_NONBLOCK`).
- Implementation reuses the same pipe mechanisms but with a persistent inode on disk.

## 7. Pipe Buffer Tuning with `fcntl()`

`fcntl(fd, F_SETPIPE_SZ, size)` changes the buffer size. Constraints:
- `size` must be at least 1 page, up to `fs.pipe-max-size` (default 1MB).
- The kernel may round up to the next page size.
- The operation can fail if insufficient memory.

Example C code to set 1MB buffer:

```c
#include <fcntl.h>
#include <unistd.h>
int fd[2];
pipe(fd);
fcntl(fd[1], F_SETPIPE_SZ, 1048576);
```

## 8. `splice()` – Zero‑Copy Pipe Transfer

`splice()` moves data between file descriptors without copying to user space. Used in high‑performance servers.

```c
ssize_t splice(int fd_in, off_t *off_in, int fd_out, off_t *off_out, size_t len, unsigned int flags);
```

It can move data directly between a pipe and a socket or file, avoiding the user‑space buffer. This is how `sendfile()` works internally.

## 9. `tee()` – Duplicating Pipe Data

`tee()` duplicates the data from one pipe to another without consuming it. Used in `pv` to monitor throughput.

```c
ssize_t tee(int fd_in, int fd_out, size_t len, unsigned int flags);
```

## 10. Performance Considerations

- **Small buffer** → more context switches, higher CPU.
- **Large buffer** → reduces switching but consumes memory.
- **Non‑blocking I/O** (`O_NONBLOCK`) allows polling and integration with `epoll`.
- **`splice()`** can significantly improve throughput for network servers (e.g., Nginx, Kafka).

## 11. Production Diagnostics

- Check pipe buffer size: `fcntl(fd, F_GETPIPE_SZ)`.
- View kernel pipe limits: `cat /proc/sys/fs/pipe-max-size`.
- See how many pipes a process has open: `ls -l /proc/<PID>/fd | grep pipe`.