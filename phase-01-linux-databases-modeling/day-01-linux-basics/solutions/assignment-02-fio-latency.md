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

# Solution — Task 2: I/O Latency Quantification with `fio`

## Commands

**Create test file:**
```bash
dd if=/dev/zero of=/tmp/fiotest bs=1M count=2048
```

**Baseline benchmark:**
```bash
fio --name=mixed --filename=/tmp/fiotest --rw=randrw --bs=4k \
    --iodepth=32 --runtime=30 --direct=1 --output=fio_baseline.txt
```

**Remount with noatime and re-benchmark:**
```bash
sudo mount -o remount,noatime /
fio --name=mixed_noatime --filename=/tmp/fiotest --rw=randrw --bs=4k \
    --iodepth=32 --runtime=30 --direct=1 --output=fio_noatime.txt
```

## Expected Output (example — NVMe results)

```
mixed: (g=0): rw=randrw, bs=(R) 4096B-4096B, (W) 4096B-4096B
  read: IOPS=142k, BW=554MiB/s (581MB/s)
    clat (usec): min=12, max=1823, avg=108.3
    | p50=89, p90=178, p99=412, p99.9=876, p99.99=1823
  write: IOPS=47.8k, BW=187MiB/s (196MB/s)
    clat (usec): min=18, max=4096, avg=245.7
    | p50=198, p90=389, p99=876, p99.9=2048, p99.99=4096
```

## Interpreting the Numbers

**Amateur lens:** p99 latency of 412µs means 99 out of every 100 I/O operations complete within 412 microseconds. The remaining 1% take longer — up to the p99.9 of 876µs. These percentiles are how SLAs are set: "the database must respond in under 10ms for 99.9% of queries."

**Advanced lens:** The gap between p99 (412µs) and p99.99 (1,823µs) is a 4× jump — a sign of occasional scheduler hiccups or PCIe latency spikes rather than storage device limits. On a cloud VM (EBS), p99 may be 2–5ms and p99.9 may be 10–20ms due to the network round-trip. For latency-sensitive OLTP, local NVMe is the only viable choice.

**Pro/Master lens — noatime effect:** Every file read without `noatime` triggers a metadata write to update the access timestamp on the inode. At 142K IOPS, that is 142,000 inode timestamp updates per second — a massive write amplifier for read-heavy workloads. `noatime` eliminates this. Alternatively, `relatime` (default on modern Linux) only updates `atime` if it is older than the modification time, providing most of the benefit without full disabling. For database files: always mount data directories with `noatime`. For Kafka log directories: `noatime` is critical because Kafka reads log segments constantly during replication.
