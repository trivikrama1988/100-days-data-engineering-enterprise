---
title: "Transaction Logs & Crash Recovery – WAL, Redo, Undo"
phase: "phase-01-linux-databases-modeling"
day: 5
difficulty: "advanced"
estimated_hours: 8
tags: [wal, redo-log, crash-recovery, checkpoint, durability]
---

# Architecture: Transaction Logs & Crash Recovery

Durability (the D in ACID) requires that committed transactions survive power loss. All relational databases use a **write‑ahead log** (WAL) or **redo log** that records every change before the data page is written to disk.

## 1. Write‑Ahead Logging (WAL) Mechanics

The fundamental rule: **log before data**. When a transaction commits, the log is flushed to durable storage; the actual data pages may still be in the buffer pool. Upon crash, the database **replays** the log (redo) and rolls back uncommitted changes (undo).

```mermaid
sequenceDiagram
    participant App as Application
    participant Buffer as Buffer Pool
    participant WAL as WAL / Redo Log
    participant Disk as Data Files

    App->>Buffer: Update page in memory
    App->>WAL: Write log record (Force at commit)
    WAL-->>Disk: Log buffer flushed (fsync)
    Note over Buffer: Page may stay dirty
    Buffer->>Disk: Background writer flushes pages later
```

## 2. Components of a Log Record

- **LSN** (Log Sequence Number) – unique, increasing.
- **Transaction ID**.
- **Operation** (INSERT, UPDATE, DELETE).
- **Before image** (undo) and **after image** (redo) – some engines store only redo (PostgreSQL) or both (InnoDB).
- **Page ID** and offset.

## 3. Checkpoint

A checkpoint flushes all dirty pages (or at least records the oldest LSN) so that recovery doesn't need to replay the entire log. After checkpoint, old log segments can be recycled.

**PostgreSQL**: `CHECKPOINT` command; background checkpoints happen every `checkpoint_timeout` (5 min) or when WAL size exceeds `max_wal_size`.

**InnoDB**: `innodb_checkpoint` via `innodb_log_checkpoint_now`. Checkpoints occur every `innodb_log_checkpoint_frequency`.

## 4. Recovery Process

After crash, the database:

1. **Redo** phase: from last checkpoint LSN to end of log – reapplies all changes to ensure durability.
2. **Undo** phase: rolls back transactions that were not committed (using undo log or transaction table).

**PostgreSQL**: uses `pg_control` file to find last checkpoint. Replays WAL, then aborts in‑progress transactions using `pg_xact`.

**InnoDB**: uses redo log (ib_logfile) and undo tablespaces.

## 5. Different Implementations

| Database | Log type | Undo location | Checkpoint |
|----------|----------|---------------|------------|
| PostgreSQL | WAL (redo only) | Transaction status in pg_xact + hints in tuples | `CHECKPOINT` |
| InnoDB | Redo log + separate undo log | Rollback segments in system tablespace | Fuzzy checkpoint |
| Oracle | Redo log + undo tablespace | Undo segments | System change number (SCN) |
| SQL Server | Transaction log (redo+undo) | Inside transaction log | Checkpoint LSN |

## 6. Log Flush Configuration

- `synchronous_commit` (PostgreSQL): `on` forces flush on commit. `off` allows async (risk of loss).
- `innodb_flush_log_at_trx_commit`: `1` (flush at commit), `2` (write to OS cache, flush every second), `0` (write every second).

**Performance trade‑off**: Full durability costs ~200µs per commit (fsync). Batching commits (group commit) reduces overhead.

```mermaid
graph LR
    A[Many concurrent transactions] -->|group commit| B[Single fsync] --> C[Durability]
```

## 7. Crash Recovery Testing

Simulate a crash by killing the database process. On restart, it will enter recovery. Monitor `pg_stat_progress_recovery` (PostgreSQL) or `SHOW ENGINE INNODB STATUS`.