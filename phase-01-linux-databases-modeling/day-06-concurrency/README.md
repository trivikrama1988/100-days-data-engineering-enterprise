---
title: "Concurrency Models & Isolation – MVCC vs Locking"
phase: "phase-01-linux-databases-modeling"
day: 6
difficulty: "advanced"
estimated_hours: 8
tags: [mvcc, locking, isolation, deadlock, postgresql, innodb]
---

# Day 6: Concurrency Models & Isolation (MVCC vs 2PL)

Databases must allow many users to read and write simultaneously without corrupting data. Two main families have emerged: **Multi‑Version Concurrency Control (MVCC)** and **Two‑Phase Locking (2PL)**. This module dissects the physics of visibility, lock waits, and isolation anomalies.

## 1. MVCC (PostgreSQL, InnoDB, Oracle)

Writers do not block readers. Each query sees a **snapshot** of the database at a point in time. When a row is updated, a new version is created; old versions remain for readers.

**PostgreSQL visibility** (tuple header contains `xmin`, `xmax`):

- A row is visible if:
  - `xmin` is committed AND `xmin` < snapshot's `xmin`
  - AND (`xmax` = 0 OR `xmax` not committed OR `xmax` >= snapshot's `xmin`)

**Advantages**:
- High concurrency, read‑heavy workloads.
- No readers waiting for writers.

**Disadvantages**:
- Storage overhead (dead tuples).
- Transaction ID wraparound (need freeze).

## 2. Lock‑Based (Two‑Phase Locking – SQL Server default, older systems)

Transactions acquire locks (shared/read, exclusive/write) and hold them until commit. Readers may block writers and vice versa.

**Advantages**:
- No bloat, no vacuum.
- Predictable resource usage.

**Disadvantages**:
- Lower concurrency.
- Deadlocks more common.

## 3. Isolation Levels

| Level | Dirty Read | Non‑Repeatable Read | Phantom | Implementation |
|-------|------------|---------------------|---------|----------------|
| Read Uncommitted | possible | possible | possible | Not used |
| Read Committed (default PostgreSQL, Oracle) | not possible | possible | possible | Snapshot per statement |
| Repeatable Read (default InnoDB, PostgreSQL RR) | not possible | not possible | not possible (PostgreSQL), possible (InnoDB) | Snapshot at first read |
| Serializable | not possible | not possible | not possible | Pessimistic locking or SSI |

**PostgreSQL `REPEATABLE READ`** prevents phantoms using snapshot isolation. **InnoDB `REPEATABLE READ`** prevents phantoms via gap locks (locking).

## 4. Deadlocks

MVCC reduces but does not eliminate deadlocks. Example: two transactions each update two rows in opposite order.

**PostgreSQL** detects deadlock and aborts one transaction (logs with `log_lock_waits = on`). **InnoDB** also detects and rolls back the transaction with the fewest undo rows.

## 5. Write Skew in Snapshot Isolation

Under snapshot isolation (PostgreSQL `REPEATABLE READ`), two concurrent transactions can each read a condition and then update a different row, violating a constraint.

Example: Two doctors on call; each checks that at least one will be on call before taking themselves off – both succeed, leaving zero doctors.

**Solution**: Use `SERIALIZABLE` isolation (Serializable Snapshot Isolation in PostgreSQL) or add explicit locks (`FOR UPDATE`).

## 6. Monitoring Locks

```sql
-- PostgreSQL: blocked queries
SELECT pid, usename, query, state, wait_event_type
FROM pg_stat_activity WHERE wait_event_type = 'Lock';

-- InnoDB: current locks
SELECT * FROM information_schema.INNODB_LOCKS;
```

## 7. Long Transactions and Bloat

In MVCC databases, long‑running transactions prevent vacuum from cleaning dead tuples, causing bloat.

```sql
-- Find idle in transaction
SELECT pid, now() - xact_start AS duration, query
FROM pg_stat_activity WHERE state = 'idle in transaction';
```

## 8. Architectural Assessment

1. You are building a ride‑hailing application where drivers update their location every second, and customers query nearby drivers. Under MVCC, would you use `READ COMMITTED` or `REPEATABLE READ`? Explain the trade‑off between consistency and write amplification.

2. A financial reconciliation job runs for 2 hours and reports “deadlock detected”. The job updates millions of rows in a deterministic order (by primary key). Why does a deadlock still occur? How would you redesign the job to be deadlock‑free?

---

*End of Day 6 module. MVCC gives high concurrency but shifts complexity to vacuum and transaction ID management. Understand the trade‑offs before choosing isolation levels.*