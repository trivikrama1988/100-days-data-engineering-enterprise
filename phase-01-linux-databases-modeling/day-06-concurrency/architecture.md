---
title: "Concurrency Models & Isolation – MVCC vs Locking"
phase: "phase-01-linux-databases-modeling"
day: 6
difficulty: "advanced"
estimated_hours: 8
tags: [mvcc, locking, isolation, deadlock, postgresql, innodb]
---

# Architecture: Concurrency Control (MVCC vs 2PL)

Concurrency control manages simultaneous access to data. Two main families: **Multi‑Version Concurrency Control (MVCC)** (PostgreSQL, InnoDB, Oracle) and **Lock‑Based (Two‑Phase Locking)** (SQL Server default, older systems).

## 1. MVCC (PostgreSQL, InnoDB, Oracle)

Writers do not block readers. Each query sees a **snapshot** of the database at a point in time. When a row is updated, a new version is created; old versions remain for readers.

**Advantages**:
- High concurrency, read‑heavy workloads.
- No readers waiting for writers.

**Disadvantages**:
- Storage overhead (dead tuples).
- Transaction ID wraparound.

```mermaid
graph LR
    subgraph "Row versions"
        V1[xmin=100, xmax=200] --> V2[xmin=200, xmax=0]
    end
    TxA[Transaction 150] -.->|sees| V1
    TxB[Transaction 250] -.->|sees| V2
```

## 2. Lock‑Based (Two‑Phase Locking)

Transactions acquire locks (shared/read, exclusive/write) and hold them until commit. Readers may block writers and vice versa.

**Advantages**:
- No bloat, no vacuum.
- Predictable resource usage.

**Disadvantages**:
- Lower concurrency.
- Deadlocks more common.

```mermaid
sequenceDiagram
    Tx1->>DB: LOCK TABLE (exclusive)
    Tx2->>DB: SELECT ... (wait)
    Tx1->>DB: COMMIT (release lock)
    Tx2->>DB: SELECT (now succeeds)
```

## 3. Isolation Levels

| Level | Dirty Read | Non‑Repeatable Read | Phantom | Implementation |
|-------|------------|---------------------|---------|----------------|
| Read Uncommitted | possible | possible | possible | Not used |
| Read Committed (default in PostgreSQL, Oracle) | not possible | possible | possible | Snapshot per statement |
| Repeatable Read (default InnoDB, PostgreSQL RR) | not possible | not possible | not possible (PostgreSQL), possible (InnoDB) | Snapshot at first read |
| Serializable | not possible | not possible | not possible | Pessimistic locking or SSI |

**PostgreSQL `REPEATABLE READ`** prevents phantoms using snapshot isolation. **InnoDB `REPEATABLE READ`** prevents phantoms via gap locks (locking).

## 4. Deadlocks

MVCC reduces but does not eliminate deadlocks. Example: two transactions each update two rows in opposite order.

**PostgreSQL** detects deadlock and aborts one transaction. **InnoDB** also detects and rolls back the transaction with the fewest undo rows.

## 5. Write Skew in Snapshot Isolation

Under snapshot isolation (PostgreSQL `REPEATABLE READ`), two concurrent transactions can each read a condition and then update a different row, violating a constraint. Example: two doctors on call; each checks that at least one will be on call before taking themselves off – both succeed, leaving zero doctors.

**Solution**: Use `SERIALIZABLE` isolation (Serializable Snapshot Isolation in PostgreSQL).