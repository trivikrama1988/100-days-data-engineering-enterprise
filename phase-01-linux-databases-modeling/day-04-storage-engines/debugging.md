---
title: "Debugging Storage Engine Problems"
phase: "phase-01-linux-databases-modeling"
day: 4
difficulty: advanced
estimated_hours: 8
version: 2026.1
tags:
  - debugging
  - storage-engine
prerequisites:
  - day-03-storage
last_updated: 2026-05-31T17:30:00Z
---

# Debugging Common Storage Engine Issues

This document provides step‑by‑step troubleshooting for typical problems in heap and clustered tables.

---

## Scenario 1: PostgreSQL Table Bloat (Dead Tuples Not Removed)

**Symptom**: `SELECT count(*)` shows 1M rows, but the table file is 5GB (should be ~500MB). Queries are slower than before.

**Cause**:
- Autovacuum is not keeping up with dead tuple generation.
- Long‑running transactions block vacuum from cleaning.
- Fillfactor too high (100) causing many updates to move rows and leave dead tuples.

**Diagnosis**:

```sql
SELECT relname, n_live_tup, n_dead_tup,
       round(100 * n_dead_tup / nullif(n_live_tup + n_dead_tup, 0), 2) AS dead_pct
FROM pg_stat_user_tables WHERE relname = 'mytable';
-- If dead_pct > 10%, you have bloat.

-- Check when vacuum last ran
SELECT relname, last_vacuum, last_autovacuum FROM pg_stat_user_tables WHERE relname = 'mytable';
```

**Fix**:

```sql
-- Manual vacuum (does not shrink file, but frees space for reuse)
VACUUM VERBOSE mytable;

-- If dead ratio > 20%, consider VACUUM FULL (locks table)
VACUUM FULL mytable;

-- Or use pg_repack (online, no lock)
pg_repack -d mydb -t mytable
```

**Prevention**:
- Set `autovacuum_vacuum_scale_factor = 0.01` for large tables.
- Reduce `fillfactor` to 80 for frequently updated tables.

---

## Scenario 2: InnoDB Table Larger Than Expected (Fragmentation)

**Symptom**: `SELECT COUNT(*)` shows 10M rows, but the `.ibd` file is 2GB when it should be 500MB. Inserts are slow.

**Cause**:
- Random primary key causing many page splits.
- Many deletes without `OPTIMIZE TABLE`.

**Diagnosis**:

```sql
SELECT ENGINE, DATA_FREE FROM information_schema.TABLES WHERE TABLE_NAME = 'mytable';
-- DATA_FREE > 0 indicates free space at the end of the file (fragmentation).

-- Check the primary key type
SHOW INDEX FROM mytable;
```

**Fix**:

```sql
OPTIMIZE TABLE mytable;
-- This rebuilds the table and defragments it.
```

**Prevention**:
- Use `AUTO_INCREMENT` primary key instead of UUID if possible.
- Keep `innodb_fill_factor` at a reasonable level (default 100 is fine, but you can reduce for indexes).

---

## Scenario 3: HOT Updates Not Working (PostgreSQL)

**Symptom**: You see `n_tup_hot_upd` is 0 even though you are updating non‑indexed columns.

**Cause**:
- The table’s `fillfactor` is 100 (no free space left in pages).
- The updated row is the last row in the page and there is no space after it.
- The update changes an indexed column (HOT is not possible).

**Diagnosis**:

```sql
SELECT relname, n_tup_upd, n_tup_hot_upd, n_tup_hot_upd * 100.0 / n_tup_upd AS hot_pct
FROM pg_stat_user_tables;
-- If hot_pct is low, check fillfactor:

SELECT relname, reloptions FROM pg_class WHERE relname = 'mytable';
```

**Fix**:

```sql
ALTER TABLE mytable SET (fillfactor = 70);
-- Then re‑insert/update data to let pages use the new fillfactor.
```

---

## Scenario 4: Index‑Only Scan Not Used (PostgreSQL)

**Symptom**: `EXPLAIN` shows `Index Scan` with `Heap Fetches` > 0, not `Index Only Scan`.

**Cause**:
- Visibility map is not up to date (needs vacuum).
- The index does not cover all needed columns.

**Diagnosis**:

```sql
-- Check if visibility map exists
SELECT relname, pg_relation_size(relname || '_vm') AS vm_size FROM pg_class WHERE relname = 'mytable';
-- If vm_size is 0, visibility map is not used.

-- Check vacuum status
SELECT relname, last_vacuum, last_autovacuum FROM pg_stat_user_tables;
```

**Fix**:

```sql
VACUUM mytable;  -- updates visibility map
```

---

## Scenario 5: InnoDB Secondary Index Contains Whole Primary Key (Space Bloat)

**Symptom**: The secondary index is nearly as large as the table itself.

**Cause**: The primary key is large (e.g., UUID) and is included in every secondary index.

**Diagnosis**:

```sql
SELECT index_name, stat_value * @@innodb_page_size / 1024 / 1024 AS size_mb
FROM mysql.innodb_index_stats
WHERE table_name = 'mytable' AND stat_name = 'size';
```

**Fix**:
- Change primary key to a smaller integer surrogate key.
- Keep the UUID as a secondary column with a unique index.

---

## Scenario 6: Row Migration or Chaining (Both Engines)

**Symptom**: Accessing a row by its primary key takes much longer than expected. `EXPLAIN (ANALYZE, BUFFERS)` shows many I/O operations.

**Diagnosis (PostgreSQL)**:

```sql
CREATE EXTENSION pageinspect;
SELECT * FROM heap_page_items(get_raw_page('mytable', 0))
WHERE t_ctid != ctid;  -- rows with forwarding pointers
```

**Fix**: Rebuild table (`VACUUM FULL` or `CLUSTER`). Increase `fillfactor` to reserve space for updates.

---

## Tools Summary

| Tool | Purpose |
|------|---------|
| `pg_stat_user_tables` | PostgreSQL – live/dead tuple counts |
| `pageinspect` | PostgreSQL – raw page inspection |
| `pg_freespacemap` | PostgreSQL – free space per page |
| `information_schema.TABLES` | MySQL – DATA_FREE fragmentation |
| `mysql.innodb_index_stats` | MySQL – index sizes |
| `OPTIMIZE TABLE` | MySQL – rebuild table |
| `pg_repack` | PostgreSQL – online rebuild |
| `VACUUM` | PostgreSQL – remove dead tuples, update VM |

---

*End of debugging.*