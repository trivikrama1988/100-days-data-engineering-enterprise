---
title: "Physical Storage Internals"
phase: "phase-01-linux-databases-modeling"
day: 3
difficulty: advanced
estimated_hours: 8
version: 2026.1
tags:
  - pages
  - blocks
  - row-format
  - storage-physics
prerequisites:
  - day-01-linux-basics.ipynb, day-02-linux-internals
last_updated: 2026-05-31T14:30:00Z
---

# Day 3: Physical Storage Internals

Before studying databases, you must understand how bytes are arranged on disk. This module covers the fundamental unit of I/O – the page/block – the internal layout of slotted pages, row headers, and the physics of row chaining and migration. You will learn to hexdump a database file and interpret the raw bytes.

---

## 1. The Page (Block) – Atomic I/O Unit

Disks and operating systems do not read individual bytes. The smallest addressable unit at the device level is a **sector** (typically 512 B or 4 KB). The filesystem groups sectors into **blocks** (or pages), commonly 8 KB or 16 KB.

- **Every I/O operation reads/writes an entire block.**
- A single‑byte change triggers a **read‑modify‑write** cycle if the block is not already in cache.

Database engines align their internal pages with filesystem blocks to avoid misaligned I/O that would fragment a logical page across two physical blocks, doubling the I/O count.

## 2. Slotted Page Layout

Most database storage engines (PostgreSQL, InnoDB, Oracle) use a **slotted page** structure. The page is divided into:

- **Page header** – contains metadata (LSN, checksum, page ID, flags, number of rows, free space offset).
- **Row directory** – an array of offsets (slots) pointing to the actual row data.
- **Free space** – grows from the bottom of the directory toward the data.
- **Row data** – stored from the end of the page backwards, each row may contain a row header plus column data.

```
+-----------------+
| Page Header     | (LSN, checksum, page ID, flags)
+-----------------+
| Row Directory   | (array of offsets/lengths to rows, ordered by row ID)
|   slot 1        |
|   slot 2        |
|   ...           |
+-----------------+
| Free Space      | (grows toward the row data)
+-----------------+
| Row Data        | (rows inserted from the end of the page downward)
|   row 2 data    |
|   row 1 data    |
+-----------------+
| ITL (Interested | (transaction slots for row‑level locking)
| Transaction List)|
+-----------------+
```

**Advantages of slotted pages**:
- Rows can be moved within the page (e.g., during an update that changes row size) without changing the row’s logical ID – only the slot pointer is updated.
- This is critical for index stability (primary keys point to a fixed slot, not a physical offset).

## 3. Row Headers & Tuple Structure

Each row (tuple) includes a header that stores:

- **Transaction IDs** (`xmin`, `xmax` in PostgreSQL) – used for MVCC.
- **Command IDs** (`cmin`, `cmax`) – for multiple commands within the same transaction.
- **Null bitmap** – indicates which columns are NULL.
- **Optional OID** (if enabled).

The header size is typically 20–40 bytes. For small rows, overhead can be 50% or more.

## 4. ITL (Interested Transaction List)

In Oracle and some other databases, each page contains an **ITL** – a fixed‑size array of transaction slots. Each slot tracks a transaction that has modified a row in the block.

- The number of ITL slots is finite (e.g., 255 in Oracle).
- When more concurrent transactions target the same block, **block contention** occurs: a session must wait for an ITL slot to free, generating **buffer busy waits**.
- This is a hardware‑level concurrency limit that no amount of CPU can overcome.

## 5. Row Chaining vs. Row Migration

### 5.1 Row Chaining

Occurs when a row is too large to fit into a single block (e.g., a row with a massive `TEXT` column). The row is split across multiple blocks, linked by a forward pointer embedded in the first block.

**Impact**: Every subsequent access must follow the chain, turning a single logical read into multiple physical random I/Os.

### 5.2 Row Migration

Happens when an existing row is updated and grows beyond the remaining free space in its original block. The database moves the entire row to a new block, leaving behind a **forwarding stub** (ROWID pointer) in the old location.

**Impact**: Reads arriving via the original index must first read the old block to obtain the forwarding address, then read the new block. This doubles I/O per access and fragments the table.

Both phenomena destroy I/O performance by inflating the number of disk seeks and breaking read‑ahead. Proactive `PCTFREE` settings (reserving free space) and careful schema design (avoiding in‑place updates of variable‑length columns) mitigate these pathologies.

## 6. Hexdump: Peeking at Raw Bytes

You can inspect a database page using `hexdump` or `od`. For PostgreSQL:

```bash
hexdump -C /path/to/postgresql/data/base/16385/12345 | head -50
```

The first few bytes often reveal the page header, LSN, and checksum.

## 7. Alignment and Padding

On x86‑64, the CPU prefers that data types are aligned to their size (e.g., 8‑byte `bigint` on an 8‑byte boundary). The database may insert padding to meet alignment requirements, wasting space.

```python
import struct
# Naive ordering: bool then double (pads to 16 bytes)
size_bad = struct.calcsize("?d")  # 16
# Optimal ordering: double then bool (packed)
size_good = struct.calcsize("d?")  # 9 (or 12 depending on alignment)
```

For tables with many columns, reordering large, fixed‑width columns first dramatically reduces memory and disk footprint.

## 8. Engineering Labs

### Lab 1: Hexdump a Database Page

- Create a small table with one row.
- Find its file location (e.g., using `pg_relation_filepath()` in PostgreSQL).
- Use `hexdump -C` to view the page. Identify the page header, the row directory, and the row data.

### Lab 2: Simulate Row Migration

- In PostgreSQL, create a table with `FILLFACTOR = 50`.
- Insert a row that fills half the page.
- Update the row to increase its size significantly (e.g., add a long string). Observe the page using `pageinspect` extension.

### Lab 3: Measure Padding Waste

- Write a Python script using `struct` to calculate the size of a row with columns: `bool, int64, bool, int32, float64` in different orders. Find the optimal ordering that minimises wasted bytes.

## 9. Architectural Assessment

1. A table has a `VARCHAR(2000)` column that is often updated to longer values. What parameters (e.g., `PCTFREE`, `FILLFACTOR`) would you set to reduce row migration? Explain the trade‑off with space utilisation.

2. You notice that a query accessing rows by primary key is slower than expected. `EXPLAIN` shows 2x the number of block reads. What physical phenomenon could cause this? How would you verify?

3. Why does a slotted page design allow an update that expands a row to be performed without changing secondary indexes (as long as the row stays in the same block)?
