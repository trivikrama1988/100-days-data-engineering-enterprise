---
title: "Debugging Concurrency Issues"
phase: "phase-01-linux-databases-modeling"
day: 6
---

# Debugging: Deadlocks, Blocking, Write Skew

## Scenario 1: Deadlock

**Symptom**: Transaction aborted with "deadlock detected".

**Cause**: Two transactions holding locks needed by each other.

**Diagnostic**: PostgreSQL logs deadlock details (set `log_lock_waits = on`).

**Fix**: Retry transaction in application code.

## Scenario 2: Write Skew (Snapshot Isolation)

**Symptom**: Business constraint violated (e.g., at least one row in set is true, but becomes false).

**Cause**: Two concurrent transactions under `REPEATABLE READ` each read a condition and update based on that stale read.

**Fix**: Use `SERIALIZABLE` isolation.

## Scenario 3: Blocker Holding Locks

**Symptom**: Query hangs.

**Find blocker**:

```sql
SELECT blocked_locks.pid AS blocked_pid,
       blocking_locks.pid AS blocking_pid
FROM pg_locks blocked_locks
JOIN pg_locks blocking_locks ON blocked_locks.locktype = blocking_locks.locktype
WHERE NOT blocked_locks.granted;
```

**Fix**:

```sql
SELECT pg_terminate_backend(blocking_pid);
```

## Scenario 4: Idle in Transaction

**Symptom**: Autovacuum cannot clean dead tuples.

**Find**:

```sql
SELECT pid, now() - xact_start AS idle_time
FROM pg_stat_activity
WHERE state = 'idle in transaction';
```

**Fix**: Terminate or fix application code to commit/rollback.

## Scenario 5: InnoDB Gap Lock Contention

**Symptom**: Many `INSERT` statements waiting.

**Cause**: Gap locks in `REPEATABLE READ` for range scans.

**Fix**: Use `READ COMMITTED` isolation.

## Tools

- `pg_stat_activity` (PostgreSQL)
- `performance_schema` (MySQL)
- `sys.dm_tran_locks` (SQL Server)