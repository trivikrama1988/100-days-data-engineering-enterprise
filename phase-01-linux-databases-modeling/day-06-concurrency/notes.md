---
title: "Concurrency Notes"
phase: "phase-01-linux-databases-modeling"
day: 6
---

# Key Concepts

- **MVCC**: Snapshot isolation, no read locks.
- **Locking**: 2PL, explicit locks (`SELECT ... FOR UPDATE`).
- **Transaction ID wraparound** (PostgreSQL): 32‑bit TXID, need vacuum freeze.
- **Serializable Snapshot Isolation (SSI)** in PostgreSQL: prevents write skew.

## PostgreSQL Visibility Rules

Row is visible if:
- `xmin` is committed AND `xmin` < snapshot's `xmin`
- AND (`xmax` = 0 OR `xmax` not committed OR `xmax` >= snapshot's `xmin`)

## InnoDB Gap Locks

To prevent phantoms in `REPEATABLE READ`, InnoDB uses gap locks on index ranges. This can cause deadlocks under high concurrency.

## Detect Deadlocks

PostgreSQL: `log_lock_waits = on`. InnoDB: `SHOW ENGINE INNODB STATUS` shows last deadlock.

## Python: Demonstrate Write Skew

```python
import psycopg2
conn1 = psycopg2.connect("dbname=test")
conn2 = psycopg2.connect("dbname=test")
conn1.set_isolation_level(psycopg2.extensions.ISOLATION_LEVEL_REPEATABLE_READ)
conn2.set_isolation_level(psycopg2.extensions.ISOLATION_LEVEL_REPEATABLE_READ)
# ... two transactions reading then updating
```

## Things to remember

- Use `FOR UPDATE` to explicitly lock rows in MVCC.
- Monitor `pg_locks` and `performance_schema.metadata_locks`.
- Long transactions block vacuum (PostgreSQL).
- InnoDB auto‑increment lock is a table lock under certain settings.