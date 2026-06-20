---
title: "Transaction Log Notes"
phase: "phase-01-linux-databases-modeling"
day: 5
---

# Key Concepts

| Term | Meaning |
|------|---------|
| WAL | Write‑Ahead Log – records changes before data pages are written. |
| LSN | Log Sequence Number – unique identifier, used for checkpoint and recovery. |
| Redo | Reapply logged changes to ensure committed transactions are durable. |
| Undo | Reverse changes of uncommitted transactions after crash. |
| Checkpoint | Point in log where all data pages up to that LSN are on disk. |
| Group commit | Batch multiple commit requests into one fsync to reduce overhead. |
| fsync | Force log buffer to disk – the actual durability barrier. |

## PostgreSQL WAL files

- Located in `pg_wal/` (formerly `pg_xlog`). Each segment 16MB.
- `wal_level`: minimal, replica, logical.
- `max_wal_senders`: for replication.

## InnoDB Redo Log

- Located in `ib_logfile0`, `ib_logfile1` – circular.
- Size controlled by `innodb_log_file_size` (total). Larger size helps with checkpoint spikes.
- `innodb_flush_log_at_trx_commit = 1` is full durability.

## Oracle Redo

- Groups of redo log files. Archived log for recovery.
- `LGWR` writes redo.

## SQL Server Transaction Log

- `*.ldf` file. `VLF` (Virtual Log Files) inside.
- Truncation occurs after checkpoint.

## Recovery Time Objective (RTO)

- More frequent checkpoints → faster recovery but higher overhead.
- Larger log → longer recovery but lower checkpoint frequency.

## Python snippet: Monitor WAL size (PostgreSQL)

```python
import psycopg2
conn = psycopg2.connect("dbname=postgres")
cur = conn.cursor()
cur.execute("SELECT pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), '0/0')) AS wal_size")
print(cur.fetchone())
```

## Things to remember

-  Never disable `fsync` in production (data corruption).
-  Group commit is automatically used in high concurrency.
-  `synchronous_commit = remote_apply` is for synchronous replication.
-  InnoDB crash recovery can be observed via `innodb_force_recovery` (dangerous).