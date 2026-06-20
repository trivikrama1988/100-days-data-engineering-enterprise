---
title: "Storage Engine Assignments"
phase: "phase-01-linux-databases-modeling"
day: 4
difficulty: advanced
estimated_hours: 8
version: 2026.1
tags:
  - assignments
  - storage-engine
prerequisites:
  - day-03-networking,day-02-linux-internals,day-01-linux-basics.ipynb
last_updated: 2026-05-31T17:40:00Z
---

# Assignments: Hands‑On with Heap and Clustered

Complete these tasks to solidify your understanding. Each assignment requires you to write code, run commands, and explain results.

---

## Assignment 1: Compare Insert Performance with Different Primary Keys

**Goal**: Measure how primary key type affects insert speed and table size in both engines.

**Steps**:

1. Create two tables in PostgreSQL:
   - `users_seq` with `id BIGSERIAL PRIMARY KEY`.
   - `users_uuid` with `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`.
2. Insert 1 million rows into each (with a name column of random text).
3. Measure time and final table size.
4. Repeat the same test in MySQL InnoDB.

**Deliverable**: A table comparing times and sizes. Explain why UUID inserts are slower in InnoDB than in PostgreSQL.

---

## Assignment 2: Observe HOT Updates

**Steps**:

1. Create a PostgreSQL table with `fillfactor = 100` and a secondary index on a non‑primary column.
2. Insert 100,000 rows.
3. Run 100,000 updates that change a non‑indexed column.
4. Check `pg_stat_user_tables` for `n_tup_hot_upd`.
5. Change `fillfactor` to 70, repeat the test, and compare the HOT ratio.

**Deliverable**: A graph showing HOT ratio vs fillfactor. Explain why free space is necessary.

---

## Assignment 3: Simulate and Fix Fragmentation in InnoDB

**Steps**:

1. Create an InnoDB table with `id INT PRIMARY KEY AUTO_INCREMENT`.
2. Insert 500,000 rows.
3. Delete 250,000 random rows.
4. Check `DATA_FREE` in `information_schema.TABLES`.
5. Run `OPTIMIZE TABLE` and observe the size reduction.
6. Repeat the same with a UUID primary key. Compare fragmentation levels.

**Deliverable**: A report with before/after sizes and an explanation of why UUID causes more fragmentation.

---

## Assignment 4: Force Index‑Only Scans in PostgreSQL

**Steps**:

1. Create a table `orders (id SERIAL PRIMARY KEY, amount INT)`.
2. Insert 1 million rows.
3. Run `EXPLAIN (ANALYZE, BUFFERS) SELECT id FROM orders WHERE id = 12345;` and note `Heap Fetches`.
4. Run `VACUUM` and repeat the query. Explain why `Heap Fetches` disappeared.
5. Now create a secondary index on `amount` and run a query that selects only `amount` (without `id`). Why can’t it become an index‑only scan?

**Deliverable**: Output of EXPLAIN before and after vacuum, with explanation.

---

## Assignment 5: Write Amplification Measurement (Advanced)

**Steps**:

1. In PostgreSQL, create a table with 3 secondary indexes.
2. Update a row that does **not** change any indexed column, and use `pg_stat_statements` to see the number of block writes.
3. In MySQL InnoDB, do the same (using `SHOW ENGINE INNODB STATUS` to see write activity).
4. Compare the write amplification between the two engines for this update. Explain the difference.

**Deliverable**: A short report with measured writes and reasoning.

---

## Assignment 6: Design a Schema for a Messaging App

**Given**:

- Table `messages (message_id UUID PRIMARY KEY, user_id INT, created_at TIMESTAMP, body TEXT)`.
- Queries:
  - `SELECT * FROM messages WHERE user_id = ? ORDER BY created_at DESC LIMIT 20` (most recent messages for a user).
  - `SELECT message_id FROM messages WHERE user_id = ?` (count messages per user).

**Task**:

- Propose a storage engine (heap or clustered) and justify.
- If you choose heap, how would you index `user_id` and `created_at` to make the top query fast?
- If you choose clustered, what would you change about the primary key to avoid fragmentation?

**Deliverable**: A short design document (1 page) with decisions and trade‑offs.

---

*End of assignments.*