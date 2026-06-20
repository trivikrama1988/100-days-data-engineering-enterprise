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

# Solution — Task 4: HDFS Small File Heap Calculation

## Given

- Files: 500,000,000
- Memory per file + block: 150 bytes
- NameNode heap: 64 GB
- Full GC cost: 30 seconds per 10 GB of live data

## Calculations

**1. Total heap required:**
```
500,000,000 × 150 bytes = 75,000,000,000 bytes = 75 GB
```
The NameNode requires 75 GB of heap to hold the namespace. The available heap is 64 GB. The namespace **exceeds** the heap by 17%.

**2. GC cycles per hour:**

With 75 GB of live data and only 64 GB of heap, the JVM cannot fit the entire namespace in memory. The NameNode will run in a constant state of heap pressure, triggering full Stop-The-World GC continuously. Each full GC on 64 GB of live data takes approximately:

```
64 GB ÷ 10 GB/cycle × 30 seconds/cycle = 192 seconds per GC cycle
```

Full GC cycles per hour:
```
3600 seconds ÷ 192 seconds/cycle = ~18.75 cycles/hour ≈ 18 full GC cycles/hour
```

**3. Percentage of time in GC:**
```
18 cycles × 192 seconds = 3,456 seconds of GC per hour
3,456 ÷ 3,600 = 96% of time in Stop-The-World GC
```

The NameNode is functional for only **~144 seconds per hour**. All DataNode heartbeats, block reports, and client requests queue up or time out during GC pauses.

## Recommendations

**Option 1: Hadoop Archive (HAR) — Low migration cost**
Bundle thousands of small files into a single HAR archive. The NameNode sees one HAR file (one inode) instead of thousands. Trade-off: HAR files are immutable; you cannot append or delete individual files after archiving. Best for cold, historical data.

**Option 2: HBase — Medium migration cost**
Store small records as rows in an HBase table backed by a small number of HFiles. NameNode metadata is per-HFile (per-region), not per-row. Trade-off: introduces operational complexity of HBase region servers, ZooKeeper, and compaction tuning. Best for random-access small-record workloads.

**Option 3: Cloud Object Storage (S3/GCS/ADLS) — Best long-term solution**
Object stores have no NameNode equivalent. Metadata is stored in the provider's distributed internal systems with effectively unlimited namespace. Trade-off: API request costs (LIST, GET per object), eventual consistency on some operations (S3 GETs after PUTs are strongly consistent since 2020), and higher read latency (5–15ms vs <1ms local). Best for new architectures — use the Iceberg/Delta table format to manage metadata files (manifest files) so the number of objects the query engine must list is bounded regardless of table size.
