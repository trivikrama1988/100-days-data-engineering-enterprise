---
title: "Storage Diagnostics Commands"
phase: "phase-01-linux-databases-modeling"
day: 3
difficulty: advanced
estimated_hours: 8
version: 2026.1
tags:
  - commands
  - diagnostics
prerequisites:
  - day-01-linux-basics, day-02-linux-internals
last_updated: 2026-05-31T14:45:00Z
---

# Commands for Physical Storage Analysis

## PostgreSQL

```sql
-- Get the file path of a table
SELECT pg_relation_filepath('mytable');

-- View page header using pageinspect
CREATE EXTENSION pageinspect;
SELECT * FROM page_header(get_raw_page('mytable', 0));

-- View individual row items in a page
SELECT * FROM heap_page_items(get_raw_page('mytable', 0));

-- Show table bloat estimate
SELECT schemaname, tablename, n_dead_tup, n_live_tup,
       round(100 * n_dead_tup / nullif(n_live_tup + n_dead_tup, 0), 2) AS dead_ratio
FROM pg_stat_user_tables;

-- Find fillfactor of a table
SELECT relname, reloptions FROM pg_class WHERE relname = 'mytable';
```

## MySQL / InnoDB

```sql
-- Show page size
SHOW VARIABLES LIKE 'innodb_page_size';

-- Show table physical size
SELECT table_name, data_length, index_length FROM information_schema.tables WHERE table_name = 'mytable';

-- Analyze table (updates stats, may show fragmentation)
ANALYZE TABLE mytable;

-- Check fragmentation
SELECT ENGINE, DATA_FREE FROM information_schema.tables WHERE table_name = 'mytable';
-- DATA_FREE is free bytes in last page (fragmentation indicator)
```

## Oracle

```sql
-- Show block size
SHOW PARAMETER db_block_size;

-- Analyze table to compute row chaining
ANALYZE TABLE mytable LIST CHAINED ROWS;

-- Display chained rows (needs a CHAINED_ROWS table)
SELECT * FROM CHAINED_ROWS WHERE TABLE_NAME = 'MYTABLE';
```

## Linux / Filesystem

```bash
# View block size of a filesystem
stat -f /path/to/directory | grep "Block size"

# Check I/O alignment of a process
strace -e pread64,pwrite64 -p $PID

# Hexdump a raw database file
hexdump -C /var/lib/pgsql/data/base/16385/12345 | less

# Check sector size of a disk
sudo fdisk -l /dev/sda | grep "Sector size"
```

## Python – Structure Padding

```python
import struct
from collections import namedtuple

# Define a row with mixed types
Row = namedtuple('Row', ['flag', 'bigint', 'small_flag', 'int32', 'double'])
# Bad order
bad = struct.calcsize('? q ? i d')
print(f"Bad order size: {bad}")

# Good order
good = struct.calcsize('q d i ? ?')
print(f"Good order size: {good}")
```

## Debugging Row Chaining

```bash
# PostgreSQL: use pageinspect and look for ctid chain
SELECT * FROM heap_page_items(get_raw_page('large_text_table', 0))
WHERE t_ctid != ctid;  # rows that are forwarded
```

## Performance Testing

```bash
# Simulate random reads with fio to measure page I/O
fio --name=randread --rw=randread --bs=8k --size=1G --numjobs=4 --runtime=60