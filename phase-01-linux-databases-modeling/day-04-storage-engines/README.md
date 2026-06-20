---
title: "RDBMS Storage Engine Architecture – Heap vs Clustered"
phase: "phase-01-linux-databases-modeling"
day: 4
difficulty: advanced
estimated_hours: 8
version: 2026.1
tags:
  - heap
  - clustered-index
  - innodb
  - postgresql
prerequisites:
  - day-03-networking,day-02-linux-internals,day-01-linux-basics.ipynb
last_updated: 2026-05-31T16:00:00Z
---

# Day 4: RDBMS Storage Engine Architecture (Heap vs Clustered)

Welcome to Day 4. In Day 3, we learned how a single page (block) is structured on disk – the page header, the row directory, the row data, and how row chaining works. Now we will look at **how a whole table is organised** across many pages. There are two fundamental ways to store table rows on disk:

1. **Heap‑organised tables** – rows are placed in any free page, no particular order. This is used by PostgreSQL, Oracle, and MySQL’s old MyISAM engine.
2. **Clustered index‑organised tables** – rows are stored inside a B‑Tree index, ordered by the primary key. This is used by MySQL InnoDB and SQL Server (when a clustered index exists).

Understanding these two storage models is the most important concept in database internals. It affects:
- How fast inserts are.
- How secondary indexes work.
- How much disk space is wasted.
- How well range scans perform.

We will go through each model step by step, with pictures, examples, and hands‑on verification.

---

## 1. Heap‑Organised Tables (Example: PostgreSQL)

### 1.1 What is a Heap?

A **heap** is simply an unordered collection of pages. When you insert a row, the database finds a page with enough free space (using a free space map) and puts the row there. The row’s location is **physical**: it is identified by a block number and an offset inside the block. In PostgreSQL, this physical address is called a `ctid` (tuple ID), written as `(block_number, offset)`.

**Example**: A table has three pages (Page 0, Page 1, Page 2). Inserted rows go to whichever page has free space.

```
Page 0: [row1, row4]          (ctid (0,1) and (0,2))
Page 1: [row2, row5, row7]    (ctid (1,1), (1,2), (1,3))
Page 2: [row3, row6]          (ctid (2,1), (2,2))
```

No order is guaranteed. If you do `SELECT * FROM table`, the rows may come back in the order they are physically stored (which is essentially random).

### 1.2 How Primary Keys Work in a Heap

A primary key is a **logical** constraint. It is enforced by a unique index. The index stores:

- The indexed column values (e.g., an ID).
- The physical address (`ctid`) of the row in the heap.

**Example**: Table `users` with primary key `id`. The primary key index might have entries:

```
id=10 -> ctid (5,3)   (meaning: block 5, offset 3)
id=20 -> ctid (1,8)
id=30 -> ctid (9,2)
```

When you search by `id`, the database:
1. Looks in the index, finds the `ctid`.
2. Reads the heap page at that block number and offset to retrieve the full row.

This is a **two‑step** process: index lookup, then heap fetch.

### 1.3 How Secondary Indexes Work in a Heap

A secondary index (e.g., `CREATE INDEX ON users(last_name)`) works exactly the same way. It stores `(last_name, ctid)`. So the same two‑step process happens.

**Important**: If the heap row moves (e.g., because an update made it larger and it had to be moved to a different page), the `ctid` changes. But all indexes that point to that row must be updated to the new `ctid`. This is expensive. PostgreSQL has a special optimisation called **Heap‑Only Tuple (HOT)** to avoid that, which we will discuss later.

### 1.4 Visual Representation of Heap

```
+----------+     +----------+     +----------+
| Index    |     | Heap     |     | Table    |
+----------+     +----------+     +----------+
| id=10    |---->| ctid(5,3)|---->| row data |
| id=20    |---->| ctid(1,8)|---->| row data |
| id=30    |---->| ctid(9,2)|---->| row data |
+----------+     +----------+     +----------+
```

### 1.5 Advantages of Heap

- **Fast inserts**: The database just puts the row somewhere; no need to maintain order.
- **No primary key duplication in secondary indexes**: Secondary indexes store only the physical pointer, not the primary key value.
- **Updates that do not change indexed columns**: With HOT, they may not need to update indexes at all.

### 1.6 Disadvantages of Heap

