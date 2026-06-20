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
# Assignments: Hands‑On Stream Processing

These assignments are designed to be completed on a Linux system with standard tools. They test your understanding of pipe physics, buffering, and parallel processing.

## Assignment 1: Buffer Size and Syscall Count

**Goal**: Measure how pipe buffer size affects the number of `read`/`write` syscalls.

**Instructions**:
1. Generate a 1GB random file: `dd if=/dev/urandom of=test.bin bs=1M count=1024`.
2. Run `strace -c bash -c 'pv test.bin | wc -c'`. Record number of `read` and `write` calls.
3. Write a small C program that creates a pipe, sets its buffer size to 64KB (default), 256KB, and 1MB using `fcntl(fd, F_SETPIPE_SZ, size)`.
4. Use that program to run `cat test.bin | wc -c` with each buffer size.
5. Plot the reduction in syscall count as buffer size increases.

**Expected Output**: A graph or table showing that larger buffer sizes drastically reduce syscalls.

## Assignment 2: Parallel Log Processing with `parallel`

**Goal**: Process a large number of log files in parallel and compare performance.

**Instructions**:
1. Generate 100 log files (each 100MB) with random lines containing `ERROR`, `WARN`, `INFO`.
2. Write a script that counts the number of `ERROR` lines in each file using `grep -c`.
3. Run the script serially (for loop) and measure time.
4. Run the same using `parallel -j8` and measure time.
5. Calculate the speedup factor.

**Expected Output**: A report with speedup and an explanation of why it’s not 8x (overhead, disk I/O).

## Assignment 3: Idempotent Pipeline for Deduplication

**Goal**: Build a pipeline that processes a stream of JSON lines, removes duplicates, and can be safely restarted.

**Instructions**:
1. Generate a stream of 1 million JSON lines with a unique `id` field, but with some duplicates (same `id` appears twice).
2. Write a pipeline using `jq`, `sort`, and `uniq` that outputs only the first occurrence of each `id`.
3. The pipeline should be **idempotent**: if it crashes after 500k lines, restarting should not double‑count or miss lines.
4. Implement using temporary files or `tee` with progress file.

**Expected Output**: A bash script that resumes correctly.

## Assignment 4: `awk` Performance Tuning

**Goal**: Optimise an `awk` script for large‑scale aggregation.

**Instructions**:
1. Create a 5GB CSV with columns: `user_id (int)`, `product (string)`, `amount (float)`. There are 1 million distinct users.
2. Write an `awk` script that computes total amount per user.
3. Run it with `awk` and measure time and memory.
4. Modify the script to store the result in a temporary file using `sort` to reduce memory usage (external aggregation).
5. Compare performance and explain trade‑offs.

**Expected Output**: Two scripts and a comparison table.

## Assignment 5: Pipe Buffer Tuning with `splice`

**Goal**: Implement a zero‑copy data transfer between two files using `splice` and measure throughput.

**Instructions**:
1. Write a C program that opens two files, a pipe, and uses `splice` to copy data from file → pipe → file.
2. Compare the throughput against a traditional `read`/`write` loop using `dd`.
3. Run with increasing buffer sizes and explain the results.

**Expected Output**: C source code and benchmark results.

## Assignment 6: Debug a Real‑World Broken Pipeline

**Given** (the pipeline that users reported as broken):

```bash
find /var/log -name "*.log" -mtime -1 | xargs zgrep -c "ERROR" | awk -F: '{sum+=$2} END {print sum}'
```

It sometimes returns zero even when there are errors. Identify the problems:
- `zgrep` may return 0 if no match, but its output is empty for files with no error. The `awk` sum then adds nothing.
- Files with spaces in names break `xargs`.
- The pipeline does not fail if `zgrep` fails.

**Fix** the pipeline and write a robust version that:
- Handles filenames with spaces.
- Exits with non‑zero if any file could not be read.
- Still outputs the correct total count.

**Expected Output**: The corrected script and an explanation of each fix.