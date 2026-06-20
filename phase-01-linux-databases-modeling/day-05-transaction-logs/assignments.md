---
title: "Transaction Log Assignments"
phase: "phase-01-linux-databases-modeling"
day: 5
---

# Assignments

## 1. Measure fsync Latency

Use `pg_test_fsync` or Python with `os.fsync` to measure latency. Compare HDD vs SSD vs tmpfs.

## 2. Simulate Crash Recovery

- Start PostgreSQL, insert many rows, force crash by `kill -9` (not recommended for production, but in lab). Restart and observe recovery logs. Check that all committed rows are present.

## 3. Tune Checkpoint Performance

Set `checkpoint_timeout = 10s` and `max_wal_size = 1GB`. Monitor `pg_stat_bgwriter` before/after a large insert. Explain how frequent checkpoints increase write load.

## 4. Group Commit Experiment

Write a Python script that spawns 10 threads, each doing 1000 commits. Measure total time with `synchronous_commit=on` and `=off`. Explain the difference.

## 5. InnoDB Redo Log Sizing

Calculate the required redo log size for a system doing 5000 transactions/sec with average log record size 2KB. Recommended total size should handle at least 1 hour of peak activity.

**Expected output**: A report with calculations and recommendations.