- **Extra heap fetch**: Every index lookup (including primary key) requires an extra random I/O to read the heap page. If the heap is large and not cached, this can be slow.
- **Fragmentation**: Over time, with many updates and deletes, pages become partially empty (bloat).
- **No index‑only scans**: You cannot get all the data from an index alone; you always need the heap to fetch columns not in the index. (There is an exception: PostgreSQL can do index‑only scans if the **visibility map** says all tuples in the page are visible to all transactions.)

### 1.7 PostgreSQL Heap‑Only Tuple (HOT) Optimisation

HOT is a huge performance feature. It works like this:

- When you update a row **without changing any indexed column**, and there is enough free space in the **same page**, PostgreSQL leaves the old row version (marked dead) and adds a new row version in the same page.
- The index pointers still point to the old row version, but the old row version has a **forward pointer** to the new one.
- Thus, the index does **not** need to be updated. The new row version is not directly pointed to by any index.

This saves a lot of write amplification. But it requires free space in the page. That is why you can set `FILLFACTOR` (e.g., `ALTER TABLE users SET (fillfactor = 80)`) to leave 20% free space for updates.

---

## 2. Clustered Index‑Organised Tables (Example: MySQL InnoDB)

### 2.1 What is a Clustered Index?

In InnoDB, the **primary key is the table**. There is no separate heap. The rows are stored in the **leaf pages of a B‑Tree** ordered by the primary key. This means that the physical order of rows matches the primary key order.

**Example**: If the primary key is `id` with values 1,2,3,…, the leaf pages might contain:

```
Page 1: rows with id 1–100
Page 2: rows with id 101–200
Page 3: rows with id 201–300
```

If you insert a new row with `id=150`, it goes into Page 2 (if space exists). If Page 2 is full, the page splits into two pages.

### 2.2 How Secondary Indexes Work in a Clustered Table

A secondary index in InnoDB does **not** store a physical pointer. Instead, it stores the **primary key value** of the row.

**Example**: Secondary index on `last_name`:

```
last_name='Smith' -> primary key values: [10, 42, 99]
```

To retrieve a row, the database:
1. Looks in the secondary index, gets the primary key value(s).
2. Looks up the primary key in the clustered index (which is the table itself) and retrieves the row.

This is also a two‑step process, but the second step is a **primary key lookup** (which is very fast because the primary key index is the table).

**Important**: Every secondary index stores the entire primary key. If your primary key is wide (e.g., a UUID), it is duplicated in every secondary index, increasing storage.

### 2.3 Visual Representation of Clustered Index

```
+------------------+        +------------------+
| Secondary Index  |        | Clustered Index  |
+------------------+        +------------------+
| last_name='Smith'|-- pk-->| id=10 -> row data |
|                  |        | id=42 -> row data |
|                  |        | id=99 -> row data |
+------------------+        +------------------+
```

### 2.4 Advantages of Clustered Index

- **Index‑only scans**: If you query only columns that are in the primary key (or if the secondary index covers all needed columns), you can avoid accessing the table at all.
- **Range scans on primary key are very fast**: Because rows are physically ordered, reading a range of primary keys is sequential I/O.
- **No separate heap**: One less structure to manage.

### 2.5 Disadvantages of Clustered Index

- **Slow inserts with random primary keys**: If your primary key is random (e.g., UUID), each new row likely goes to a different page, causing many page splits and fragmentation.
- **Primary key duplication in secondary indexes**: This increases storage, especially if the primary key is large.
- **Updating the primary key**: This moves the row to a new location and updates **every** secondary index to point to the new primary key value.

### 2.6 InnoDB Row Format

InnoDB stores rows in a structure called **clustered B‑Tree**. Each leaf page contains row data. For variable‑length columns, the row may be stored off‑page (similar to TOAST). The default row format is `DYNAMIC`, which stores long columns separately.

---

## 3. Side‑by‑Side Comparison

| Feature | Heap (PostgreSQL) | Clustered (InnoDB) |
|---------|-------------------|---------------------|
| Row storage | Unordered pages | Ordered by primary key |
| Primary key index | Separate B‑Tree storing ctid | The table itself (no separate heap) |
| Secondary index stores | (key, ctid) | (key, primary_key) |
| Insert performance | Good for any primary key | Good for sequential PK, bad for random PK |
| Range scan on PK | May be random heap fetches | Sequential I/O (fast) |
| Update of non‑key column | May use HOT (no index update) | Updates clustered leaf page only (if PK unchanged) |
| Update of key column | Moves row, updates all indexes | Moves row, updates all indexes |
| Index‑only scan | Requires visibility map | Yes (if covering) |
| Space overhead | Low (no PK duplication) | High (PK duplicated in each secondary index) |

---

