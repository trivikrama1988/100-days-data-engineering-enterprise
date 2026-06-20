# Lab 01: Pipe Physics
**Estimated Time:** 45–60 minutes  
**Prerequisites:** `strace`, `pv`, `lsof`, `python3`, `gcc`, `bash`  
**Learning Outcome:** Observe kernel pipe backpressure, buffer exhaustion, and SIGPIPE live on a running Linux system.

---

## Setup

No data generation required. All commands generate their own synthetic workloads inline. Ensure the following tools are available before starting:

```bash
for tool in strace pv lsof mkfifo python3; do
  type -p "$tool" && echo "$tool: OK" || echo "$tool: MISSING — install with sudo apt install $tool"
done
```

---

## Step 1: Inspect Current Pipe Configuration

Check the kernel's pipe size limits before any experiments.

```bash
echo "Default pipe buffer  : 65536 bytes (64 KB, 16 × 4 KB pages)"
echo "Kernel reported max  : $(cat /proc/sys/fs/pipe-max-size) bytes"
echo "User page hard limit : $(cat /proc/sys/fs/pipe-user-pages-hard 2>/dev/null || echo 'not set')"
```

**Expected output:**
```
Default pipe buffer  : 65536 bytes (64 KB, 16 × 4 KB pages)
Kernel reported max  : 1048576 bytes
User page hard limit : not set
```

**What you are seeing:** The kernel exposes pipe configuration through `/proc/sys/fs/`. The `pipe-max-size` (1 MB by default) is the upper bound a process can request via `fcntl(F_SETPIPE_SZ)`. The actual default buffer allocated per pipe is 64 KB.

---

## Step 2: Observe Backpressure — Producer Sleeping on Full Pipe

Run a fast producer (`cat /dev/urandom`) into a slow consumer (`pv -L 1k` — throttled to 1 KB/s). The producer should block in the kernel on `wr_wait`.

```bash
# Terminal session: start the throttled pipeline in the background
dd if=/dev/urandom bs=4096 | pv -L 1k -q > /dev/null &
PIPE_PID=$!
sleep 2

# Observe process state: 'S' = sleeping (on wr_wait), 'D' = uninterruptible sleep
ps -o pid,stat,wchan,comm -p $(pgrep -P $$ | tr '\n' ',') 2>/dev/null | head -6
```

**Expected output (approximate):**
```
  PID STAT WCHAN       COMMAND
12345 S    pipe_wait   dd
12346 S    pipe_read   pv
```

**What you are seeing:** `dd` is in state `S` (interruptible sleep) with `wchan=pipe_wait`. This is `wr_wait` — the kernel put `dd` to sleep because the 64 KB ring buffer is full and `pv` is draining it at only 1 KB/s. The pipe's backpressure is working perfectly: `dd` uses 0% CPU while blocked.

```bash
# Clean up
kill $PIPE_PID 2>/dev/null; wait $PIPE_PID 2>/dev/null; echo "Done."
```

---

## Step 3: Count Syscalls with strace

Use `strace -c` to count how many `read()` and `write()` calls occur when transferring 10 MB with different block sizes. This directly validates the formula: `syscall_count = data_size / block_size`.

```bash
# Generate 10 MB test file
dd if=/dev/zero of=/tmp/lab01_test.bin bs=1M count=10 2>/dev/null
echo "Test file: $(du -sh /tmp/lab01_test.bin | cut -f1)"

echo ""
echo "Block size | write() calls | Δ from 512B baseline"
echo "-----------|---------------|---------------------"

for BS in 512 4096 65536; do
  WRITES=$(strace -c -e trace=write \
    dd if=/tmp/lab01_test.bin bs=$BS of=/dev/null 2>&1 \
    | awk '/write/{print $NF; exit}' || \
    # fallback: count lines
    strace -e write dd if=/tmp/lab01_test.bin bs=$BS of=/dev/null 2>&1 \
    | grep -c '^write(' || echo "0")
  printf "  %-10d | %-14d |\n" "$BS" "$WRITES"
done

rm /tmp/lab01_test.bin
```

**Expected results:**
| Block Size | write() calls |
|---|---|
| 512 B | ~20,480 |
| 4,096 B | ~2,560 |
| 65,536 B | ~160 |

**What you are seeing:** Every 8× increase in block size causes an 8× reduction in syscall count. Each `write()` involves a user→kernel mode transition. At 512 B block size, 20K transitions to transfer 10 MB. At 64 KB block size, only 160 transitions — 128× fewer, which measurably reduces CPU overhead at high throughput.

---

## Step 4: Change Pipe Buffer Size with fcntl

Use Python's `ctypes` to call `fcntl(F_SETPIPE_SZ)` and increase the pipe buffer, then measure if it affects throughput.

