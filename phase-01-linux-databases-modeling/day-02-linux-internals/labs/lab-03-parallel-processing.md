# Lab 03: Parallel Processing
**Estimated Time:** 45–60 minutes  
**Prerequisites:** `parallel` (GNU) or `xargs`, `gzip`, `grep`, `iostat` (from `sysstat`), `bc`, `python3`, `bash`  
**Learning Outcome:** Empirically measure the parallelisation speedup of a log-counting workload, identify whether the bottleneck is CPU or I/O, and explain Amdahl's Law in the context of real measurements.

---

## Setup

Create 50 synthetic gzipped log files (50 MB each uncompressed, ~5–10 MB compressed). This mimics a typical production archive structure.

```bash
LOGDIR=/tmp/lab03_logs
mkdir -p "$LOGDIR"

echo "Generating 50 gzipped log files..."
python3 << 'PYEOF'
import gzip, random, os

LOGDIR = '/tmp/lab03_logs'
n_files = 50
lines_per_file = 500_000   # ~50 MB uncompressed at ~100 bytes/line

levels   = ['ERROR'] * 5 + ['WARN'] * 10 + ['INFO'] * 70 + ['DEBUG'] * 15
services = ['auth', 'api', 'db', 'cache', 'queue', 'metrics']
messages = [
    'connection timeout',
    'disk usage high',
    'cache miss rate elevated',
    'slow query detected',
    'processing batch',
    'health check passed',
    'retry attempt',
    'rate limit exceeded',
    'schema validation error',
    'memory pressure warning',
]

for i in range(1, n_files + 1):
    path = os.path.join(LOGDIR, f'service_{i:03d}.log.gz')
    with gzip.open(path, 'wt') as f:
        for j in range(lines_per_file):
            level = random.choice(levels)
            svc   = random.choice(services)
            msg   = random.choice(messages)
            f.write(f'2026-06-15T{j//3600:02d}:{(j%3600)//60:02d}:{j%60:02d}Z [{level}] {svc}: {msg}\n')
    if i % 10 == 0:
        print(f'  {i}/{n_files} files written')

print(f'Done. Files: {n_files}  Location: {LOGDIR}')
PYEOF

echo ""
echo "Log directory contents:"
ls "$LOGDIR" | head -5
echo "  ... ($(ls "$LOGDIR" | wc -l) files total)"
echo "  Total size: $(du -sh "$LOGDIR" | cut -f1) (compressed)"
```

---

## Step 1: Serial Count — Baseline

Count total ERROR lines across all 50 files serially using a `for` loop. Record wall time.

```bash
echo "=== Step 1: Serial Count ==="

SERIAL_START=$(date +%s%N)
SERIAL_TOTAL=0
for f in /tmp/lab03_logs/*.log.gz; do
  count=$(zcat "$f" | grep -cF 'ERROR' || true)
  SERIAL_TOTAL=$(( SERIAL_TOTAL + count ))
done
SERIAL_END=$(date +%s%N)
SERIAL_MS=$(( (SERIAL_END - SERIAL_START) / 1_000_000 ))

echo "Total ERROR lines (serial): $SERIAL_TOTAL"
echo "Time (serial):              ${SERIAL_MS} ms"
echo ""
echo "This is your baseline. Every parallel approach must produce the same count."
```

---

## Step 2: Parallel Count with xargs -P

Repeat the count using `xargs -P$(nproc)` to parallelize across all CPU cores.

```bash
echo "=== Step 2: Parallel Count (xargs -P) ==="
NCPUS=$(nproc)
echo "Available CPUs: $NCPUS"

XARGS_START=$(date +%s%N)
XARGS_TOTAL=$(find /tmp/lab03_logs -name '*.log.gz' -print0 \
  | xargs -0 -P"$NCPUS" -I{} sh -c 'zcat {} | grep -cF ERROR || echo 0' \
  | awk '{s+=$1} END{print s}')
XARGS_END=$(date +%s%N)
XARGS_MS=$(( (XARGS_END - XARGS_START) / 1_000_000 ))

echo "Total ERROR lines (xargs -P$NCPUS): $XARGS_TOTAL"
echo "Time (xargs -P):                    ${XARGS_MS} ms"

# Validate
if [[ "$SERIAL_TOTAL" -eq "$XARGS_TOTAL" ]]; then
  echo "Counts match: ✓"
else
  echo "WARNING: Counts differ! Serial=$SERIAL_TOTAL xargs=$XARGS_TOTAL"
fi
```

---

## Step 3: Parallel Count with GNU parallel

If GNU parallel is installed, run a third measurement using `parallel -j$(nproc)` with a progress bar.

