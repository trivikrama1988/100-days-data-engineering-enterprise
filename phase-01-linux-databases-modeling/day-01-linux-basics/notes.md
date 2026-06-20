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

# Notes: Linux I/O & Page Cache — Interview Reference

## Core Definitions (1-line)

| Term | Definition |
|---|---|
| **System call** | User → kernel mode transition; costs ~1µs + TLB flush (KPTI). Every `read()` / `write()` is one. |
| **Context switch** | Saving/restoring thread state when I/O blocks; evicts L1/L2 cache, causing micro-stalls on resumption. |
| **Page Cache** | Kernel-managed RAM caching disk blocks. Hit = µs, miss = ms. Evicted before OOM kill. |
| **Dirty page** | Page Cache block modified but not yet flushed to disk. Counts toward `vm.dirty_ratio`. |
| **Writeback** | Async flush of dirty pages by `kswapd` / flush threads. Triggered at `dirty_background_ratio`. |
| **`fsync`** | Forces all dirty pages for a file to stable storage. Latency: 200–500µs on NVMe, 5–10ms on HDD. |
| **`O_DIRECT`** | Bypasses Page Cache; requires 512B or 4KB aligned buffer address and size. EINVAL if misaligned. |
| **Double buffering** | Data in both OS Page Cache and DB buffer pool simultaneously. Wastes RAM × 2. |
| **Inode** | Metadata structure per file (perms, size, block pointers). Count fixed at `mkfs`. |
| **Write amplification** | Physical bytes written ÷ logical bytes written. B-tree: 4–10×. LSM: 20–50×. |
| **`io_uring`** | Shared SQ+CQ ring buffers; SQPOLL mode eliminates all syscalls from hot path. |
| **I/O cliff** | All user writes stall when dirty pages hit `vm.dirty_ratio`. Can freeze app 50+ seconds. |
| **NUMA** | Local memory: fast. Remote memory: +30–50% latency via QPI/UPI interconnect. |
| **blk-mq** | Multi-queue block layer. Per-CPU submission queues; eliminates global lock contention. |
| **Read-ahead** | Kernel speculatively prefetches next N MB of sequential data into Page Cache. |

---

## Key Numbers to Memorise

- **Syscall overhead** ≈ 1µs + TLB flush. At 100K IOPS with tiny buffers → 5–10% of one CPU core burned on mode switching alone.
- **Inode size** ≈ 128–256 bytes on disk. **NameNode heap** = 150 bytes per file + block.
- **HDFS disaster** = 500M files × 150B = **75 GB heap**. 64 GB NameNode → constant GC thrash, ~18 full GC cycles/hour, ~96% time in GC.
- **B-tree WA** = 4–10×. **LSM WA** = 20–50×.
- **I/O cliff example**: 256 GB RAM × 20% dirty_ratio = 51 GB dirty. At 1 GB/s flush rate → **51-second application freeze**.
- **NUMA latency penalty**: remote memory access **30–50% slower** than local node.
- **io_uring CPU at 1M IOPS**: ~5% system CPU vs ~60% for traditional syscall I/O.
- **NVMe latency with io_uring SQPOLL**: sub-2µs per I/O.
- **Context switch cost**: >1µs + L1/L2 cache eviction + possible TLB shootdown.

---

## Must-Know Diagnostic Commands

| Command | What it shows | Red flag |
|---|---|---|
| `iostat -x 1` | `await` (avg I/O time), `%util`, `avgqu-sz`, merge rates | `await` >10ms (SSD) or >20ms (HDD) |
| `strace -c cmd` | Syscall count and time per call type | `write` count huge → unbatched I/O |
| `df -i` | Inode usage per filesystem | `IUse%` = 100% |
| `cat /proc/meminfo \| grep -E "Cached\|Dirty"` | Page cache size, dirty bytes | `Dirty` >5% of RAM |
| `cat /sys/block/nvme0n1/queue/scheduler` | Active I/O scheduler | Anything other than `none` for NVMe |
| `numastat -p $$` | Local vs remote memory allocation | `other_node` > 0 → pin the process |
| `perf stat -e context-switches -p $PID` | Context switch rate | >10K/sec = frequent I/O blocking |
| `lsof \| wc -l` | Total open file descriptors | Approaching `fs.file-max` |