```bash
python3 << 'PYEOF'
import ctypes, os, time, subprocess

libc = ctypes.CDLL('libc.so.6', use_errno=True)
F_SETPIPE_SZ = 1031   # Linux-specific fcntl constant
F_GETPIPE_SZ = 1032

# Create a pipe and check default size
pr, pw = os.pipe()
default_sz = libc.fcntl(pr, F_GETPIPE_SZ)
print(f"Default pipe buffer size: {default_sz} bytes ({default_sz//1024} KB)")

# Request a larger buffer
new_sz = 1024 * 1024  # 1 MB
result = libc.fcntl(pw, F_SETPIPE_SZ, new_sz)
actual_sz = libc.fcntl(pw, F_GETPIPE_SZ)
print(f"Requested: {new_sz//1024} KB  →  Granted: {actual_sz//1024} KB")

os.close(pr)
os.close(pw)

print("\nKey point: the kernel may grant less than requested (e.g. rounds to page boundary).")
print("An unprivileged process cannot exceed /proc/sys/fs/pipe-max-size (typically 1 MB).")
PYEOF
```

**What you are seeing:** The kernel rounds the requested size to the nearest power-of-two multiple of the page size. A 1 MB request may be granted as exactly 1,048,576 bytes. Exceeding `pipe-max-size` requires `CAP_SYS_RESOURCE` or a root-owned process.

---

## Step 5: Observe a SIGPIPE — Reader Exits Before Writer

Trigger a SIGPIPE by killing the reader while the writer is still active.

```bash
echo "=== SIGPIPE Demonstration ==="

# Without pipefail: SIGPIPE is swallowed, pipeline reports success
echo "Without pipefail:"
yes | head -3        # head exits after 3 lines; yes gets SIGPIPE, shell masks it
echo "Exit: $?      # Reports 0 — misleading"

echo ""
echo "With pipefail (correct behavior):"
(
  set -o pipefail
  yes | head -3
  echo "Exit with pipefail: $?"
)

echo ""
echo "Catching SIGPIPE explicitly in a producer:"
python3 -c "
import signal, sys

def handle_sigpipe(sig, frame):
    print('Producer: SIGPIPE received — reader closed pipe', file=sys.stderr)
    sys.exit(0)

signal.signal(signal.SIGPIPE, handle_sigpipe)
count = 0
while True:
    try:
        sys.stdout.write(f'line {count}\n')
        sys.stdout.flush()
        count += 1
    except BrokenPipeError:
        print('Producer: BrokenPipeError (Python equivalent of SIGPIPE)', file=sys.stderr)
        break
" | head -3
echo "Graceful SIGPIPE handling demonstrated."
```

**What you are seeing:** By default, bash ignores SIGPIPE. With `pipefail`, the pipeline's exit code reflects the non-zero exit of the terminated `yes` process. In Python, SIGPIPE appears as `BrokenPipeError` unless the signal is intercepted with `signal.signal(SIGPIPE, ...)`.

---

## Step 6: Count Open Pipe FDs with lsof

```bash
echo "=== Live Pipe FD Observation ==="

# Start a multi-stage pipeline in the background
( cat /dev/urandom | grep -ao '.' | tr -d '\n' | pv -L 1k -q > /dev/null ) &
PIPE_PID=$!
sleep 0.5

# Show all pipe fds opened by our shell's children
echo "Open pipe file descriptors (lsof -d 0-20 for current shell children):"
lsof -a -p $(pgrep -P $$ | tr '\n' ',') -d 0-20 2>/dev/null | grep pipe | head -15 || \
  echo "(lsof output may require elevated permissions on some systems)"

kill $PIPE_PID 2>/dev/null; wait $PIPE_PID 2>/dev/null
echo "Done."
```

---

## Verification

You have successfully completed Lab 01 if you can answer all three:

1. In Step 2, what kernel data structure field causes `dd` to sleep when the pipe is full?  
   *(Answer: `wr_wait` in `struct pipe_inode_info`)*

2. In Step 3, what is the write() call count ratio between block sizes 512 and 65536?  
   *(Answer: 128× — 65536/512 = 128)*

3. In Step 5, what shell option must be active for a pipeline's exit code to reflect a SIGPIPE in a middle stage?  
   *(Answer: `set -o pipefail`)*

---

## Challenge Extension (Optional)

Write a C program that:
1. Creates a pipe with `pipe2(fds, O_NONBLOCK)`.
2. Attempts to write 1 MB to the pipe in a loop.
3. Records at which byte count `write()` starts returning `EAGAIN` (non-blocking full).
4. Compares that byte count against `fcntl(fd, F_GETPIPE_SZ)`.

This will confirm that the buffer size reported by `F_GETPIPE_SZ` is the exact point at which backpressure kicks in.

---

## Key Takeaways

- The default Linux pipe buffer is **64 KB** (16 × 4 KB pages); the maximum is **1 MB**.
- Backpressure is **automatic and free** — the kernel puts producers to sleep when the buffer is full via `wr_wait`.
- Larger block sizes reduce syscall count by exactly `new_bs / old_bs` — directly cutting CPU overhead.
- `set -o pipefail` is non-optional in production bash scripts — without it, pipeline failures are silently swallowed.
- SIGPIPE is the kernel's notification to a writer that its reader has gone away — handle it gracefully in long-running producers.
