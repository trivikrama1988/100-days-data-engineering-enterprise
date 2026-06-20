---
title: "Transaction Log Commands"
phase: "phase-01-linux-databases-modeling"
day: 5
---

# Commands: Inspecting Transaction Logs

## PostgreSQL

**1. Current WAL location**

```sql
SELECT pg_current_wal_lsn();
```

**2. Show WAL file names**

```sql
SELECT name FROM pg_ls_waldir() LIMIT 10;
```

**3. Force checkpoint**

```sql
CHECKPOINT;
```

**4. Show last checkpoint time**

```sql
SELECT checkpoint_time, redo_lsn FROM pg_control_checkpoint();
```

**5. Monitor recovery progress**

```sql
SELECT * FROM pg_stat_progress_recovery;  -- during recovery
```

**6. Change synchronous commit mode**

```sql
SET synchronous_commit = OFF;
ALTER SYSTEM SET synchronous_commit = 'local';
```

## MySQL / InnoDB

**1. Show redo log file size**

```sql
SHOW VARIABLES LIKE 'innodb_log_file_size';
```

**2. Show flush behavior**

```sql
SHOW VARIABLES LIKE 'innodb_flush_log_at_trx_commit';
```

**3. Force redo log flush (checkpoint)**

```sql
SET GLOBAL innodb_log_checkpoint_now = ON;
```

**4. View InnoDB status (contains recovery info)**

```sql
SHOW ENGINE INNODB STATUS\G
```

## Oracle

**1. Switch redo log**

```sql
ALTER SYSTEM SWITCH LOGFILE;
```

**2. Force checkpoint**

```sql
ALTER SYSTEM CHECKPOINT;
```

## SQL Server

**1. Show transaction log size**

```sql
DBCC SQLPERF(LOGSPACE);
```

**2. Shrink log (after truncation)**

```sql
DBCC SHRINKFILE (logfile, 10);
```

## Python: Simulate group commit

```python
import psycopg2, time
conn = psycopg2.connect("dbname=test")
cur = conn.cursor()
start = time.time()
for i in range(1000):
    cur.execute("INSERT INTO test VALUES (%s)", (i,))
    conn.commit()  # individual commits
print("Time with sync commit:", time.time()-start)
# vs with async commit: SET synchronous_commit = OFF
```

## Diagnostic: Check log flush latency

```bash
# PostgreSQL: use pg_test_fsync
pg_test_fsync