## 4. Practical Examples

### 4.1 PostgreSQL (Heap) – Show ctid

```sql
CREATE TABLE users_heap (
    id UUID PRIMARY KEY,
    name TEXT
);

INSERT INTO users_heap (id, name) VALUES (gen_random_uuid(), 'Alice');
SELECT ctid, * FROM users_heap;
```

Output: `ctid = (0,1)` meaning block 0, offset 1.

### 4.2 InnoDB (Clustered) – Show Primary Key Structure

```sql
CREATE TABLE users_clustered (
    id INT PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(100)
) ENGINE=InnoDB;

INSERT INTO users_clustered (name) VALUES ('Bob');
-- No direct way to see physical location, but you can check:
SELECT * FROM information_schema.INNODB_TABLES WHERE name LIKE '%users_clustered';
```

### 4.3 Write Amplification Comparison

Suppose you have a row that fits in one page. You update a column that is **not** indexed.

- **PostgreSQL**: If HOT is possible (enough free space in same page, no indexed columns changed), only the heap page is written. No index changes.
- **InnoDB**: The clustered index leaf page is written. Secondary indexes are **not** touched because they store the primary key, which did not change.

But if the row moves to a new page (e.g., because the page is full), InnoDB only updates the clustered index leaf page (the row’s new location is determined by the primary key, not by a physical pointer). Wait – that’s important: In InnoDB, the primary key value is fixed; the row is found by that value, not by a pointer. So even if the row moves, secondary indexes still point to the same primary key, so they do not need updates. This is a big advantage over heap.

Actually, let me clarify:

- In **heap**, indexes store `ctid`. If the row moves, all indexes must update their ctid.
- In **clustered**, indexes store the primary key. If the row moves, the primary key does not change, so indexes remain valid. Only the clustered index leaf page (the table) changes.

So write amplification can be lower for clustered when rows move.

---

## 5. When to Choose Which

- **Choose heap (PostgreSQL) if**:
  - Your primary key is random (e.g., UUID) and you don’t want page splits.
  - You have many secondary indexes, and you want to avoid storing the primary key in them.
  - You frequently update columns that are **not** indexed, and you can benefit from HOT.

- **Choose clustered (InnoDB) if**:
  - Your primary key is sequential (e.g., auto‑increment integer).
  - You need fast range scans on the primary key.
  - You want index‑only scans for many queries.
  - You have limited secondary indexes, so primary key duplication is not a problem.

---

## 6. Engineering Labs

### Lab 1: Observe Heap vs Clustered Insert Performance

- Create two tables: one in PostgreSQL (heap) and one in MySQL InnoDB (clustered).
- Insert 1 million rows with random UUIDs as primary key (or sequential integer).
- Measure insertion time and final table size.
- Compare and explain the difference.

### Lab 2: Check HOT Updates in PostgreSQL

- Create a table with `fillfactor = 100` (no free space).
- Update a row that does not change indexed columns. Check `pg_stat_user_tables.n_tup_hot_upd`.
- Change `fillfactor` to 70, repeat, and see the improvement.

### Lab 3: Detect Index‑Only Scans

- In PostgreSQL, run `EXPLAIN (ANALYZE, BUFFERS) SELECT id FROM users WHERE id = 123;`.
- Note the `Heap Fetches` count. Run `VACUUM` and repeat. Explain why `Heap Fetches` disappears after vacuum.

### Lab 4: Simulate Clustered Fragmentation

- In InnoDB, insert 1 million rows with sequential integer primary key.
- Then delete 500,000 random rows. Check fragmentation via `OPTIMIZE TABLE`.
- Re‑insert 500,000 rows and observe the size difference.

---

## 7. Architectural Assessment

1. **Question**: You are building a social media messaging system. Each message has a `message_id` (UUID) and a `user_id`. The primary key is `message_id`. Secondary indexes exist on `user_id` and `timestamp`. Would you use a heap or clustered engine? Justify your answer.

2. **Question**: A PostgreSQL table has grown to 300GB but contains only 100GB of live data. What query would you run to confirm dead tuple ratio? What command would you use to reclaim space without long‑term locking? Explain the trade‑offs.

3. **Question**: In InnoDB, you have a secondary index on `user_id` and the primary key is a UUID. Each secondary index entry includes the UUID. For 100 million rows, how much extra storage does this cost (assume UUID = 16 bytes, plus index overhead)? Would you change the primary key?

---

*End of Day 4. Understanding heap vs clustered is the first step to predicting database performance without benchmarking.*