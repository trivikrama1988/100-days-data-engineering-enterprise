---
title: "Storage Engine Commands"
phase: "phase-01-linux-databases-modeling"
day: 4
difficulty: advanced
estimated_hours: 8
version: 2026.1
tags:
  - commands
  - storage-engine
prerequisites:
  - day-03-storage
last_updated: 2026-05-31T17:20:00Z
---

# Commands to Inspect and Tune Storage Engines

This is a reference of commands (SQL, shell, Python) that you will use to understand and modify storage engine behaviour.

---

## PostgreSQL (Heap)

### 1. View Physical File Location

```sql
SELECT pg_relation_filepath('mytable');
-- Returns something like: base/16385/12345
```

### 2. View Table and Index Size

```sql
SELECT pg_size_pretty(pg_total_relation_size('mytable')) AS total;
SELECT pg_size_pretty(pg_relation_size('mytable')) AS table_only;
SELECT pg_size_pretty(pg_indexes_size('mytable')) AS indexes;
```

### 3. Show Free Space Map (FSM) Content (requires `pg_freespacemap` extension)

```sql
CREATE EXTENSION pg_freespacemap;
SELECT * FROM pg_freespace('mytable') LIMIT 10;
```

### 4. Show Visibility Map

```sql
CREATE EXTENSION pg_visibility;
SELECT * FROM pg_visibility_map('mytable') LIMIT 10;
```

### 5. Heap Page Inspection

```sql
CREATE EXTENSION pageinspect;
SELECT * FROM page_header(get_raw_page('mytable', 0));
SELECT * FROM heap_page_items(get_raw_page('mytable', 0));
```

### 6. Show Fillfactor

```sql
SELECT relname, reloptions FROM pg_class WHERE relname = 'mytable';
```

### 7. Change Fillfactor

```sql
ALTER TABLE mytable SET (fillfactor = 70);
```

### 8. Force a Cluster (reorder table physically)

```sql
CLUSTER mytable USING mytable_pkey;
-- This locks the table and rewrites it in index order.
```

### 9. Monitor HOT Updates

```sql
SELECT relname, n_tup_upd, n_tup_hot_upd
FROM pg_stat_user_tables
WHERE relname = 'mytable';
```

### 10. Vacuum to Update Visibility Map

```sql
VACUUM VERBOSE mytable;
```

---

## MySQL InnoDB (Clustered)

### 1. Show Storage Engine

```sql
SELECT TABLE_NAME, ENGINE FROM information_schema.TABLES WHERE TABLE_NAME = 'mytable';
```

### 2. Change Engine (beware: rewrites table)

```sql
ALTER TABLE mytable ENGINE = InnoDB;
```

### 3. Show Row Format

```sql
SHOW TABLE STATUS LIKE 'mytable'\G
-- Look for `Row_format` field.
```

### 4. Change Row Format

```sql
ALTER TABLE mytable ROW_FORMAT = DYNAMIC;
```

### 5. Show Index Cardinality and Size

```sql
SHOW INDEX FROM mytable;
```

### 6. Show Fragmentation (free bytes)

```sql
SELECT ENGINE, DATA_FREE FROM information_schema.TABLES WHERE TABLE_NAME = 'mytable';
-- DATA_FREE is free space in the last page (fragmentation indicator)
```

### 7. Optimize Table (rebuild to defragment)

```sql
OPTIMIZE TABLE mytable;
```

### 8. Show InnoDB Page Size

```sql
SHOW VARIABLES LIKE 'innodb_page_size';
```

### 9. Show Primary Key Size from InnoDB stats

```sql
SELECT index_name, stat_value * @@innodb_page_size / 1024 / 1024 AS size_mb
FROM mysql.innodb_index_stats
WHERE table_name = 'mytable' AND index_name = 'PRIMARY';
```

---

## Python Scripts

### 1. Simulate Insert Performance

```python
import psycopg2
import time
import uuid

conn = psycopg2.connect("dbname=test user=postgres")
cur = conn.cursor()

cur.execute("CREATE TABLE test_heap (id UUID PRIMARY KEY, data TEXT)")
start = time.time()
for i in range(100000):
    cur.execute("INSERT INTO test_heap VALUES (%s, %s)", (str(uuid.uuid4()), "x"*100))
conn.commit()
print(f"Time: {time.time()-start:.2f}s")
```

### 2. Check Table Bloat

```python
cur.execute("""
    SELECT pg_size_pretty(pg_total_relation_size('test_heap')) AS total,
           pg_stat_get_live_tuples('test_heap'::regclass) AS live,
           pg_stat_get_dead_tuples('test_heap'::regclass) AS dead
""")
print(cur.fetchone())
```

---

## Bash / Linux

### 1. Find Table File and Check Its Size

```bash
sudo -u postgres psql -d test -c "SELECT pg_relation_filepath('test_heap');"
# Output: base/16385/16394
ls -lh /var/lib/postgresql/14/main/base/16385/16394
```

### 2. Hexdump a Page

```bash
hexdump -C /var/lib/postgresql/14/main/base/16385/16394 | head -40
```

### 3. Monitor I/O of PostgreSQL Process

```bash
sudo iotop -p $(pgrep -n postgres)