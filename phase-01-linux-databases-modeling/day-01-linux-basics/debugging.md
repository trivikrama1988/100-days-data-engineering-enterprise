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

# Debugging Workflow: Linux I/O

## Scenario 1: "No space left on device" — disk has free space

**Level:** Amateur

**Diagnosis:** Run `df -h`. If space is available, run `df -i`. If `IUse%` = 100%, you have exhausted the inode table — the classic small-file problem.

**Fix:**
```bash
# Identify the directory with the most files
find / -xdev -printf '%h\n' 2>/dev/null | sort | uniq -c | sort -rn | head -20

# Delete unnecessary small files (use extreme caution)
find /tmp -type f -size -1k -delete
```

For permanent resolution: reformat with a higher inode count (`mkfs.ext4 -N 5000000`), implement periodic compaction jobs, use object storage for high-file-count workloads, or migrate small-state tracking to HBase / Cassandra.

**Dataset to reproduce:** Use `./datasets/small_file_test.json` (10,000 small records) to stress inodes. See `./solutions/assignment-03-inode-exhaustion.md` for the full reproduction script.

---

## Scenario 2: High `%wa` in `top` — CPU sits idle waiting for disk

**Level:** Amateur

**Diagnosis:** `top` or `htop` shows `%wa` > 10%. CPU is stalled waiting for I/O to complete rather than executing application logic.

**Tool:** `iostat -x 1` — identify the device with high `await` (>10ms SSD, >20ms HDD). High `avgqu-sz` means the device's internal queue is full.

**Fix:**
- Add an index if this is a database full-table scan.
- Optimise buffer sizes — ensure application uses large reads (64KB+).
- Check `readahead_kb`: `blockdev --getra /dev/nvme0n1` — increase for sequential workloads.
- For cloud EBS: provision higher IOPS (`gp3` base = 3,000 IOPS, max = 16,000).
- For chronic saturation: migrate to local NVMe Instance Store.

---

## Scenario 3: "Too many open files"

**Level:** Advanced

**Diagnosis:** Application crashes with FD errors. Check scope:

```bash
lsof | wc -l                        # total system open FDs
ls /proc/$PID/fd | wc -l            # FDs for one process
ulimit -n                           # per-process soft limit
cat /proc/sys/fs/file-max           # system-wide hard limit
```

**Fix:** Audit code for file descriptor leaks (missing `with` in Python, no `close()` in C, unclosed Spark contexts). Increase limits:

```bash
ulimit -n 65536                     # current session
echo "* soft nofile 65536" >> /etc/security/limits.conf
echo "fs.file-max = 1000000" | sudo tee -a /etc/sysctl.conf
```

---

## Scenario 4: Unexpected high latency despite low `%util`

**Level:** Advanced

**Diagnosis:** `iostat -x 1` shows low `%util` but `await` > 50ms. Two likely causes:

1. **Network-attached storage** (EBS, NFS, SAN) — service time is dominated by network RTT, not device utilisation.
2. **Misaligned `O_DIRECT` buffer** — kernel silently falls back to a read-modify-write cycle, adding 1–2ms per I/O.

**Fix for misalignment:** Check your buffer allocation — replace `malloc()` with `posix_memalign(&buf, 512, size)` and ensure write size is a multiple of the block size. See `./code/alignment_example.c`.

**Fix for EBS:** Switch from `gp2` to `gp3` with provisioned IOPS. For production database workloads: use `io2` Block Express (sub-1ms guaranteed). For lowest latency: use local NVMe Instance Store (ephemeral, requires application-level replication).

---

## Scenario 5: Periodic write freeze every few minutes (I/O cliff)

**Level:** Pro

**Diagnosis:** `iostat -x 1` shows periodic massive spikes in write `await`, then recovery. The application logs show bursts of multi-second write timeouts correlating with the spikes.

```bash
# Confirm dirty page accumulation
watch -n1 "cat /proc/meminfo | grep -E 'Dirty|Writeback'"
```

