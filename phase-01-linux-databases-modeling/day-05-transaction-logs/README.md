---
title: "Transaction Logs & Crash Recovery – WAL, Redo, Undo"
phase: "phase-01-linux-databases-modeling"
day: 5
difficulty: "advanced"
estimated_hours: 8
tags: [wal, redo-log, crash-recovery, checkpoint, durability]
---

# Day 5: Transaction Logs & Crash Recovery

Durability (the D in ACID) requires that committed transactions survive power loss. All relational databases use a **write‑ahead log (WAL)** or **redo log** that records every change before the data page is written to disk. This module dissects the logging mechanics, the anatomy of a checkpoint, and how recovery works across different database engines.

## 1. Write‑Ahead Logging (WAL) Mechanics

The fundamental rule: **log before data**. When a transaction commits, the log is flushed to durable storage; the actual data pages may still be in the buffer pool. Upon crash, the database **replays** the log (redo) and rolls back uncommitted changes (undo).

Each log record contains:
- **LSN** (Log Sequence Number) – unique, increasing.
- **Transaction ID**.
- **Operation** (INSERT, UPDATE, DELETE).
- **Before image** (undo) and **after image** (redo) – some engines store only redo (PostgreSQL) or both (InnoDB).
- **Page ID** and offset.

## 2. Checkpoint

A checkpoint flushes all dirty pages (or at least records the oldest LSN) so that recovery doesn't need to replay the entire log. After checkpoint, old log segments can be recycled.

- **PostgreSQL**: `CHECKPOINT` command; background checkpoints every `checkpoint_timeout` (5 min) or when WAL size exceeds `max_wal_size`.
- **InnoDB**: `innodb_checkpoint` via `innodb_log_checkpoint_now`. Checkpoints occur every `innodb_log_checkpoint_frequency`.

## 3. Recovery Process

After crash, the database:

1. **Redo** phase: from last checkpoint LSN to end of log – reapplies all changes to ensure durability.
2. **Undo** phase: rolls back transactions that were not committed (using undo log or transaction table).

**PostgreSQL**: uses `pg_control` file to find last checkpoint. Replays WAL, then aborts in‑progress transactions using `pg_xact`.

**InnoDB**: uses redo log (ib_logfile) and undo tablespaces.

## 4. Different Implementations

| Database | Log type | Undo location | Checkpoint |
|----------|----------|---------------|------------|
| PostgreSQL | WAL (redo only) | Transaction status in pg_xact + hints in tuples | `CHECKPOINT` |
| InnoDB | Redo log + separate undo log | Rollback segments in system tablespace | Fuzzy checkpoint |
| Oracle | Redo log + undo tablespace | Undo segments | System change number (SCN) |
| SQL Server | Transaction log (redo+undo) | Inside transaction log | Checkpoint LSN |

## 5. Log Flush Configuration

- `synchronous_commit` (PostgreSQL): `on` forces flush on commit. `off` allows async (risk of loss).
- `innodb_flush_log_at_trx_commit`: `1` (flush at commit), `2` (write to OS cache, flush every second), `0` (write every second).

**Performance trade‑off**: Full durability costs ~200µs per commit (fsync). Batching commits (group commit) reduces overhead.

## 6. Crash Recovery Testing

Simulate a crash by killing the database process. On restart, it will enter recovery. Monitor `pg_stat_progress_recovery` (PostgreSQL) or `SHOW ENGINE INNODB STATUS`.

```bash
# PostgreSQL: force checkpoint and crash
CHECKPOINT;
pg_ctl stop -m immediate
pg_ctl start
# Check logs for "redo starting at ..."
```

## 7. Monitoring Log Pressure

```sql
-- PostgreSQL: WAL size
SELECT pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), '0/0')) AS wal_size;

-- InnoDB: log file usage
SHOW ENGINE INNODB STATUS\G  -- look for "Log sequence number"