---
title: "Storage Engine Notes"
phase: "phase-01-linux-databases-modeling"
day: 4
difficulty: advanced
estimated_hours: 8
version: 2026.1
tags:
  - notes
  - storage-engine
prerequisites:
  - day-03-storage
last_updated: 2026-05-31T17:10:00Z
---

# Key Concepts – Heap vs Clustered

## Definitions (Simple and Complete)

- **Heap**: An unordered pile of rows. No sorting. Like a bag of marbles.
- **Clustered index**: A B‑Tree that stores row data in its leaves, sorted by the primary key. The tree **is** the table.
- **ctid**: PostgreSQL’s physical row identifier: (block number, offset). Example: (5,3) means block 5, slot 3.
- **HOT (Heap‑Only Tuple)**: An optimisation that avoids updating indexes when a non‑indexed column is updated and there is free space in the same page.
- **Fillfactor**: A percentage (default 100) that leaves free space in each page for future updates. Lower fillfactor reduces page splits and HOT failure.
- **Visibility map**: A bitmap that tells which pages contain only tuples visible to all transactions. Enables index‑only scans.
- **Secondary index**: An index on a non‑primary key column. In heap, it stores (key, ctid). In clustered, it stores (key, primary_key).
- **Write amplification**: The number of actual disk writes caused by one logical write. Can be 5–10×.

## Comparison Table (Quick Reference)

| Feature | Heap | Clustered |
|---------|------|-----------|
| Row order | None | By primary key |
| Primary key index | Separate tree | The table itself |
| Secondary index data | (key, ctid) | (key, primary_key) |
| Index‑only scan | Possible (with VM) | Yes (if covering) |
| Insert random PK | Good | Bad (page splits) |
| Insert sequential PK | Good | Good |
| Update non‑indexed column | Can use HOT | Only clustered leaf touched |
| Update indexed column | Moves row, updates all indexes | Moves row, updates all indexes |
| Vacuum / purge | Required | Required (different mechanism) |

## SQL Snippets for Verification

### PostgreSQL

```sql
-- Show fillfactor of a table
SELECT relname, reloptions FROM pg_class WHERE relname = 'mytable';

-- Change fillfactor
ALTER TABLE mytable SET (fillfactor = 80);

-- Show ctid
SELECT ctid, * FROM mytable;

-- Show visibility map info (requires pageinspect)
SELECT * FROM pg_visibility_map('mytable');

-- Show HOT statistics
SELECT relname, n_tup_upd, n_tup_hot_upd FROM pg_stat_user_tables;
```

### MySQL InnoDB

```sql
-- Show row format
SHOW TABLE STATUS LIKE 'mytable';

-- Change row format
ALTER TABLE mytable ROW_FORMAT=DYNAMIC;

-- Show index structure (cardinality)
SHOW INDEX FROM mytable;

-- Show primary key size (approximate)
SELECT index_name, stat_value * @@innodb_page_size / 1024 / 1024 AS size_mb
FROM mysql.innodb_index_stats
WHERE table_name = 'mytable' AND index_name = 'PRIMARY';
```

## Things to Remember (For Exams and Interviews)

-  A heap’s primary key index is just a unique index that enforces uniqueness; it is not the table.
-  In a clustered table, the primary key is the row’s address. Changing it is very expensive.
-  HOT updates only work if **no indexed column changes** AND **there is free space** in the page.
-  The visibility map is updated by vacuum. Without vacuum, index‑only scans become heap scans.
-  InnoDB automatically adds a 6‑byte row ID if you don’t define a primary key. That row ID is the clustered key.
-  For UUID primary keys in InnoDB, use `PRIMARY KEY (uuid, another_column)` to reduce fragmentation? Actually no – the first column still determines order. Better to use `AUTO_INCREMENT` surrogate key and keep UUID as a secondary column.
-  PostgreSQL can simulate a clustered index with the `CLUSTER` command, but it is a one‑time operation and not maintained.

---

*End of notes.*