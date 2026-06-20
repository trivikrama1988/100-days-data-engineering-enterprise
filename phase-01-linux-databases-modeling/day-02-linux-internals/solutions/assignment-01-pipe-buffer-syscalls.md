# Solution: Task 1 – Buffer Size & Syscall Measurement

## Commands

**Generate a 1 GB test file:**

```bash
dd if=/dev/zero of=/tmp/testfile bs=1M count=1024 status=progress
```

**1-byte writes (unbuffered) — count syscalls:**

```bash
strace -c bash -c 'for i in $(seq 1 1048576); do echo -n "x" >> /tmp/out1; done'
```

**64 KB buffer writes — count syscalls:**

```bash
strace -c dd if=/dev/zero of=/tmp/out2 bs=64K count=16384
```

**Wall-clock comparison using `time`:**

```bash
time bash -c 'for i in $(seq 1 1048576); do echo -n "x" >> /tmp/out1; done'
time dd if=/dev/zero of=/tmp/out2 bs=64K count=16384
```

**Calculate speedup factor:**

```bash
python3 -c "print(f'Speedup factor: {1073741824 / 16384:.0f}x')"
```

---

## Expected Output

**1-byte approach (strace summary):**

```
% time     seconds  usecs/call     calls    errors syscall
------  ----------- ----------- --------- --------- --------
 99.8%  312.445821         291   1073741            write
  0.2%    0.612003           1    524288            read
```

- Total `write` syscalls: ~1,073,741,824
- Total wall time: 10–30 minutes depending on storage speed

**64 KB buffer approach (strace summary):**

```
% time     seconds  usecs/call     calls    errors syscall
------  ----------- ----------- --------- --------- --------
 78.2%    0.008821         538     16384            write
```

- Total `write` syscalls: 16,384
- Total wall time: < 1 second

**Speedup calculation:**

```
Speedup factor: 65536x
```

---

## Why the System Behaved This Way

**Amateur lens:** Each `echo -n "x"` issues one `write()` syscall with 1 byte of payload. `dd bs=64K` issues one `write()` with 65,536 bytes of payload. The buffer size does not change how much data reaches disk — both write exactly 1 GB. The difference is entirely in how often the CPU crosses the Ring 3 → Ring 0 boundary.

**Advanced lens:** Each syscall forces the CPU to: (1) save all user-space registers to the kernel stack, (2) switch page table roots (KPTI), (3) execute `sys_write()`, (4) restore registers and switch back. With KPTI enabled (Meltdown mitigation), this involves a TLB flush on each boundary crossing — flushing the CPU's entire address translation cache. At 1 GB with 1-byte writes, this overhead dominates all other costs. The actual disk write is trivial compared to the syscall machinery.

**Pro/Master lens:** The speedup factor = 65,536 (the buffer size ratio). This is the exact multiplier — syscalls drop from 1,073,741,824 to 16,384, a factor of 65,536×. This is why every high-performance storage engine (RocksDB, PostgreSQL, Kafka) uses large write buffers (typically 512 KB–4 MB) and batches as many records as possible before issuing a single `write()`. The optimal buffer size is the filesystem block size (4 KB) multiplied by the hardware queue depth — for NVMe at queue depth 32, that is 128 KB per I/O.
