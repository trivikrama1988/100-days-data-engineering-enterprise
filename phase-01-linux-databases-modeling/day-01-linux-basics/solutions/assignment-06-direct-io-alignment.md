---
title: "Linux Kernel, Filesystems, and Storage Physics"
phase: "phase-01-linux-databases-modeling"
day: 1
difficulty: "staff"
estimated_hours: 8
tags:
  - linux
  - kernel
  - storage-engine
  - io-physics
  - performance-engineering
---

# Solution — Task 6: Direct I/O Alignment

## Commands

```bash
gcc -o alignment_example ./code/alignment_example.c
./alignment_example
```

## Expected Output

```
[TEST 1] Attempting unaligned O_DIRECT write...
open() with O_DIRECT: OK
write() with unaligned buffer: FAILED — Invalid argument (EINVAL)

[TEST 2] Attempting aligned O_DIRECT write with posix_memalign...
posix_memalign(512): OK
write() with aligned buffer (4096 bytes): SUCCESS — wrote 4096 bytes
fsync(): OK
```

## Why `EINVAL` on the Unaligned Write?

**Amateur lens:** `O_DIRECT` requires three alignment constraints to be satisfied simultaneously: (1) the file offset must be a multiple of the block size, (2) the buffer memory address must be a multiple of 512 bytes (or 4096 on some filesystems), (3) the transfer size must be a multiple of the block size. The unaligned buffer — allocated with plain `malloc()` — has no guaranteed alignment. The kernel checks these constraints at the `write()` call and returns `EINVAL` immediately, before touching the disk.

**Advanced lens:** The alignment requirement exists because `O_DIRECT` bypasses the page cache and routes I/O through the kernel's DMA subsystem. DMA controllers transfer data between physical memory and the device using fixed-size bus transactions aligned to hardware boundaries. If the buffer is not aligned, the DMA engine cannot perform the transfer — it would require a read-modify-write cycle, which defeats the entire purpose of `O_DIRECT`. Rather than silently falling back to buffered I/O (which would introduce the Page Cache the caller is trying to avoid), the kernel returns an error.

**Pro/Master lens:** `posix_memalign(&buf, 512, size)` asks the allocator to return a pointer guaranteed to be a multiple of 512. Modern glibc aligns `malloc` allocations to 16 bytes — sufficient for SSE instructions but insufficient for `O_DIRECT`. For databases managing their own buffer pools (PostgreSQL `shared_buffers`, RocksDB `BlockBasedTable`), the entire buffer pool is allocated as one large aligned slab at startup via `mmap(MAP_ANONYMOUS | MAP_POPULATE)` with `madvise(MADV_HUGEPAGE)` to use 2MB Transparent Huge Pages — reducing TLB pressure when the buffer pool is accessed at high concurrency. The `O_DIRECT` alignment constraint is then trivially satisfied because the slab's base address is page-aligned and all block-sized sub-allocations within it maintain that alignment.
