---
title: "Storage Assignments"
phase: "phase-01-linux-databases-modeling"
day: 3
difficulty: advanced
estimated_hours: 8
version: 2026.1
tags:
  - assignments
  - storage
prerequisites:
  - day-01-linux-basics.ipynb, day-02-linux-internals
last_updated: 2026-05-31T14:55:00Z
---

# Assignments: Physical Storage

## Assignment 1: Hexdump Analysis

**Goal**: Read and interpret a database page manually.

**Steps**:
1. Create a PostgreSQL table with a single row containing an integer.
2. Find the file location using `pg_relation_filepath`.
3. Use `hexdump -C` to dump the first 8KB of the file.
4. Identify the page header (LSN, checksum, pd_lower, pd_upper).
5. Locate the row directory and the row data.

**Deliverable**: An annotated hexdump with explanation of each field.

## Assignment 2: Measure Row Migration

**Steps**:
1. Create a table with `fillfactor = 50`.
2. Insert a row that exactly fills half a page (calculate row size).
3. Update the row to a much larger size (e.g., add a long string).
4. Query `heap_page_items(get_raw_page(...))` to see the forwarding pointer (ctid chain).
5. Perform a `SELECT` and trace the I/O using `EXPLAIN (ANALYZE, BUFFERS)` to see extra block reads.

**Deliverable**: Report showing forwarding pointer and performance impact.

## Assignment 3: Alignment Optimisation

**Steps**:
1. Write a Python script that defines a `struct` with mixed types (bool, int64, bool, int32, float64).
2. Compute size with naive ordering and optimal ordering.
3. Calculate wasted bytes per row for 1 billion rows.
4. Write the same C struct and use `sizeof` and `offsetof` to confirm.

**Deliverable**: Python script and C code with output.

## Assignment 4: Simulate ITL Contention (Oracle only)

**Goal**: Experience ITL exhaustion.

**Steps**:
1. Create a table with `INITRANS = 1, MAXTRANS = 1` (lowest possible).
2. Have 10 concurrent sessions update the same row repeatedly.
3. Observe `buffer busy waits` in `v$session`.
4. Increase `INITRANS` to 10 and repeat; measure improvement.

**Deliverable**: A graph of wait events vs ITL size.

## Assignment 5: Check Database Page Checksum

**Goal**: Corrupt a page and see checksum detection.

**Steps** (PostgreSQL):
1. Enable checksums (`initdb --data-checksums`).
2. Create a table, find its file.
3. Use `dd` to overwrite a few bytes in a page.
4. Run `SELECT * FROM table;` – it should fail with checksum error.
5. Use `pageinspect` to verify the checksum mismatch.

**Deliverable**: Error log and recovery steps.

## Assignment 6: Design a Row‑Friendly Schema

**Given**: An e‑commerce order table with columns: `order_id (bigint)`, `user_id (int)`, `order_date (timestamp)`, `status (varchar(20))`, `notes (text)`. The table receives frequent updates to `status` and occasional updates to `notes`.

**Task**: Propose:
- A `fillfactor` value.
- Whether to store `notes` inline or use TOAST.
- How to reduce row migration.

**Deliverable**: A short design document.