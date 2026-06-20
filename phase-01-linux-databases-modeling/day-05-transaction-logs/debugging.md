---
title: "Debugging Transaction Log Issues"
phase: "phase-01-linux-databases-modeling"
day: 5
---

# Debugging: Log Full, Slow Recovery, Commit Hang

## Scenario 1: WAL Full / Log Space Exhausted

**Symptom**: `ERROR: could not extend file pg_wal/...: No space left on device`.

**Cause**: Checkpoint not recycling old WAL segments (replication lag, long-running transaction).

**Diagnostic**:

```sql
SELECT pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), '0/0')) AS total_wal;
SELECT * FROM pg_stat_replication;  -- replication lag
```

**Fix**: Increase `max_wal_size` or fix replication.

## Scenario 2: Slow Commit Due to fsync

**Symptom**: `COMMIT` takes >10ms even for empty transaction.

**Cause**: Disk sync performance poor (rotational disk, no battery‑backed cache).

**Diagnostic**: Use `pg_test_fsync` or `fio` to measure fsync latency.

**Fix**: Adjust `synchronous_commit = off` for less critical workloads, or upgrade to NVMe.

## Scenario 3: Long Recovery After Crash

**Symptom**: Database takes hours to start after crash.

**Cause**: `checkpoint_timeout` too high, so checkpoint lags far behind.

**Diagnostic**: See `pg_control_checkpoint()`.

**Fix**: Reduce `checkpoint_timeout` or `max_wal_size` to force more frequent checkpoints.

## Scenario 4: InnoDB Redo Log Write Contention

**Symptom**: `log file sync` wait events high.

**Cause**: Single log writer bottleneck.

**Diagnostic**:

```sql
SHOW ENGINE INNODB STATUS\G   -- look at "Log" section
```

**Fix**: Increase `innodb_log_file_size`, use multiple log files.

## Scenario 5: Group Commit Not Batching

**Symptom**: High number of commits but low throughput.

**Cause**: Too few concurrent transactions.

**Test**: Simulate 100 concurrent sessions and measure commits per second.

## Tools

- `pg_waldump` (PostgreSQL) – show human‑readable WAL records.
- `mysqlbinlog` (MySQL) – read binary log (used for replication, not redo).
- `innodb_log_group_home_dir` in MySQL config.