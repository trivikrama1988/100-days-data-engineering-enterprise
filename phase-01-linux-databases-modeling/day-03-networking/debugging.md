---
title: "Debugging Storage Issues"
phase: "phase-01-linux-databases-modeling"
day: 3
difficulty: advanced
estimated_hours: 8
version: 2026.1
tags:
  - debugging
  - storage
prerequisites:
  - day-01-linux-basics.ipynb, day-02-linux-internals
last_updated: 2026-05-31T14:50:00Z
---

# Debugging Physical Storage Problems

## Scenario 1: Table Larger Than Expected (Bloat)

- **Symptom**: `SELECT count(*)` shows 1M rows, but table file is 5GB (should be 500MB).
- **Cause**: Dead tuples from frequent updates not cleaned (lack of vacuum), or row migration.
- **Diagnosis** (PostgreSQL): `SELECT n_dead_tup, n_live_tup FROM pg_stat_user_tables;`
- **Fix**: `VACUUM FULL` (locks table) or `pg_repack` (online). Adjust `autovacuum`.

## Scenario 2: High `await` in iostat, Low Throughput

- **Symptom**: `iostat -x 1` shows `await` > 50ms, but `%util` moderate.
- **Cause**: Random I/O causing many seeks, or row chaining forcing extra reads.
- **Diagnosis**: Check if chaining exists: `SELECT * FROM heap_page_items(get_raw_page('table',0)) WHERE t_ctid != ctid;`
- **Fix**: Increase `fillfactor`, rebuild table, or switch to SSD.

## Scenario 3: Page Corruption Detected

- **Symptom**: PostgreSQL error: `invalid page header in block 123 of relation`.
- **Cause**: Hardware corruption (bit rot) or torn page after crash.
- **Diagnosis**: Use `pageinspect` to examine the page.
- **Fix**: Restore from backup, or set `zero_damaged_pages = on` (destructive).

## Scenario 4: ITL Contention in Oracle

- **Symptom**: `buffer busy waits` in AWR report.
- **Cause**: Too many concurrent transactions modifying the same block, exhausting ITL slots.
- **Diagnosis**: Query `SELECT * FROM v$waitstat WHERE class = 'segment header';`
- **Fix**: Increase `INITRANS` or `MAXTRANS` for the table.

## Scenario 5: Misaligned I/O Causing Performance Drop

- **Symptom**: Direct I/O slower than buffered, even on fast disk.
- **Cause**: Buffer not aligned to block size (O_DIRECT requirement).
- **Diagnosis**: `strace -e pread64` shows `EINVAL` or fallback to buffered.
- **Fix**: Use `posix_memalign` to allocate aligned buffers.

## Scenario 6: TOAST Bloat

- **Symptom**: Table size small, but TOAST table is huge.
- **Cause**: Many large text fields updated frequently, leaving dead TOAST entries.
- **Diagnosis**: `SELECT pg_total_relation_size('mytable')` vs `pg_relation_size('pg_toast_12345')`.
- **Fix**: `VACUUM FULL` on main table or `REINDEX` on TOAST index.

## Tools Summary

- `pageinspect` (PostgreSQL) – read raw page headers.
- `innodb_page_size` and `innodb_buffer_page` (MySQL).
- `ORADEBUG` and `DBMS_SPACE` (Oracle).
- `hexdump` – inspect raw bytes.
- `gdb` – attach to database process and dump page structures.