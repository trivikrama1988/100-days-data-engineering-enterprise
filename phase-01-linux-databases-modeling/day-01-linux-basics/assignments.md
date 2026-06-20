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

# Assignments: Day 1

All tasks are demonstrated interactively in `./notebooks/day-01-linux-basics.ipynb`. Solutions are in `./solutions/`.

---

## Task 1: Syscall Profiling (Buffering Impact)

**Level:** Amateur

**Objective:** Quantify the performance toll of individual system calls and prove why buffer size matters.

**Procedure:**
1. Use `strace -c` to count `write` syscalls when writing 1 GB in 1-byte increments vs 64KB buffers.
2. Compare total wall-clock time and total syscall count between the two approaches.
3. Calculate the exact speedup factor.

**Reference:** See the notebook for an automated Python script. See `./code/syscall_demo.py` for the comparison implementation.

---

## Task 2: I/O Latency Quantification with `fio`

**Level:** Advanced

**Objective:** Benchmark block storage under a realistic mixed workload and interpret tail latency percentiles.

**Procedure:**
1. Install `fio`. Create a 2 GB test file with `dd`.
2. Run a mixed random read/write workload at queue depth 32 for 30 seconds.
3. Record `clat` percentiles: p50, p99, p99.9, p99.99.
4. Remount the filesystem with `noatime` and re-run. Compare the delta.

**Reference:** Notebook contains the full `fio` invocation with annotated output parsing.

---

## Task 3: Inode Exhaustion

**Level:** Advanced

**Objective:** Reproduce the "No space left on device" failure mode caused by inode exhaustion rather than disk space exhaustion.

**Procedure:**
1. Use `dd` to create a 100 MB raw image file.
2. Format it as ext4 with only 1,000 inodes using `mkfs.ext4 -N 1000`.
3. Mount it using a loopback device.
4. Create 2,000 empty files with a shell loop. Capture the exact error message.
5. Verify with `df -i` that IUse% = 100% while `df -h` shows free space.

**Reference:** Use `./datasets/small_file_test.json` to accelerate testing. See notebook for simulation.

---

## Task 4: HDFS Small File Heap Calculation (Staff Level)

**Level:** Pro

**Objective:** Quantify the NameNode memory pressure that destroys real-world HDFS clusters and produce actionable architectural recommendations.

**Problem:**
A telecommunications cluster stores 500 million files, each approximately 1 KB. Each file + block entry consumes 150 bytes in NameNode Java Heap. The NameNode has 64 GB of heap. A full Stop-The-World GC takes 30 seconds per 10 GB of live data.

Answer:
1. Total heap required (GB).
2. How many full GC cycles per hour at steady state?
3. What percentage of time is the NameNode in GC?
4. Three concrete architectural recommendations with trade-offs.

**Deliverable:** A written one-page analysis. No code required.

---

## Task 5: Write Amplification Comparison

**Level:** Pro

**Objective:** Calculate physical disk write rates for B-tree and LSM-tree engines under a production ingestion load, and determine which saturates the hardware first.

**Given:**
- Insert rate: 100,000 rows/second.
- Average row size: 200 bytes.
- B-tree write amplification: 6×.
- LSM-tree write amplification: 20×.
- SSD sustained write throughput: 500 MB/s.

Answer:
1. Physical MB/s written to disk for each engine.
2. Which engine saturates the SSD first, and by what margin?
3. Explain how `O_DIRECT` changes the I/O pattern and CPU usage for the LSM-tree case.

---

## Task 6: Direct I/O Alignment (Advanced)

**Level:** Pro

**Objective:** Experience the `O_DIRECT` alignment constraint firsthand and understand why misalignment returns `EINVAL`.

**Procedure (C):**
1. Compile `./code/alignment_example.c` with `gcc`.
2. Run the binary. Observe `EINVAL` on the unaligned write.
3. Examine the fixed version using `posix_memalign`.

**Bonus (Python):** Use `os.O_DIRECT` with `mmap` as demonstrated in the notebook.

**Reference:** `./code/alignment_example.c` — contains both the broken and fixed implementation with inline comments explaining each constraint.

---

## Task 7: `io_uring` vs `read()` Benchmark

**Level:** Master

**Objective:** Measure the syscall elimination benefit of `io_uring` SQPOLL mode versus traditional `psync` I/O.

**Procedure:**
1. Use `fio` with `ioengine=psync` to benchmark random reads (baseline: one syscall per I/O).
2. Use `fio` with `ioengine=io_uring --sqthread_poll=1` to benchmark the same workload.
3. Compare: IOPS, CPU utilisation (system %), and latency percentiles (p99).
4. Produce a comparison chart (notebook has the plotting code).

**Reference:** Requires Linux kernel >= 5.1 with `CONFIG_IO_URING=y`. Check with `grep CONFIG_IO_URING /boot/config-$(uname -r)`.

---

## Task 8: Cgroup v2 I/O Throttling Lab

**Level:** Master

**Objective:** Enforce a hard I/O bandwidth limit on a process using cgroup v2 and verify throttling is applied at the block layer — not the filesystem layer.

**Procedure:**
1. Confirm cgroup v2 is active: `mount | grep cgroup2`.
2. Find your block device major:minor: `lsblk -o NAME,MAJ:MIN`.
3. Create a cgroup and set a 10 MB/s read limit via `io.max`.
4. Assign a running `fio` process to the cgroup.
5. Monitor throttling in real time with `iostat -x 1`.
6. Verify via `cat /sys/fs/cgroup/io/throttled/io.stat` that `throttled` bytes > 0.

**Expected outcome:** The throttled process never exceeds ~10 MB/s (`rkB/s` in iostat), while any process outside the cgroup runs at full device speed.
