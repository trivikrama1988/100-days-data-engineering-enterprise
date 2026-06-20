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

# Architecture: Linux I/O Subsystem

## The Classic I/O Stack

<img src="./diagrams/io-stack.svg" width="100%">

Every byte moving between an application and persistent storage travels through this six-layer hierarchy. Understanding each layer determines exactly where you intervene when performance degrades.

| Layer | Component | Role |
|---|---|---|
| 6 | **Application** | Spark executor, Kafka broker, Postgres — issues `read()` / `write()` syscalls |
| 5 | **VFS (Virtual Filesystem)** | Unified syscall interface abstracting ext4, XFS, tmpfs, procfs |
| 4 | **Page Cache** | Kernel-managed RAM buffer — hot path for buffered I/O, bypassed by `O_DIRECT` |
| 3 | **Block Layer (blk-mq)** | I/O scheduler — merges and reorders requests; per-CPU submission queues |
| 2 | **Device Driver** | NVMe driver / SCSI stack — translates block requests to hardware commands |
| 1 | **Physical Hardware** | NVMe SSD / SATA disk / SAN / EBS — persistent media with finite endurance |

---

## Beginner Design: The Naive Approach

A beginner treats storage as an abstraction — files are opened, read, written, and closed. The OS handles the rest. This is correct for most applications but breaks under any form of production load.

**What goes wrong:** Unbuffered writes (e.g., writing one byte at a time in Python) issue one `write()` syscall per byte. At 1 GB of data, that is 1,073,741,824 syscalls. At ~1µs each: **~17 minutes** purely on privilege-boundary switching.

---

## Advanced Design: Buffered I/O with Page Cache Awareness

An advanced engineer understands the Page Cache and designs around it:

- Uses large I/O buffers (64KB–1MB) to batch syscalls.
- Relies on kernel read-ahead for sequential workloads.
- Monitors `vm.dirty_ratio` to avoid the I/O cliff.
- Uses `mmap()` for memory-mapped file access (zero-copy reads).

**The double buffering problem** emerges at this level. If a database engine (PostgreSQL `shared_buffers`, Cassandra block cache) already caches data internally, the OS Page Cache caches the same data again. Two copies of 64 GB of data occupy 128 GB of RAM.

---

## Pro Design: Direct I/O and Inode Management

A pro engineer resolves double buffering by opening data files with `O_DIRECT` and manages the consequences:

**`O_DIRECT` requirements:**
- Buffer address must be aligned to 512B or 4KB (filesystem block size).
- Buffer size must be a multiple of the block size.
- File offset must be a multiple of the block size.
- Misalignment → kernel returns `EINVAL` immediately (no silent fallback).

See `./code/alignment_example.c` for `posix_memalign` implementation.

**Inode architecture:**

<img src="./diagrams/inode-pointers.svg" width="100%">

Each inode contains:
- 12 direct block pointers (for small files).
- 1 single-indirect pointer → block of 1024 pointers.
- 1 double-indirect pointer → block of 1024 × 1024 pointers.
- 1 triple-indirect pointer → 1024³ pointers (handles files up to ~16 TB on ext4).

**HDFS NameNode heap model:**
- Each file + block = 150 bytes of heap.
- 500M files → 75 GB heap.
- NameNode with 64 GB heap → heap overflow → constant full-GC → cluster stalls.

---

## Master Design: io_uring, Block Layer Tuning, and NUMA

<img src="./diagrams/context-switch.svg" width="100%">

### io_uring Ring Architecture

Traditional async I/O (`libaio`) still required syscalls for submission and only worked cleanly with `O_DIRECT`. `io_uring` maps two ring buffers into shared memory between user-space and kernel-space:

- **Submission Queue (SQ)** — application writes I/O descriptors here. No syscall required.
- **Completion Queue (CQ)** — kernel writes completion events here. Application polls without syscall.

In `SQPOLL` mode, a dedicated kernel thread continuously polls the SQ. Zero syscalls on the hot path.

**Performance comparison at 1,000,000 IOPS:**

| Method | System CPU usage | Latency (p50) |
|---|---|---|
| `read()` / `write()` syscalls | ~60% | ~8µs |
| `libaio` | ~20% | ~5µs |
| `io_uring` (SQPOLL) | ~5% | <2µs |

### Block Layer Scheduler Selection

The I/O scheduler sits between VFS and the device driver, reordering requests for efficiency. Modern multi-queue NVMe handles internal queuing better than any software scheduler.

| Scheduler | Best device | Key property |
|---|---|---|
| `none` | Enterprise NVMe | Zero software overhead; hardware manages queuing |
| `mq-deadline` | SATA SSD | Prevents request starvation via deadlines |
| `kyber` | Multi-queue NVMe | Adaptive token-based latency targeting |
| `bfq` | Spinning HDD | Budget fair queuing; minimises physical seek time |

**blk-mq (multi-queue):** Each CPU core has its own software submission queue. Eliminates the global lock contention that previously capped multi-core servers at ~200K IOPS. NVMe drives with 64+ hardware queues benefit most.

Check and set scheduler:

```bash
cat /sys/block/nvme0n1/queue/scheduler
echo none | sudo tee /sys/block/nvme0n1/queue/scheduler
```

### Write Amplification Architecture

**B-tree (Postgres, InnoDB):**

```
Application write (50B row)
  → Mark 8KB page dirty in buffer pool
  → Write 8KB page to WAL
  → Flush 8KB page to main data file
  → VACUUM rewrites pages during maintenance
Amplification: ~6×
```

**LSM-tree (RocksDB, Cassandra):**

```
Application write (200B row)
  → Append to in-memory MemTable
  → Flush MemTable → L0 SSTable (immutable)
  → Compaction: merge L0 → L1 SSTables
  → Compaction: merge L1 → L2 SSTables
  → ... rewritten 5–7× total
Amplification: ~20×
```

LSM engines use `O_DIRECT` during compaction to avoid polluting the Page Cache with cold SSTable data, preserving cache for hot-path reads.

### NUMA Topology and Process Placement

**Two-socket server layout:**

```
Socket 0                    Socket 1
┌─────────────────┐         ┌─────────────────┐
│  CPU 0 (cores   │  QPI/   │  CPU 1 (cores   │
│  0–11)          │◄──UPI──►│  12–23)         │
├─────────────────┤         ├─────────────────┤
│  Local RAM      │         │  Local RAM      │
│  (fast: ~80ns)  │         │  (fast: ~80ns)  │
└─────────────────┘         └─────────────────┘
Remote access: ~120ns (+50% latency)
```

A Postgres instance spawned without NUMA pinning may allocate `shared_buffers` on Node 1 while query threads run on Node 0, saturating the UPI link on every buffer access.

**Mitigation strategies:**
- `numactl --cpunodebind=0 --membind=0 postgres` — pin entirely to Node 0.
- `numactl --interleave=all postgres` — distribute allocations evenly (best for large in-memory datasets).
- `vm.zone_reclaim_mode=1` — prefer local node for memory reclaim (use cautiously).

### Cgroup v2 I/O Isolation Architecture

In Kubernetes, the cgroup v2 hierarchy provides per-container I/O accounting and throttling:

```
/sys/fs/cgroup/
├── io/
│   ├── kubepods/
│   │   ├── spark-batch-job/
│   │   │   └── io.max     ← "8:0 rbps=10485760 wiops=500"
│   │   └── serving-db/
│   │       └── io.max     ← no limit (full disk access)
```

The throttling is enforced at the block layer — before requests reach the device driver. A Spark job capped at 10 MB/s cannot burst past that limit regardless of queue depth or thread count.
