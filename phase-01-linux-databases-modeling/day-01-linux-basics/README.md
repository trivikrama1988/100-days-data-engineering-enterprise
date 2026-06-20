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

# Theory: Linux I/O and the Page Cache

## Key Concepts

| Concept | Definition |
|---|---|
| **Privilege Separation (Ring 0 / Ring 3)** | Hardware-enforced isolation between user-space apps and kernel-space execution. |
| **System Call (Syscall)** | User-space process requests a kernel service (like I/O), incurring context-switch overhead. |
| **Context Switch** | Saving/restoring CPU thread state when I/O blocks, causing L1/L2 cache pollution and TLB shootdowns. |
| **Page Cache** | Unused RAM the kernel claims to transparently cache disk blocks, vastly accelerating reads. |
| **Dirty Page Writeback** | Asynchronous flush of modified RAM pages to persistent storage by kernel background threads. |
| **Direct I/O (`O_DIRECT`)** | Bypasses the kernel Page Cache to write directly from user-space memory to the block device. |
| **Double Buffering** | Anti-pattern: data cached simultaneously in both the app's buffer pool and the OS Page Cache. |
| **Inode Exhaustion** | Filesystem runs out of metadata structures for new files despite available physical disk space. |
| **Write Amplification** | One logical byte written results in multiple physical bytes written to storage media. |
| **`io_uring`** | Modern Linux async I/O API using shared ring buffers for zero-copy, zero-syscall I/O. |
| **NUMA** | Multi-socket CPU architecture with local (fast) and remote (slower) memory nodes. |

---

## Mental Models

### 🛂 The Syscall "Toll Booth"
Imagine driving on a highway (Ring 3 user-space) and constantly having to stop, pay a toll, have your ID checked, and switch cars (Ring 0 kernel-space) just to move a package. Every `read()` or `write()` is a toll booth. Batching requests puts more packages in one car, minimising stops.

### 📖 The Filesystem "Phonebook"
Filenames are people's names. The actual data is a house address. The Inode is the phonebook entry connecting the name to the address. If the phonebook has a maximum of 1,000 pages, you cannot add a 1,001st person — even if you have an infinite number of empty houses.

### 📮 The `io_uring` "Postbox"
Instead of waiting in line at the toll booth (syscall), you drop letters into an outgoing postbox (Submission Queue) and a postal worker (kernel thread) continuously picks them up and drops replies in your incoming postbox (Completion Queue). You never have to wait in line or interact with the clerk directly.

### 📚 The Write Amplification "Multiplier Tax"
You want to edit one word in a 1,000-page book. Instead of erasing just the word, the database engine copies the entire page, edits the word, and writes the whole page back to disk. To the user: a 5-byte write. To the disk: an 8,192-byte write.

### 🍳 NUMA "Kitchen vs. Basement"
Your CPU is a chef. The local NUMA node is the kitchen pantry (fast, direct access). The remote NUMA node is the basement pantry (slow, requires walking down the stairs via the QPI/UPI interconnect). If your database process runs on CPU 0 but its memory is allocated on NUMA Node 1, your chef is constantly walking to the basement.

---

## Deep Dive Summaries

### Absolute Beginner: What Is a System Call?

Modern x86-64 processors use privilege rings to protect hardware from catastrophic software bugs. User-space applications — including your Spark executors, Kafka brokers, and PostgreSQL processes — operate in **Ring 3**. They have no direct access to disk controllers, network interfaces, or physical memory. The Linux kernel operates in **Ring 0** (Supervisor Mode).

To perform I/O, an application must execute a system call. This triggers a software interrupt. The CPU halts user execution, saves the process state (registers, program counter), switches to a kernel stack, executes the driver logic, then reverses the entire process. Spectre/Meltdown mitigations (KPTI) mandate strict page table isolation, meaning crossing this boundary often forces a **TLB (Translation Lookaside Buffer) flush**.

