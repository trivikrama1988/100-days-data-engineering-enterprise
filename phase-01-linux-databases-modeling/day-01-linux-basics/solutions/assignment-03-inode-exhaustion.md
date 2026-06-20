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

# Solution — Task 3: Inode Exhaustion

## Commands

```bash
dd if=/dev/zero of=/tmp/fs.img bs=1M count=100
mkfs.ext4 -N 1000 /tmp/fs.img
mkdir -p /tmp/mnt
sudo mount -o loop /tmp/fs.img /tmp/mnt
sudo chown $(whoami) /tmp/mnt
for i in $(seq 1 2000); do touch /tmp/mnt/file_$i; done
```

## Exact Error Message

```
touch: cannot touch '/tmp/mnt/file_1001': No space left on device
```

The error appears immediately after file 1,000 is created. Files 1,001–2,000 all fail.

## Verification

```bash
df -i /tmp/mnt
```
```
Filesystem     Inodes IUsed IFree IUse% Mounted on
/dev/loop0       1000  1000     0  100% /tmp/mnt
```

```bash
df -h /tmp/mnt
```
```
Filesystem      Size  Used Avail Use% Mounted on
/dev/loop0       93M  1.1M   86M   2% /tmp/mnt
```

IUse% = 100% while disk usage = 2%. This is the failure mode.

## Cleanup

```bash
sudo umount /tmp/mnt
rm /tmp/fs.img
```

## Why the System Behaved This Way

**Amateur lens:** The `-N 1000` flag during `mkfs.ext4` caps the inode table at exactly 1,000 entries. After touch creates 1,000 empty files — each consuming one inode — there are zero inode slots remaining. The kernel cannot assign a new inode for file_1001, so it returns `ENOSPC` ("No space left on device"), even though 91 MB of data blocks remain untouched.

**Advanced lens:** Inodes are allocated from a fixed-size inode table embedded in the filesystem at format time. ext4 normally calculates inode count as `total_blocks / bytes_per_inode_ratio` (default ratio = 16384 bytes, so approximately one inode per 16KB of disk space). For workloads with many tiny files, you must override this at format time — you cannot add inodes after formatting without reformatting the entire filesystem.

**Pro/Master lens:** This is precisely the failure mode that destroyed early Hadoop clusters at scale. HDFS does not use traditional filesystem inodes for individual records — the NameNode holds an in-memory representation of the namespace. But the underlying OS filesystems storing NameNode's edit logs, DataNode data blocks, and temporary processing files all suffer from inode exhaustion when Spark produces millions of small part files. The correct long-term mitigations: (1) use `spark.sql.shuffle.partitions` to control output file count, (2) run compaction jobs to coalesce small Parquet/ORC files post-write, (3) use object storage (S3/GCS) which has no inode concept — metadata is stored in the provider's internal distributed key-value store with effectively unlimited namespace capacity.
