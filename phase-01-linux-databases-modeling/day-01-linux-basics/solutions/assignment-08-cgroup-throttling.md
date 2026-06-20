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

# Solution — Task 8: Cgroup v2 I/O Throttling

## Prerequisites

```bash
# Verify cgroup v2 is active
mount | grep cgroup2
# Expected: cgroup2 on /sys/fs/cgroup type cgroup2 (rw,nosuid,nodev,noexec,relatime)

# Find device major:minor
lsblk -o NAME,MAJ:MIN
# Example output: sda    8:0  or  nvme0n1  259:0
DEVICE_MAJMIN="8:0"   # set this to your actual device
```

If cgroup v2 is not mounted: add `systemd.unified_cgroup_hierarchy=1` to the kernel command line (`/etc/default/grub` → `GRUB_CMDLINE_LINUX`) and reboot.

## Commands

```bash
# Create the throttled cgroup
sudo mkdir -p /sys/fs/cgroup/io/throttled

# Set 10 MB/s read limit
echo "$DEVICE_MAJMIN rbps=10485760" | sudo tee /sys/fs/cgroup/io/throttled/io.max

# Create test file
dd if=/dev/zero of=/tmp/fiotest bs=1M count=512

# Start fio and assign to the cgroup
fio --name=limited --filename=/tmp/fiotest --rw=read --bs=4k \
    --direct=1 --size=512M --ioengine=psync &
FIO_PID=$!
echo $FIO_PID | sudo tee /sys/fs/cgroup/io/throttled/cgroup.procs

# Monitor in real time
iostat -x 1
```

## Expected Output

`iostat -x 1` should show:
```
Device    r/s   rkB/s   rMB/s  await  %util
sda      2500   10240    10.0    0.4     25
```

`rkB/s` stays at ~10,240 KB/s (10 MB/s) regardless of queue depth or thread count. Without the cgroup limit, the same fio job would show `rkB/s` at 400–550 MB/s on a modern SSD.

## Verify Throttling is Active

```bash
cat /sys/fs/cgroup/io/throttled/io.stat
```
```
8:0 rbytes=41943040 wbytes=0 rios=10240 wios=0 dbytes=0 dios=0
    throttled_rbytes=629145600 throttled_wbytes=0
    throttled_rios=153600 throttled_wios=0
```

`throttled_rbytes` increasing confirms bytes are being held back at the block layer.

## Why the System Behaved This Way

**Amateur lens:** The `io.max` file in the cgroup hierarchy is a policy interface to the block layer. Once the fio process is assigned to the cgroup, the kernel tags every I/O request it issues with the cgroup ID. The block layer's throttle module checks each tagged request against the `io.max` policy and holds excess requests in a per-cgroup queue until the token bucket refills. The process itself sees no errors — its `read()` calls just take longer to return.

**Advanced lens:** The throttling is enforced at the **block layer**, not the filesystem layer. This means it applies to all I/O regardless of whether the process uses buffered I/O (through the Page Cache), `O_DIRECT`, or `mmap`. It catches I/O that the Page Cache writeback threads perform on behalf of a process (dirty page flushes are attributed to the process that dirtied the pages). This makes cgroup v2 I/O throttling reliable in a way that application-level rate limiting is not — you cannot accidentally bypass it by using a different I/O path.

**Pro/Master lens:** In Kubernetes, the container runtime (containerd / cri-o) automatically creates a cgroup v2 hierarchy per pod and propagates `resources.limits` into `io.max` when the node uses cgroup v2. The `blkio` controller in cgroup v1 had known bugs where throttling was inconsistently applied to buffered I/O — requests bypassed the throttle when the Page Cache writeback attributed them to the `kworker` thread rather than the originating process. cgroup v2's unified hierarchy resolves this by properly attributing writeback I/O to the originating cgroup. For multi-tenant Kubernetes nodes running mixed workloads (Spark batch + latency-sensitive serving), setting explicit `io.max` on Spark pods is the only reliable way to guarantee disk bandwidth for the serving workload during peak batch windows.
