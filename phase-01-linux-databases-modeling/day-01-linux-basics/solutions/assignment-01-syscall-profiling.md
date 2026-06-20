---
title: "Linux Kernel, Filesystems, and Storage Physics"
phase: "phase-01-linux-databases-modeling"
day: 1
difficulty: "staff"
estimated_hours: 8
tags:
  - linux
  - kernel
  - storage-engine
  - io-physics
  - performance-engineering
---

# Solution — Task 1: Syscall Profiling (Buffering Impact)

## Commands

**1-byte writes (unbuffered):**
```bash
strace -c bash -c 'for i in $(seq 1 1048576); do echo -n "x" >> /tmp/out1; done'
```

**64KB buffer writes:**
```bash
strace -c dd if=/dev/zero of=/tmp/out2 bs=64K count=16384
```

## Expected Output

**1-byte approach:**
```
% time     seconds  usecs/call     calls    errors syscall
------ ----------- ----------- --------- --------- --------
 99.8%  312.445821         291   1073741           write
  0.2%    0.612003           1    524288           read
```
- Total `write` syscalls: ~1,073,741,824
- Total wall time: 10–30 minutes depending on storage speed

**64KB buffer approach:**
```
% time     seconds  usecs/call     calls    errors syscall
------ ----------- ----------- --------- --------- --------
 78.2%    0.008821         538        16384         write
```
- Total `write` syscalls: 16,384
- Total wall time: < 1 second

## Why the System Behaved This Way

**Amateur lens:** Each `echo -n "x"` issues one `write()` syscall with 1 byte of payload. `dd bs=64K` issues one `write()` with 65,536 bytes of payload. The buffer size does not change how much data reaches disk — both write exactly 1 GB. The difference is entirely in how often the CPU crosses the Ring 3 → Ring 0 boundary.

**Advanced lens:** Each syscall forces the CPU to: (1) save all user-space registers to the kernel stack, (2) switch page table roots (KPTI), (3) execute `sys_write()`, (4) restore registers and switch back. With KPTI, this involves a TLB flush on each boundary crossing — flushing the CPU's address translation cache. At 1 GB with 1-byte writes, this overhead dominates all other costs. The actual disk write itself is trivial compared to the syscall machinery.

**Pro/Master lens:** The speedup factor = 65,536 (buffer size ratio). This is the exact multiplier — the number of syscalls drops from 1,073,741,824 to 16,384, a factor of 65,536×. This is why every high-performance storage engine (RocksDB, PostgreSQL, Kafka) uses large write buffers (typically 512KB–4MB) and batches as many records as possible before issuing a single `write()`. The optimal buffer size is usually the filesystem block size (4KB) multiplied by the hardware queue depth — for NVMe at queue depth 32 with 4KB blocks, that is 128KB per I/O.