If `Dirty` climbs to 20% of RAM then suddenly drops, you are hitting `vm.dirty_ratio`.

**Fix:**
```bash
sudo sysctl -w vm.dirty_background_ratio=5
sudo sysctl -w vm.dirty_ratio=10
```

Make permanent in `/etc/sysctl.conf`. The lower ratio starts flushing earlier, keeping dirty pages under control and preventing the massive single-burst backlog that causes the cliff.

**Root cause:** On a 256 GB RAM server at 20% ratio, 51 GB of dirty data accumulates before the hard limit triggers. At 1 GB/s SSD write throughput, clearing the backlog takes 51 seconds during which all application writes stall.

---

## Scenario 6: NUMA cross-socket performance drop

**Level:** Pro

**Diagnosis:** Application performs well in testing (single-socket server) but degrades on production (dual-socket NUMA server). `perf stat` shows elevated `LLC-load-misses`.

```bash
numastat -p $PID        # shows other_node > 0
numactl --hardware      # confirms multi-node topology
```

**Fix:**
```bash
# Pin entirely to node 0
numactl --cpunodebind=0 --membind=0 /path/to/db-process

# Or interleave for large datasets
numactl --interleave=all /path/to/db-process
```

**Root cause:** The OS scheduler may run query threads on CPU 0 while `shared_buffers` was allocated on Node 1's memory. Every buffer access crosses the UPI interconnect, adding 30–50% memory latency and saturating the cross-socket bandwidth.

**Production nuance:** `vm.zone_reclaim_mode=1` makes the kernel prefer reclaiming from the local NUMA node before going remote. Helps for memory-intensive workloads but can cause stalls during reclaim — test carefully before applying in production.

---

## Scenario 7: Container I/O throttling not effective

**Level:** Pro

**Diagnosis:** A Kubernetes pod set with `io.max` limits is still saturating disk. Check cgroup version:

```bash
mount | grep cgroup2       # must return results for v2 to be active
cat /sys/fs/cgroup/io/<container>/io.stat    # check throttled bytes
```

If `throttled` bytes = 0, the limit is not being triggered — or cgroup v1 is active (does not support unified I/O throttling).

**Fix:** Enable cgroup v2 by adding `systemd.unified_cgroup_hierarchy=1` to the kernel command line and rebooting. Ensure you set *both* `rbps` (read bytes/sec) and `wiops` (write IOPS) — omitting one leaves that dimension unlimited:

```bash
echo "8:0 rbps=10485760 wiops=500" | sudo tee /sys/fs/cgroup/io/throttled/io.max
```

---

## Scenario 8: `io_uring` not working or higher overhead than expected

**Level:** Master

**Diagnosis:**
```bash
uname -r                                           # must be >= 5.1 for io_uring
grep CONFIG_IO_URING /boot/config-$(uname -r)      # must be y or m
strace -e io_uring_setup your_command              # check if app falls back to epoll
```

**Fix:**
- If kernel < 5.1: upgrade. `io_uring` is not backportable.
- If overhead is high: enable `SQPOLL` mode (`sqthread_poll=1` in fio, `IORING_SETUP_SQPOLL` in code) and set `sq_thread_idle` to keep the kernel thread alive between bursts.
- Monitor via debugfs:

```bash
sudo mount -t debugfs none /sys/kernel/debug
cat /sys/kernel/debug/io_uring/*
```

**Why JVM tools haven't adopted `io_uring` yet:** JVM I/O is mediated by the JVM's own I/O abstraction layer and NIO implementation. The JDK's `FileChannel` and `AsynchronousFileChannel` implementations map to `epoll` / `libaio` internally, not `io_uring`. Projects like Loom (Project Panama) and Netty's native transport layer are incrementally adding `io_uring` support, but shipping it in Spark or Kafka requires updating the JDK version pinned by the entire ecosystem — a slow process.
