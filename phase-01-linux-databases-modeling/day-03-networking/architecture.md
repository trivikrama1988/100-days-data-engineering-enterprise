---
title: "Physical Storage Architecture"
phase: "phase-01-linux-databases-modeling"
day: 3
difficulty: advanced
estimated_hours: 8
version: 2026.1
tags:
  - pages
  - blocks
  - storage-engines
prerequisites:
  - day-01-linux-basics.ipynb, day-02-linux-internals
last_updated: 2026-05-31T14:35:00Z
---

# Architecture: Page Layout & Storage Engines

This document dives into the architectural decisions behind slotted pages, ITL, and how different database engines implement physical storage.

## 1. Page Header Structure (PostgreSQL Example)

PostgreSQL page header (from `src/include/storage/bufpage.h`):

```c
typedef struct PageHeaderData
{
    PageXLogRecPtr pd_lsn;      // LSN of last change
    uint16        pd_checksum;  // page checksum
    uint16        pd_flags;     // flags (has free line pointers, etc.)
    LocationIndex pd_lower;     // offset to start of free space
    LocationIndex pd_upper;     // offset to end of free space
    LocationIndex pd_special;   // offset to special space (indexes)
    uint16        pd_pagesize_version;
    TransactionId pd_prune_xid; // oldest XID that may need pruning
    ItemIdData    pd_linp[FLEXIBLE_ARRAY_MEMBER]; // line pointers
} PageHeaderData;
```

- `pd_lower` points to the start of the row directory (line pointers).
- `pd_upper` points to the end of the row data (data grows downward from the page end).
- Free space = `pd_upper - pd_lower`.

## 2. Row Directory (ItemId)

Each entry in the row directory is an `ItemIdData`:

```c
typedef struct ItemIdData
{
    unsigned    lp_off:15,      // offset to tuple (from page start)
                lp_flags:2,     // used, unused, redirect, dead
                lp_len:15;      // length of tuple
} ItemIdData;
```

- Redirect flags are used for row migration (forwarding pointer).
- This indirection allows row movement without changing external references.

## 3. ITL in Oracle

Oracle’s ITL (Interested Transaction List) is stored in the page header. Each entry contains:

- Transaction ID (XID).
- Lock flags.
- SCN (System Change Number) of the last commit.

The number of ITL slots is controlled by `INITRANS` and `MAXTRANS`. Contention occurs when many transactions need slots simultaneously.

## 4. InnoDB Page Layout

InnoDB pages are 16KB by default. The structure:

- `FIL_PAGE_HEADER` (38 bytes): LSN, checksum, page type.
- `FIL_PAGE_DATA` start of row directory.
- `PAGE_HEAP_TOP` pointer to free space start.
- `PAGE_FREE` linked list of deleted rows.
- `PAGE_DIRECTION` last insertion direction.

InnoDB uses a `PAGE_HEADER` and `PAGE_TAIL` (8 bytes) at the end of the page.

## 5. Row Compression

- **PostgreSQL TOAST**: Large values (>2KB) are stored separately in a TOAST table. Only a pointer remains in the main page.
- **InnoDB Compression**: Pages can be compressed using zlib; the page header remains uncompressed.
- **Oracle**: Basic and Advanced Row Compression.

## 6. Checksums

- PostgreSQL calculates page checksums if `data_checksums = on`.
- InnoDB checksums are always present (4 bytes in page header).
- Checksums protect against hardware corruption (bit rot).

## 7. Production Considerations

- `fillfactor` (PostgreSQL) and `PCTFREE` (Oracle) reduce updates causing migration.
- Monitoring bloat: `pgstattuple` in PostgreSQL, `innodb_buffer_page` in MySQL.
- For high‑update tables, keep `fillfactor` low (e.g., 70) to avoid page splits.