```bash
echo "=== Step 3: Parallel Count (GNU parallel) ==="

if ! command -v parallel &>/dev/null; then
  echo "GNU parallel not installed. Install: sudo apt install parallel"
  echo "Skipping this step. Step 2 (xargs) already demonstrates parallelism."
  PARALLEL_MS=$XARGS_MS
else
  PARALLEL_START=$(date +%s%N)
  PARALLEL_TOTAL=$(find /tmp/lab03_logs -name '*.log.gz' -print0 \
    | parallel -0 -j"$NCPUS" "zcat {} | grep -cF ERROR || echo 0" \
    | awk '{s+=$1} END{print s}')
  PARALLEL_END=$(date +%s%N)
  PARALLEL_MS=$(( (PARALLEL_END - PARALLEL_START) / 1_000_000 ))

  echo "Total ERROR lines (parallel -j$NCPUS): $PARALLEL_TOTAL"
  echo "Time (parallel):                       ${PARALLEL_MS} ms"

  if [[ "$SERIAL_TOTAL" -eq "$PARALLEL_TOTAL" ]]; then
    echo "Counts match: ✓"
  else
    echo "WARNING: Counts differ! Serial=$SERIAL_TOTAL parallel=$PARALLEL_TOTAL"
  fi
fi
```

---

## Step 4: Speedup Analysis and Amdahl's Law

Calculate the speedup factor and efficiency. Then explain the gap between measured and theoretical.

```bash
echo "=== Step 4: Speedup Analysis ==="
NCPUS=$(nproc)
BEST_PAR_MS=${XARGS_MS}   # Use xargs result; replace with PARALLEL_MS if lower

echo ""
printf "%-35s %8s ms\n" "Serial (for loop):"             "${SERIAL_MS}"
printf "%-35s %8s ms\n" "Parallel (${NCPUS} workers):"   "${BEST_PAR_MS}"

SPEEDUP=$(echo "scale=2; $SERIAL_MS / $BEST_PAR_MS" | bc 2>/dev/null || echo "N/A")
EFFICIENCY=$(echo "scale=1; 100 * $SERIAL_MS / ($BEST_PAR_MS * $NCPUS)" | bc 2>/dev/null || echo "N/A")

printf "%-35s %8s×\n"  "Speedup:"              "${SPEEDUP}"
printf "%-35s %8s%%\n" "Parallel efficiency:"  "${EFFICIENCY}"
printf "%-35s %8s×\n"  "Theoretical maximum:"  "${NCPUS}"

echo ""
echo "=== Amdahl's Law Analysis ==="
echo ""
echo "Amdahl's Law:  Speedup(N) = 1 / (s + p/N)"
echo "where s = serial fraction, p = parallel fraction = (1 - s)"
echo ""
echo "If we achieved ${SPEEDUP}× with ${NCPUS} cores, implied serial fraction:"
python3 << PYEOF
s = ${SPEEDUP}
n = ${NCPUS}
# Solve: s_frac = (1/speedup - 1/n) / (1 - 1/n)
try:
    s_frac = (1/s - 1/n) / (1 - 1/n)
    p_frac = 1 - s_frac
    max_speedup = 1 / s_frac if s_frac > 0 else float('inf')
    print(f"  Observed speedup    : {s:.2f}x")
    print(f"  Implied serial %    : {s_frac*100:.1f}%")
    print(f"  Implied parallel %  : {p_frac*100:.1f}%")
    print(f"  Theoretical max (∞ cores): {max_speedup:.1f}x")
except (ZeroDivisionError, ValueError):
    print(f"  Could not compute Amdahl fractions from speedup={s}, cores={n}")
PYEOF
```

---

## Step 5: Identify the Bottleneck — CPU vs I/O

Run `iostat -x 1 5` during a parallel execution to observe whether the disk or the CPU is saturated.

```bash
echo "=== Step 5: I/O vs CPU Bottleneck Analysis ==="

# Check for iostat
if ! command -v iostat &>/dev/null; then
  echo "iostat not found. Install: sudo apt install sysstat"
  echo "Skipping iostat measurement — performing CPU check with top instead."
  # Fallback: run parallel in background and sample CPU
  find /tmp/lab03_logs -name '*.log.gz' -print0 \
    | xargs -0 -P"$(nproc)" -I{} sh -c 'zcat {} | grep -cF ERROR || echo 0' > /dev/null &
  PARALLEL_BG=$!
  echo "Sampling CPU during parallel execution..."
  top -bn2 | grep '%Cpu' | tail -1
  wait $PARALLEL_BG
else
  echo "Running parallel count in background while iostat samples I/O..."
  find /tmp/lab03_logs -name '*.log.gz' -print0 \
    | xargs -0 -P"$(nproc)" -I{} sh -c 'zcat {} | grep -cF ERROR || echo 0' > /dev/null &
  PARALLEL_BG=$!

  echo ""
  echo "iostat -x 1 (5 samples during parallel execution):"
  iostat -x 1 5 2>/dev/null | grep -E '(Device|sda|vda|nvme|Device Name)' | head -15
  wait $PARALLEL_BG
fi
```

