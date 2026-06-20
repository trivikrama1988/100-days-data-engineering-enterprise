---
title: "Concurrency Commands"
phase: "phase-01-linux-databases-modeling"
day: 6
---

# Commands: Lock Monitoring & Isolation

## PostgreSQL

**1. Show active locks**

```sql
SELECT locktype, relation::regclass, mode, granted, pid
FROM pg_locks
WHERE NOT granted;
```

**2. Show blocking transactions**

```sql
SELECT pid, usename, query, state
FROM pg_stat_activity
WHERE wait_event_type = 'Lock';
```

**3. Set isolation level**

```sql
SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;
BEGIN;
-- commands
COMMIT;
```

**4. Force row lock**

```sql
BEGIN;
SELECT * FROM orders WHERE id = 1 FOR UPDATE;
-- update
COMMIT;
```

## MySQL / InnoDB

**1. Show current transaction isolation**

```sql
SELECT @@transaction_isolation;
```

**2. Show InnoDB locks**

```sql
SELECT * FROM information_schema.INNODB_LOCKS;
```

**3. Deadlock information**

```sql
SHOW ENGINE INNODB STATUS\G   -- look for "LATEST DETECTED DEADLOCK"
```

## SQL Server

**1. Show locks**

```sql
SELECT request_session_id, resource_type, resource_description
FROM sys.dm_tran_locks;
```

## Python: Monitor lock waits

```python
import psycopg2, time
conn = psycopg2.connect("dbname=test")
cur = conn.cursor()
cur.execute("SELECT pg_blocking_pids(%s)", (pid,))
```

## Diagnostic: Track long transactions

```sql
SELECT pid, now() - xact_start AS duration, query
FROM pg_stat_activity
WHERE state = 'idle in transaction';