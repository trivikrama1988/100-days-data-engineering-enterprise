---
title: "Storage Internals Notes"
phase: "phase-01-linux-databases-modeling"
day: 3
difficulty: advanced
estimated_hours: 8
version: 2026.1
tags:
  - storage
  - pages
  - row-format
prerequisites:
  - day-01-linux-basics.ipynb, day-02-linux-internals
last_updated: 2026-05-31T14:40:00Z
---

# Key Concepts – Physical Storage

| Term | Meaning |
|------|---------|
| Page / Block | Smallest unit of I/O (typically 8KB or 16KB). |
| Slotted page | Layout with row directory (slots) and variable row data. |
| Row directory | Array of pointers to row data; allows row movement. |
| Row header | Per‑row metadata (transaction IDs, null bitmap, etc.). |
| ITL | Interested Transaction List – fixed‑size, concurrency limiter. |
| Row chaining | Row split across multiple blocks (large values). |
| Row migration | Row moved to another block due to update expansion. |
| TOAST | PostgreSQL’s external storage for large values. |
| Fillfactor / PCTFREE | Reserved free space for updates. |
| Checksum | Page‑level integrity check (detects corruption). |

## Alignment & Padding Examples

```python
import struct

# Bad order: bool, int64, bool, int32, float64
struct.calcsize('? q ? i d')   # may be 32 bytes due to padding

# Good order: int64, float64, int32, bool, bool
struct.calcsize('q d i ? ?')   # 24 bytes
```

## Viewing Page Headers (PostgreSQL)

```sql
CREATE EXTENSION pageinspect;
SELECT * FROM page_header(get_raw_page('mytable', 0));
SELECT * FROM heap_page_items(get_raw_page('mytable', 0));
```

## Tools

- `hexdump -C`
- `pageinspect` (PostgreSQL)
- `innodb_page_size` (MySQL)
- `ORADEBUG` (Oracle)

## Things to Remember

- Every I/O reads/writes a full page – design schemas to fit rows into pages.
- Row migration doubles read I/O – use `fillfactor` < 100.
- ITL contention is hardware‑level – sharding is the only fix.
- TOAST is transparent but adds extra I/O for large fields.
- Checksums catch hardware errors but add overhead.