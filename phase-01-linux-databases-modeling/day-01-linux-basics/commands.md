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

# Diagnostic & Tuning Commands

## I/O Monitoring

```bash
# Extended stats every second — the primary I/O diagnostic tool
iostat -x 1
```
Key columns: `await` (<10ms SSD, <20ms HDD), `%util` (saturation), `avgqu-sz` (queue depth), `rrqm/s` + `wrqm/s` (block layer merge rate).

```bash
# Focus on a single device
iostat -x -d nvme0n1 1
```

```bash
# Watch disk saturation live
watch -n1 "iostat -xd nvme0n1 1 1 | tail -2"
```

---

## Syscall Profiling

```bash
# Count and time all syscalls for a command
strace -c cat /large/file
```

```bash
# Attach to a running Postgres process — trace only I/O syscalls
strace -p $(pgrep -n postgres) -c -e trace=read,write,fsync
```

```bash
# Trace with timestamps — identify slow individual calls
strace -T -e trace=read,write,fsync -p $PID 2>&1 | head -50
```

---

## Performance Monitoring with `perf`

```bash
# Count context switches and cache misses for a specific process
perf stat -e context-switches,cache-misses,cpu-cycles -p $(pidof postgres) -- sleep 10
```

```bash
# System-wide context switch recording + flame graph
perf record -e context-switches -ag -- sleep 5
perf report
```

```bash
# Count block I/O events system-wide (requires root)
perf stat -e block:block_rq_issue -a -- sleep 5
```

---

## Inode & Filesystem Usage

```bash
# Show inode usage per mounted filesystem — critical for small file diagnosis
df -i
```

```bash
# Find directories with the most files (inode consumers)
find / -xdev -printf '%h\n' 2>/dev/null | sort | uniq -c | sort -rn | head -20
```

```bash
# Create ext4 with custom inode count (must be done at format time)
mkfs.ext4 -N 5000000 /dev/sdX
```

---

## Page Cache & Memory Diagnostics

```bash
# Page cache size, dirty bytes, and writeback in progress
cat /proc/meminfo | grep -E "Cached|Dirty|Writeback"
```

```bash
# Force flush all dirty pages to disk (use with care in production)
sync && echo 3 | sudo tee /proc/sys/vm/drop_caches
```

```bash
# Show per-file page cache residency (install vmtouch)
vmtouch /data/postgres/base/16384/1259
```

---

## I/O Scheduler Tuning

```bash
# Check current scheduler for all block devices
cat /sys/block/*/queue/scheduler
```

```bash
# Set to none for NVMe (remove software reordering overhead)
echo none | sudo tee /sys/block/nvme0n1/queue/scheduler
```

```bash
# Increase block layer queue depth for NVMe
echo 1024 | sudo tee /sys/block/nvme0n1/queue/nr_requests
```

---

## Dirty Page Writeback Tuning

```bash
# View current settings
sysctl vm.dirty_background_ratio vm.dirty_ratio
```

```bash
# Tune for database / streaming workloads (prevents I/O cliff)
sudo sysctl -w vm.dirty_background_ratio=5
sudo sysctl -w vm.dirty_ratio=10
```

```bash
# Make permanent across reboots
echo "vm.dirty_background_ratio=5" | sudo tee -a /etc/sysctl.conf
echo "vm.dirty_ratio=10"           | sudo tee -a /etc/sysctl.conf
```

---

## Direct I/O & Alignment Verification

```bash
# Check filesystem logical block size (O_DIRECT alignment requirement)
blockdev --getbsz /dev/nvme0n1
```

```bash
# Verify O_DIRECT works on a filesystem
dd if=/dev/zero of=/tmp/test bs=4096 count=1 oflag=direct
```

See `./code/alignment_example.c` for a full `posix_memalign` implementation with EINVAL demonstration.

---

## `io_uring` Benchmarking

```bash
# Benchmark with traditional psync (read syscall per I/O)
fio --name=psync_test --filename=/tmp/randfile --rw=randread \
    --bs=4k --ioengine=psync --iodepth=1 --runtime=10 --direct=1
```

```bash
# Benchmark with io_uring SQPOLL (zero syscalls)
fio --name=uring_test --filename=/tmp/randfile --rw=randread \
    --bs=4k --ioengine=io_uring --sqthread_poll=1 --runtime=10 --direct=1
```

```bash
# Check kernel supports io_uring (requires >= 5.1)
uname -r
grep CONFIG_IO_URING /boot/config-$(uname -r)
```

---

## Cgroup v2 I/O Throttling

```bash
# Verify cgroup v2 is active (unified hierarchy)
mount | grep cgroup2
```

```bash
# Get device major:minor numbers
lsblk -o NAME,MAJ:MIN
```

```bash
# Create cgroup and set 10 MB/s read limit
sudo mkdir -p /sys/fs/cgroup/io/throttled
echo "8:0 rbps=10485760" | sudo tee /sys/fs/cgroup/io/throttled/io.max
echo $PID              | sudo tee /sys/fs/cgroup/io/throttled/cgroup.procs
```

```bash
# Monitor throttling in real time
cat /sys/fs/cgroup/io/throttled/io.stat
iostat -x 1
```

---

## NUMA Topology & Process Pinning

```bash
# Display full NUMA topology
numactl --hardware
```

```bash
# Check remote memory access for current process
numastat -p $$
```

```bash
# Pin a process to NUMA node 0 (CPU and memory)
numactl --cpunodebind=0 --membind=0 postgres -D /data/pgdata
```

```bash
# Interleave memory across all nodes (good for large in-memory datasets)
numactl --interleave=all redis-server /etc/redis.conf
```

```bash
# Identify NUMA-related memory pressure
numastat
```

For complete scripts and interactive examples, see `./notebooks/day-01-linux-basics.ipynb` and the `./code/` folder.