**Example:** Reading a 1 MB file with a 4KB buffer requires 256 individual `read()` syscalls. If each costs ~1µs of overhead, that is 256µs wasted purely on privilege boundary switching. A single 1 MB buffer call costs ~1µs total.

**Production Impact:** At 100,000 IOPS, individual syscalls can consume 5–10% of a modern CPU core strictly on toll booth overhead.

---

### Amateur: The Page Cache

Linux does not waste RAM. Any memory not explicitly allocated to applications is dynamically claimed by the kernel as the **Page Cache**. When an application writes to a file, it writes to this RAM buffer first. The kernel immediately returns success while marking the page as "dirty." Background threads (`kswapd` / writeback) eventually flush dirty pages to disk.

For reads, the kernel employs **Read-Ahead**: if it detects sequential access, it preemptively fetches the next several MB from disk into the Page Cache before the application asks for them.

**Example:** Running a PySpark aggregation over a 50 GB Parquet dataset twice on the same node — the first run is heavily I/O bound. The second run completes in a fraction of the time, almost entirely CPU bound, because the OS served 50 GB from Page Cache RAM.

**Kubernetes Warning:** Memory limits (`resources.limits.memory`) account for working set *including* active Page Cache. Aggressive file reads can inflate memory, leading to unexpected pod evictions even when the JVM heap is healthy.

---

### Advanced: Direct I/O and Double Buffering

While the Page Cache accelerates general computing, it creates severe inefficiencies for purpose-built database engines. If PostgreSQL maintains a 64 GB `shared_buffers` pool *and* Linux caches those same files in the Page Cache, you suffer **double buffering** — paying for 128 GB of RAM to cache 64 GB of actual data, and burning CPU copying between kernel and user space.

By opening files with `O_DIRECT`, applications bypass the Page Cache entirely. DMA controllers write data straight from physical disk into user-space application memory.

**Example:** Apache Cassandra uses `O_DIRECT` for compaction because SSTables are immutable and cold. Caching them in the Page Cache during compaction evicts hot data used for real-time reads.

**Trade-offs:** `O_DIRECT` forces the database to manage its own prefetching. Memory addresses and buffer sizes *must* be block-aligned (512B or 4KB). See `./code/alignment_example.c` for implementation via `posix_memalign`.

---

### Pro: Inodes and the Small File Problem

An Inode stores all metadata about a file (permissions, timestamps, block pointers). The total number of Inodes is **fixed at format time** (`mkfs`) and cannot be increased without reformatting the disk.

Every single file — regardless of size — consumes exactly one Inode.

**Data Engineering Impact:** A Spark Structured Streaming job checkpointing state to HDFS every 60 seconds across 1,000 partitions generates 1,440,000 tiny metadata files per day. In HDFS, the **NameNode** holds the entire filesystem metadata index in Java Heap Memory at 150 bytes per file.

500 million files × 150 bytes = ~75 GB Java Heap just to track file existence. This causes catastrophic Stop-The-World GC pauses, locking up the entire cluster.

**Mitigations:** Periodic compaction jobs merging 1KB files into 128 MB+ chunks, Hadoop Archives (HAR), or shifting small-state tracking to HBase or Cassandra.

---

### Pro: Write Amplification — B-tree vs LSM-tree

Write Amplification (WA) = physical bytes written ÷ logical bytes written by the application.

**B-Tree Engines (PostgreSQL, MySQL/InnoDB):** Update data in-place on fixed-size pages (8KB or 16KB). A 50-byte row update marks an 8KB page dirty, which is written to the WAL and flushed to the primary data file. Amplification: **~4× to 10×**.

**LSM-Tree Engines (RocksDB, Cassandra, ScyllaDB):** Never update in place. All writes are sequential appends to memory (MemTable), then flushed as immutable SSTables. Background compaction continuously merges overlapping SSTables, rewriting each piece of data 5–7 times as it trickles down LSM levels. Amplification: **~20× to 50×**.

