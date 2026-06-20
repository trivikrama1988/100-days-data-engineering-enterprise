---
title: "Optimizer Commands"
phase: "phase-01-linux-databases-modeling"
day: 7
---

# Commands: EXPLAIN, ANALYZE, Statistics

## PostgreSQL

**1. Show table statistics**

```sql
SELECT tablename, n_live_tup, n_dead_tup, last_analyze
FROM pg_stat_user_tables;
```

**2. Increase statistics target for a column**

```sql
ALTER TABLE orders ALTER COLUMN amount SET STATISTICS 500;
ANALYZE orders;
```

**3. View column statistics**

```sql
SELECT attname, n_distinct, most_common_vals, correlation
FROM pg_stats WHERE tablename = 'orders';
```

**4. Get execution plan**

```sql
EXPLAIN (ANALYZE, BUFFERS, TIMING) SELECT * FROM orders WHERE id = 123;
```

**5. Force index scan**

```sql
SET enable_seqscan = OFF;
```

## MySQL

**1. Analyze table**

```sql
ANALYZE TABLE orders;
```

**2. Show optimizer trace**

```sql
SET OPTIMIZER_TRACE="enabled=on";
SELECT *; -- your query
SELECT * FROM information_schema.OPTIMIZER_TRACE;
```

## Oracle

**1. Gather statistics**

```sql
EXEC DBMS_STATS.GATHER_TABLE_STATS('SCHEMA', 'ORDERS');
```

## Python: Plot cost estimates

```python
import psycopg2
cur.execute("EXPLAIN (FORMAT JSON) SELECT * FROM orders WHERE amount > 1000")
plan = cur.fetchone()[0]
# parse JSON and extract cost
```

## Diagnostic: Find missing ANALYZE

```sql
SELECT schemaname, tablename, last_analyze, last_autoanalyze
FROM pg_stat_user_tables
WHERE last_analyze IS NULL;