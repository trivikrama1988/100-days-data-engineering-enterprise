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

# Solution — Task 5: Write Amplification Comparison

## Given

- Insert rate: 100,000 rows/sec
- Row size: 200 bytes
- B-tree write amplification: 6×
- LSM-tree write amplification: 20×
- SSD sustained write throughput: 500 MB/s

## Calculations

**Logical write rate:**
```
100,000 rows/sec × 200 bytes/row = 20,000,000 bytes/sec = 20 MB/s
```

**B-tree physical write rate:**
```
20 MB/s × 6 = 120 MB/s
```

**LSM-tree physical write rate:**
```
20 MB/s × 20 = 400 MB/s
```

## Which Saturates the SSD First?

**LSM-tree saturates first** at 400 MB/s, leaving only 100 MB/s of headroom for reads, system processes, and OS writeback. The B-tree at 120 MB/s leaves 380 MB/s of headroom.

At this ingestion rate, an LSM-tree backed system will show `%util` approaching 80% on `iostat -x 1` during peak ingest, with write `await` starting to climb. The B-tree system will show `%util` around 24% with comfortable headroom for concurrent reads.

**However** — this analysis alone does not mean B-tree is the right choice. At 400 MB/s physical writes, LSM produces 100,000 rows/sec ingest while B-tree would require significant lock contention management to reach the same insert rate due to in-place page updates.

## Effect of `O_DIRECT` on the LSM Case

**Without `O_DIRECT` (buffered I/O — default):**
LSM compaction reads and writes SSTable data through the OS Page Cache. At 400 MB/s of compaction I/O, the Page Cache is continuously polluted with cold SSTable data (files being merged and immediately discarded after compaction). This evicts hot MemTable and active SSTable data needed for live reads, causing a cache thrash — read latency spikes during compaction cycles.

**With `O_DIRECT` (used by RocksDB and Cassandra for compaction):**
Compaction I/O bypasses the Page Cache entirely. The 400 MB/s of compaction reads and writes go directly from disk → DMA controller → user-space buffer, without touching the Page Cache. Hot data (L0 SSTables, Bloom filters, index blocks) remains in the Page Cache for fast reads. CPU usage increases slightly because aligned buffer management and manual prefetching (replacing kernel read-ahead) are now the engine's responsibility.

**Pro conclusion:** The correct architecture for high-ingestion LSM workloads uses `O_DIRECT` for all compaction I/O, buffered I/O for MemTable flushes (small sequential writes that benefit from write coalescing), and careful block cache tuning (RocksDB `block_cache_size`) to maximise hot-path read performance independently of the OS Page Cache.
