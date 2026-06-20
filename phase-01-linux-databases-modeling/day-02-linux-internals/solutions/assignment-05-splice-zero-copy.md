# Solution: Task 5 – splice() Zero-Copy Benchmark

## Commands

**Create a 1 GB source file:**

```bash
dd if=/dev/zero of=/tmp/src_file bs=1M count=1024 status=progress
```

**Method A — Standard read()/write() copy in Python:**

```bash
time python3 -c "
import time
CHUNK = 65536
start = time.perf_counter()
with open('/tmp/src_file','rb') as src, open('/tmp/dst_readwrite','wb') as dst:
    while chunk := src.read(CHUNK):
        dst.write(chunk)
elapsed = time.perf_counter() - start
size_gb = 1024 / 1024
print(f'read/write: {size_gb/elapsed:.2f} GB/s  ({elapsed:.3f}s)')
"
```

**Method B — splice() zero-copy via Python ctypes:**

```bash
time python3 -c "
import ctypes, os, time

libc = ctypes.CDLL('libc.so.6', use_errno=True)
SPLICE_F_MOVE = 1
SPLICE_F_MORE  = 4
CHUNK = 65536

src_fd = os.open('/tmp/src_file', os.O_RDONLY)
dst_fd = os.open('/tmp/dst_splice', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644)
pr, pw  = os.pipe()

start = time.perf_counter()
remaining = 1024 * 1024 * 1024
while remaining > 0:
    n = min(CHUNK, remaining)
    moved = libc.splice(src_fd, None, pw, None, n, SPLICE_F_MOVE | SPLICE_F_MORE)
    libc.splice(pr, None, dst_fd, None, moved, SPLICE_F_MOVE)
    remaining -= moved
elapsed = time.perf_counter() - start

os.close(pr); os.close(pw); os.close(src_fd); os.close(dst_fd)
size_gb = 1024 / 1024
print(f'splice():  {size_gb/elapsed:.2f} GB/s  ({elapsed:.3f}s)')
"
```

**Verify both outputs are identical:**

```bash
diff /tmp/dst_readwrite /tmp/dst_splice && echo "✓ Outputs identical"
```

---

## Expected Output

```
read/write: 1.24 GB/s  (0.806s)
splice():   3.71 GB/s  (0.269s)

✓ Outputs identical
```

**Speedup: ~3×**

> Results vary by kernel version, filesystem, and NVMe queue depth. On systems with page cache warm (second run), `splice()` gains are most pronounced. On cold cache, I/O latency dominates both methods.

---

## Why the System Behaved This Way

**Amateur lens:** `read()` copies file data from the kernel page cache into a Python bytes object in user memory. `write()` copies that bytes object back into kernel memory and then to the destination file. The data crosses the kernel/user boundary twice. `splice()` tells the kernel to move data directly between two file descriptors entirely within kernel memory — the CPU never touches the bytes. User space just gives instructions; the kernel does the work.

**Advanced lens:** With `read()/write()`, each 64 KB chunk follows this path: NVMe → kernel page cache → `copy_to_user()` → Python heap → `copy_from_user()` → kernel page cache → NVMe. With `splice()`, the path is: NVMe → kernel page cache → page pointer moved to destination → NVMe. The kernel moves page *pointers*, not page *contents*. On a 1 GB file with 64 KB chunks, that eliminates ~32,768 `copy_to_user()` + `copy_from_user()` calls, each of which must traverse the KPTI boundary and potentially flush TLB entries.

**Pro/Master lens:** `splice()` is the foundation of Linux's zero-copy I/O stack. `sendfile()` (used by Nginx, Kafka's `FileChannel.transferTo()`) is `splice()` specialized for socket → file. Kafka's legendary throughput advantage over earlier message queues comes primarily from `transferTo()` — broker reads from disk and writes to the network socket without the data ever entering JVM heap memory. The same principle applies to Netty's `FileRegion`, Java NIO's `transferTo()`, and Linux's `io_uring` with fixed buffers. The production lesson: any pipeline that moves data between two file descriptors (disk-to-disk, disk-to-socket) should use `splice()`/`sendfile()` rather than allocating intermediate buffers.