**Example Calculation:**
100,000 events/sec × 200 bytes = 20 MB/s logical writes.
With LSM WA of 20: physical disks endure **400 MB/s** of continuous writes — rapidly saturating standard SATA SSDs.

---

### Master: I/O Schedulers and `io_uring`

Before reaching physical hardware, I/O enters the kernel Block Layer. The I/O Scheduler sits here, reordering, merging, and prioritising requests.

| Scheduler | Best for | Key characteristic |
|---|---|---|
| `none` | NVMe | No software overhead; hardware handles internal queuing |
| `mq-deadline` | SATA SSD | Prevents starvation via deadlines |
| `kyber` | Multi-queue NVMe | Adaptive token-based latency targeting |
| `bfq` | Spinning HDD | Budget fair queuing; minimises physical seeks |

Check current scheduler: `cat /sys/block/nvme0n1/queue/scheduler`

**`io_uring` — The Syscall Eliminator:**
`io_uring` establishes two ring buffers in shared memory between user-space and kernel-space:

- **Submission Queue (SQ)** — application writes I/O requests here without any syscall.
- **Completion Queue (CQ)** — kernel writes results; application polls without any syscall.

In `SQPOLL` mode, a dedicated kernel thread continuously polls the SQ. The application submits millions of I/O operations without a single context switch.

**Performance Data:** At 1,000,000 IOPS, traditional `read/write` syscalls consume ~60% CPU on system overhead. `io_uring` drops this to ~5%, freeing the processor for actual database logic. Latency: sub-2µs per I/O.

---

### Master: Dirty Page Writeback Tuning and the I/O Cliff

Two `sysctl` parameters govern dirty page behaviour:

- `vm.dirty_background_ratio` (default 10%) — threshold at which background threads *begin* flushing.
- `vm.dirty_ratio` (default 20%) — hard limit at which all user-space writes *stall* until the backlog clears.

**The I/O Cliff:** A Kafka broker on a 256 GB RAM server accumulates up to 51 GB of dirty pages before the hard limit triggers. If the background flusher can't keep pace with incoming traffic, the system hits the limit and the entire application freezes for **50+ seconds** while the SSD clears the backlog. This causes cascading timeouts across distributed architectures.

**Tuning for databases:**

```bash
# Start background flushes earlier
sysctl -w vm.dirty_background_ratio=5
# Prevent massive dirty-page backlogs
sysctl -w vm.dirty_ratio=10
```

---

### Master: Cgroup v2 I/O Throttling and NUMA Awareness

**Cgroup v2 I/O Throttling:** In Kubernetes, a heavy Spark batch job co-located with a latency-sensitive serving DB can saturate the disk controller. Cgroup v2 `io.max` enforces absolute limits per process group — throttle Spark to 10 MB/s, regardless of how aggressively it writes. See `commands.md` for `io.max` syntax.

**NUMA Awareness:** Modern enterprise servers use NUMA: each CPU socket has its own local RAM. Accessing remote RAM (attached to the other socket) requires traversing the QPI/UPI interconnect, adding 30–50% latency.

A PostgreSQL instance started without NUMA pinning may allocate `shared_buffers` on Node 1 while query threads run on Node 0, saturating the UPI link.

Mitigations:
- `numactl --cpunodebind=0 --membind=0 postgres` — pin to one node entirely.
- `numactl --interleave=all` — distribute allocations evenly across nodes.

---

## Unresolved Questions / Deep Dives

- How does `io_uring` fundamentally change the syscall bottleneck, and why haven't JVM-based tools (Spark, Kafka) fully migrated to it yet?
- How do you safely tune dirty page writeback ratios on a Kubernetes node with mixed workloads (streaming ingestion + stateless web servers)?
- What are the production trade-offs of using eBPF to trace storage I/O latency vs traditional `strace` or `perf`?