---

## Production Tuning Knobs

| Parameter | Default | Staff-level setting | Why |
|---|---|---|---|
| `vm.dirty_background_ratio` | 10% | 5% | Start flushing earlier; smoother I/O throughput |
| `vm.dirty_ratio` | 20% | 10% | Prevent massive dirty-page backlog accumulation |
| I/O scheduler (NVMe) | `mq-deadline` | `none` | Remove software queue overhead; hardware is faster |
| `nr_requests` (block layer) | 128 | 1024 (NVMe) | Allow deeper hardware queue utilisation |
| `vm.swappiness` | 60 | 10 (DB servers) | Avoid swapping hot DB pages to disk |
| `readahead_kb` | 128 | 0 (O_DIRECT) or 2048 (sequential) | Sequential: increase. Random: disable. |

---

## Failure Symptoms & Root Causes

| Symptom | Most likely root cause | First command to run |
|---|---|---|
| "No space left" but `df -h` shows free space | Inode exhaustion | `df -i` |
| High `%wa` in `top` | Slow disk or saturated queue | `iostat -x 1` |
| "Too many open files" app crash | FD leak or low `ulimit -n` | `lsof \| wc -l` |
| Low `%util` but high `await` (>50ms) | Network SAN / EBS latency; or bad `O_DIRECT` alignment | Check `O_DIRECT` alignment; provision more EBS IOPS |
| Periodic write freeze every few minutes | I/O cliff (`vm.dirty_ratio` too high) | `cat /proc/meminfo \| grep Dirty` |
| Cross-socket performance drop | NUMA remote memory access | `numastat -p $PID` |
| Container I/O throttle not working | cgroup v1 active instead of v2 | `mount \| grep cgroup2` |
| Spark job hangs at 99% for minutes | Data skew causing GC + I/O cliff combo | `iostat` + Spark UI stage timeline |

---

## Mental Models for 30-Second Recall

- **Syscall = toll booth** — every crossing costs time and flushes your cache.
- **Page Cache = RAM buffer** — second read is free, first read is slow.
- **Inode = phonebook entry** — you can run out of entries before you run out of houses.
- **Write amplification = multiplier tax** — 1 logical write = up to 50 physical writes on LSM.
- **`io_uring` = postbox** — drop letters, never knock on the door (no syscall).
- **NUMA = kitchen vs basement** — always cook from the kitchen (local node).
- **I/O cliff = dam burst** — dirty pages accumulate silently then flush all at once, freezing everything.
- **`O_DIRECT` = bypass lane** — faster, but you must drive exactly on the line (alignment).

---

## Interview One-Liners

- *"Syscalls are expensive because they require a CPU mode switch, register save, and TLB flush — not the I/O itself."*
- *"The Page Cache is a transparent disk-to-RAM buffer; reads serve from RAM at µs speeds after the first miss."*
- *"O_DIRECT bypasses the Page Cache to prevent double buffering, but requires 4KB-aligned buffers — databases like Cassandra use it for compaction."*
- *"Inode exhaustion happens with millions of tiny files; the error 'No space left' appears even with free disk space."*
- *"LSM compaction creates 20–50× write amplification because each piece of data is rewritten 5–7 times across levels."*
- *"io_uring SQPOLL eliminates all syscalls — a kernel thread polls the submission queue; at 1M IOPS this drops system CPU from 60% to 5%."*
- *"The I/O cliff occurs when dirty pages hit vm.dirty_ratio; every write stalls until the disk flushes the entire backlog."*
- *"NUMA remote memory access adds 30–50% latency; numactl --cpunodebind pins processes to local memory."*
