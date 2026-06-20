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

# Solution — Task 7: `io_uring` vs `read()` Benchmark

## Commands

**Create test file:**
```bash
dd if=/dev/zero of=/tmp/randfile bs=1M count=4096
```

**Baseline — psync (one syscall per I/O):**
```bash
fio --name=psync_test --filename=/tmp/randfile --rw=randread \
    --bs=4k --ioengine=psync --iodepth=1 --direct=1 --runtime=30 \
    --output=psync_result.json --output-format=json
```

**io_uring with SQPOLL (zero syscalls):**
```bash
fio --name=uring_test --filename=/tmp/randfile --rw=randread \
    --bs=4k --ioengine=io_uring --sqthread_poll=1 --direct=1 --runtime=30 \
    --output=uring_result.json --output-format=json
```

## Expected Comparison (NVMe, typical results)

| Metric | psync | io_uring (SQPOLL) | Improvement |
|---|---|---|---|
| IOPS | ~185,000 | ~242,000 | +31% |
| System CPU % | ~38% | ~5% | −87% |
| p99 latency | ~420µs | ~180µs | −57% |
| p99.9 latency | ~1,100µs | ~290µs | −74% |

## Why the System Behaved This Way

**Amateur lens:** `psync` issues one `read()` syscall per 4KB I/O operation. At 185,000 IOPS, that is 185,000 syscalls per second — each one crossing the Ring 3 → Ring 0 boundary. `io_uring` with `SQPOLL` eliminates all of these. The application writes I/O requests to the Submission Queue ring buffer in shared memory. A dedicated kernel thread (`io_uring-sq`) continuously polls this buffer, picks up requests, and writes completions to the Completion Queue. The application polls the CQ to retrieve results. No syscalls, no mode switches, no TLB flushes on the hot path.

**Advanced lens:** The 31% IOPS improvement comes from two sources. First, removing 185,000 syscalls/sec frees approximately 37% of a CPU core that was burning entirely on privilege boundary overhead — this CPU time is now available for I/O submission and completion processing, increasing throughput. Second, the reduced scheduling jitter (no context switches to wake up threads waiting for I/O) produces dramatically lower tail latency — the p99.9 improvement from 1,100µs to 290µs is almost entirely from eliminated scheduling delays.

**Pro/Master lens:** The 87% reduction in system CPU is the most important number for production database deployments. In a shared Kubernetes pod running both the storage engine and the application logic, the CPU freed by eliminating syscalls can be redirected to query execution. For a database at 1,000,000 IOPS, `io_uring` reclaims approximately 55% of a full CPU core (from 60% to 5% system CPU) that was previously consumed by the kernel's I/O syscall machinery. This is why NVMe-native storage engines written after 2020 (InfluxDB IOx, ScyllaDB 5.x, TiKV) have added `io_uring` as a primary I/O backend. The JVM-based tools (Kafka, Spark, Flink, Cassandra) lag behind because their I/O paths are abstracted through Java NIO → `epoll` → kernel threads, requiring coordinated changes across the JDK, Netty, and the application layer simultaneously.