**How to interpret iostat output:**

| Column | Meaning | Bottleneck indicator |
|---|---|---|
| `%util` | % of time device was busy | > 90% = I/O saturated |
| `await` | Average I/O wait time (ms) | > 10ms on SSD = high I/O pressure |
| `r/s` | Read operations per second | Very high if disk is the limit |
| `rMB/s` | Read throughput (MB/s) | Near disk max = I/O bottleneck |

**Rule:** If `%util ≈ 100%` during parallel execution, the bottleneck is the disk — adding more CPU cores won't help. If `%util < 50%` but CPUs show 100%, the bottleneck is CPU/decompression.

---

## Step 6: Written Analysis

Answer these three questions in your own words (write in this section or in a separate markdown file):

1. **Your measured speedup was `___×`. The theoretical maximum with `___ cores` is `___×`. What is the percentage efficiency?**

   *(Fill in from Step 4 output.)*

2. **Based on the iostat output from Step 5, was your workload I/O-bound or CPU-bound?**
   
   - If `%util > 80%`: "The workload is I/O-bound. Each zcat must read a compressed file from disk; with N workers reading N files simultaneously, the disk becomes the shared bottleneck. Adding more CPU cores would not improve throughput — we need faster storage (NVMe) or a pre-decompressed dataset."
   - If `%util < 50%`: "The workload is CPU-bound. zcat (decompression) and grep are consuming CPU cycles, not disk bandwidth. Speedup scales closer to the core count. Diminishing returns appear from process fork overhead and result aggregation."

3. **For which workloads is xargs -P more appropriate than GNU parallel?**
   
   *(Hint: Consider input parsing, structured output, per-job timeouts, retries, and disk I/O vs CPU balance.)*

---

## Cleanup

```bash
rm -rf /tmp/lab03_logs
echo "Cleanup complete."
```

---

## Verification

You have successfully completed Lab 03 if you can answer:

1. What is the unit of `speedup`? What value would indicate perfect linear scaling?  
   *(Answer: Dimensionless ratio. Perfect scaling = speedup equals core count, e.g., 8× with 8 cores)*

2. In Amdahl's Law, what happens to maximum speedup as the serial fraction approaches 0%?  
   *(Answer: Speedup approaches infinity — you are limited only by the number of cores)*

3. If `iostat` shows `%util = 98%` during your parallel run, what is the most effective optimization?  
   *(Answer: Reduce I/O — pre-decompress files, use a faster disk (NVMe vs HDD), or process files on a RAM tmpfs)*

---

## Challenge Extension (Optional)

Design an experiment to determine the **optimal -j value** (number of parallel workers) for your hardware, not just using `$(nproc)`. Write a loop that tries `-j 1, 2, 4, 8, 16, 32` and plots speedup vs worker count. Observe where speedup plateaus or even decreases (due to I/O contention exceeding the gains from parallelism).

```bash
# Skeleton:
for J in 1 2 4 8 16 32; do
  if [[ $J -gt $(( $(nproc) * 2 )) ]]; then break; fi
  START=$(date +%s%N)
  find /tmp/lab03_logs -name '*.log.gz' -print0 \
    | xargs -0 -P$J -I{} sh -c 'zcat {} | grep -cF ERROR || echo 0' > /dev/null
  END=$(date +%s%N)
  MS=$(( (END - START) / 1_000_000 ))
  SPEEDUP=$(echo "scale=2; $SERIAL_MS / $MS" | bc)
  printf "j=%-4d  %6d ms  speedup=%.2f×\n" $J $MS $SPEEDUP
done
```

---

## Key Takeaways

- Parallelism helps only when the bottleneck is CPU. I/O-bound workloads require faster storage, not more cores.
- **Amdahl's Law:** Maximum speedup is bounded by the serial fraction. A 10% serial fraction caps speedup at 10× regardless of core count.
- **Practical speedups** for log-counting with `xargs -P` on compressed files: typically 2–5× even with 16+ cores, due to gzip decompression being I/O-limited on HDDs.
- **GNU parallel** advantages over `xargs -P`: better progress tracking (`--bar`), per-job timeouts (`--timeout`), structured output ordering (`--keep-order`), and retry logic (`--retries`).
- The optimal `-j` value is hardware-dependent — always measure empirically rather than defaulting to `$(nproc)`.
