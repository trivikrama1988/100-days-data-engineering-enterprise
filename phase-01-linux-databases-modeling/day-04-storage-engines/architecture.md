---
title: "Heap vs Clustered – Deep Architecture"
phase: "phase-01-linux-databases-modeling"
day: 4
difficulty: advanced
estimated_hours: 8
version: 2026.1
tags:
  - heap
  - clustered-index
  - storage-engine
prerequisites:
  - day-03-storage
last_updated: 2026-05-31T17:00:00Z
---

# Architecture Deep Dive: Heap vs Clustered Storage Engines

This document provides the internal data structures and algorithms that implement heap‑organised and clustered index‑organised tables. It assumes you have read the README and want the low‑level details.

---

## 1. PostgreSQL Heap Implementation

### 1.1 Heap File Layout

A PostgreSQL heap is a collection of files. Each file is up to 1GB (segmented). The first page (block 0) is the **main fork**. The `_fsm` (free space map) and `_vm` (visibility map) are separate forks.

The heap page itself is a slotted page as described in Day 3. The page header includes:

- `pd_lsn` – last log sequence number.
- `pd_checksum` – page integrity check.
- `pd_lower` – offset to start of row pointers.
- `pd_upper` – offset to end of row data.
- `pd_special` – for index data (unused in heap).
- `pd_prune_xid` – oldest XID that may need pruning (for HOT).

Each row pointer (ItemId) is 4 bytes: `lp_off` (offset to tuple), `lp_flags` (used, unused, redirect, dead), `lp_len` (length). The `redirect` flag is used for HOT forwarding.

### 1.2 HOT Update Mechanics

When you update a row without changing any indexed column and the page has free space:

- The old tuple is marked as dead (its `xmax` is set to the current transaction ID, and its `lp_flags` is set to `LP_REDIRECT` or left as dead).
- A new tuple is inserted at the end of the page.
- The new tuple’s `ctid` points back to the old tuple? Actually, no: the **index pointers still point to the old tuple**. The old tuple’s line pointer is changed to a redirect to the new tuple’s offset.

Thus, the index does not need to be updated. This is called a **heap‑only tuple**.

When vacuum runs, it can remove the old tuple and change the index pointers directly to the new tuple (if possible) or leave the redirect.

### 1.3 Visibility Map

The visibility map is a separate fork (one bit per page) that indicates whether all tuples in the page are visible to all current and future transactions. This allows **index‑only scans** – the heap page can be skipped entirely if the visibility bit is set. Vacuum updates the visibility map.

---

## 2. InnoDB Clustered Index Implementation

### 2.1 B‑Tree Structure

InnoDB’s tablespace is a B‑Tree where leaf pages contain the row data (including all columns). Non‑leaf pages contain only the primary key values and pointers to child pages.

Each leaf page has a structure similar to a heap page but is organised by primary key order. Rows are stored in ascending order of the primary key.

### 2.2 Secondary Index Structure

A secondary index is a separate B‑Tree whose leaf pages contain:

- The secondary index key.
- The primary key value (NOT a physical pointer).

Thus, to retrieve a row, InnoDB does:
1. Traverse secondary index B‑Tree to find the primary key.
2. Traverse the clustered index B‑Tree to find the row.

### 2.3 Page Splits

When a leaf page becomes full (due to inserts) and a new row needs to be inserted in that page’s key range, the page is split:

- A new page is allocated.
- Approximately half the rows are moved to the new page.
- The parent page is updated to include the new page’s separator key.
- If the parent page is also full, the split recurses upward.

This can cause cascading writes. Random primary keys cause many page splits, leading to fragmentation.

### 2.4 InnoDB `ROW_FORMAT`

- `COMPACT`: Stores variable‑length columns efficiently, with a null bitmap.
- `DYNAMIC`: For long columns (> 768 bytes), stores them off‑page in separate pages.
- `COMPRESSED`: Uses zlib compression.

---

## 3. Write Amplification Comparison (Detailed)

Let’s compare updating a non‑indexed column in a row that does not change size.

### PostgreSQL (Heap)
- If the update is HOT and there is free space in the same page:
  - Write 1 heap page (the modified page).
  - No index writes.
- If the update requires moving the row to another page:
  - Write old heap page (mark dead tuple).
  - Write new heap page (insert new tuple).
  - For each secondary index, update the index leaf page to change the ctid to the new location. This is **index write amplification**.

### InnoDB (Clustered)
- If the row stays in the same leaf page (primary key unchanged, enough free space):
  - Write the clustered index leaf page (the row itself).
  - No secondary index writes, because they store the primary key, which didn’t change.
- If the leaf page must split (because the row moved due to size increase and no free space):
  - Write the leaf page, possibly a new page, and update parent pages. Write amplification higher, but no secondary index updates.

Thus, clustered can be more efficient for updates that do not change indexed columns, even if the row moves, because secondary indexes are unaffected.

---

## 4. Production Diagnostics

### PostgreSQL
```sql
-- Check HOT update ratio
SELECT relname, n_tup_upd, n_tup_hot_upd,
       round(100 * n_tup_hot_upd / nullif(n_tup_upd, 0), 2) AS hot_pct
FROM pg_stat_user_tables;

-- Check visibility map
SELECT relname, pg_relation_size(relname) AS heap_size,
       pg_relation_size(relname || '_vm') AS vm_size
FROM pg_class WHERE relname = 'users';
```

### MySQL InnoDB
```sql
-- Show index cardinality and size
SHOW INDEX FROM users;

-- Check fragmentation
SELECT ENGINE, DATA_FREE FROM information_schema.tables WHERE table_name = 'users';
```

---

## 5. Trade‑off Summary Table (Detailed)

| Aspect | Heap (PostgreSQL) | Clustered (InnoDB) |
|--------|-------------------|---------------------|
| Insert (sequential PK) | Fast (append) | Fast (append to end) |
| Insert (random PK) | Fast (any free page) | Slow (page splits) |
| Update (non‑indexed, same size, free space) | HOT: 1 heap write, no index writes | 1 clustered leaf write |
| Update (non‑indexed, moving row) | Heap writes + all secondary index updates | Clustered leaf write (if split) + no secondary updates |
| Secondary index storage | key + ctid (6 bytes) | key + full PK (variable) |
| Range scan on PK | Random heap fetches unless clustered | Sequential I/O |
| Index‑only scan | Requires VM | Yes if covering |
| Dead tuple cleanup | Vacuum | Purge + undo |

---

*End of architecture deep dive.*