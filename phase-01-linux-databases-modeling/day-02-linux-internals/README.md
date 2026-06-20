---
title: day-02-streams
phase: phase-01-linux-databases-modeling
day: 2
difficulty: advanced
estimated_hours: 8
version: 2026.1
tags:
  - shell
  - streams
  - awk
  - sed
  - performance
prerequisites:
  - day-01-linux
last_updated: 2026-05-24T22:10:00Z
---
# Day 2: Advanced Shell & Stream Processing

## Overview
Data engineers often immediately reach for distributed frameworks like Spark or Flink, even when a single node can process terabytes of logs with simple shell pipelines. This module strips away the distributed abstraction and teaches you how to manipulate raw text streams at line speed, using the Linux kernel’s native buffering and process scheduling. 

---

## 1.0 The Philosophy of Data Pipelines

Modern data engineering is deeply rooted in the original Unix philosophy: build small, focused tools that do one thing perfectly, and communicate exclusively via universal text streams. This architecture enables **composability**, allowing complex processing engines to be built by connecting simple, highly optimized primitives.

### 1.1 The Engineering Physics of Pipes
When you execute `App A | App B`, the Operating System orchestrates the flow using kernel-level memory structures rather than intermediate disk storage.

* **Kernel Buffer:** The OS allocates a fixed-size ring buffer (typically 64KB on modern Linux) in RAM.
* **Hardware Backpressure:** If the producer (`App A`) fills the buffer faster than the consumer (`App B`) reads it, the OS puts `App A` to sleep to prevent memory overflow. 
* **Cache Efficiency:** Because data is held entirely in RAM (often persisting within CPU L1/L2 caches), these pipelines minimize disk I/O and context switching, allowing them to process data at the maximum speed of your CPU's memory bus.

---

## 2.0 Core Unix Tools Mastery

To achieve Staff-level efficiency, you must select tools based on their internal algorithmic constraints.

| Tool | Role | Internal Engine | Best For |
|------|------|-----------------|----------|
| `grep` | Filter | Optimized Boyer-Moore string search | Extremely fast line-level filtering. |
| `sed` | Editor | Line-oriented state machine | Stream transformations and regex replacements. |
| `awk` | Processor | Interpreted C-like language | Column aggregations and complex state tracking. |

**Performance Warning:** `awk` is significantly slower than `grep` because it incurs the CPU penalty of parsing and splitting every single line into physical fields (`$1`, `$2`) before executing its logic. Always filter with `grep` *before* passing the stream to `awk`.

---

## 3.0 Advanced Stream Patterns

### 3.1 Process Substitution (`<()`)
When tools require physical file paths as arguments (e.g., `diff` or `join`), you can bypass writing temporary files to disk using Process Substitution. 
Bash creates temporary "Named Pipes" (file descriptors like `/dev/fd/63`) that stream command output directly into the tool as if it were a local file.

```bash
# Example: Diffing two remote data streams without touching the disk
diff <(curl -s [http://api.com/v1/data](http://api.com/v1/data)) <(curl -s [http://api.com/v2/data](http://api.com/v2/data))

```

### 3.2 Named Pipes (FIFOs)

Named pipes (`mkfifo`) allow the decoupling of producer and consumer processes. Unlike standard pipes `|`, FIFOs persist as physical nodes on the filesystem and allow entirely unrelated processes (even running in different terminal sessions) to communicate via memory-resident buffers.

---

## 4.0 Production Pipeline Patterns: Read Once, Write Many

A production-grade ETL pattern utilizes the `tee` command to branch streams without redundant disk reads.

* **Why this is effective:** The massive source file is read from the disk into the kernel exactly once. The processing branches happen entirely in RAM buffers. If the downstream database connection slows down, the pipe naturally fills, providing zero-config backpressure directly to the file reader.

```bash
# Example: Read once, compress to archive, AND stream to processing engine
cat massive_log.csv | tee >(gzip > archive.csv.gz) | awk '{print $2}' > processed.txt

```

---

## 5.0 Performance Optimization

### 5.1 Parallelization

Standard tools like `grep`, `sed`, and `gzip` are strictly single-threaded. To saturate modern multi-core hardware, you must wrap them in `xargs -P` or GNU `parallel`.

### 5.2 External Merge Sort

When sorting datasets larger than your available RAM (e.g., sorting a 100GB dataset on a machine with 16GB of RAM), the `sort` command automatically drops into an **External Merge Sort**:

1. It sorts chunks of the data in memory and spills them to temporary disk files in `/tmp`.
2. It performs a K-Way merge, streaming the chunks back together to produce the final sorted output.
3. **Staff Tip:** Point the `-T` (temporary directory flag) to a fast NVMe or `tmpfs` RAM-disk mount to eliminate the spill bottleneck.

---

## Production Context

Before moving to distributed compute like Spark, an architect must know the exact limits of a single node. Highly optimized shell pipelines can easily handle 100+ MB/s of streaming log data – which translates to over 8 Terabytes a day on a single server. This module trains your intuition on when to stay local, and when the overhead of a distributed cluster is actually justified.

`