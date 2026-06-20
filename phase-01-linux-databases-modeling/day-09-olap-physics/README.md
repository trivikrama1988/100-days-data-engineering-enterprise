---
title: "Advanced Shell & Stream Processing"
phase: "phase-01-linux-databases-modeling"
day: 2
difficulty: "advanced"
estimated_hours: 8
tags: [shell, streams, awk, sed, performance]
---

# Day 2: Advanced Shell & Stream Processing

Data engineers often reach for distributed frameworks like Spark when a single node can process terabytes of logs with simple shell pipelines – if they understand the underlying physics. This module strips away the abstraction and teaches you how to manipulate raw text streams at line speed, using the kernel’s own buffering and scheduling.

By the end of this day, you will be able to explain how Unix pipes work at the kernel level (buffer size, blocking, context switches), use `awk`, `sed`, `grep`, `sort`, `uniq`, `xargs`, and `parallel` to process gigabytes of logs, debug pipeline performance using `pv` and `strace`, and build a production‑grade log parser that runs on a single node before scaling out.

---

## 1. The Unix Pipe: A Kernel‑Managed Circular Buffer

A pipe (`|`) is the original stream processing fabric. The shell creates an in‑kernel buffer (default 64 KB on Linux) and connects the `stdout` of the left command to the `stdin` of the right command.

### 1.1 Pipe Buffer Physics

- **Blocking write**: If the pipe buffer is full, the writing process sleeps until the reader consumes data.
- **Blocking read**: If the pipe is empty, the reading process sleeps until data arrives.
- **Automatic backpressure**: This creates natural flow control – a slow consumer slows down the producer.

### 1.2 Process Forking & Pipeline Construction

For the pipeline `grep ERROR log.txt | awk '{print $2}' | sort | uniq -c`:

1. The shell creates a pipe between each adjacent pair.
2. It forks a child process for each command.
3. For each child, it duplicates the appropriate pipe file descriptor into STDIN or STDOUT using `dup2()`.
4. It executes the command.

All processes run **concurrently**, scheduled by the kernel across available CPU cores.

```mermaid
sequenceDiagram
    participant Shell
    participant Grep as grep process
    participant Awk as awk process
    participant Sort as sort process
    Shell->>Grep: fork + exec
    Shell->>Awk: fork + exec
    Shell->>Sort: fork + exec
    Grep-->>Awk: pipe (stdout → stdin)
    Awk-->>Sort: pipe
    Note over Grep,Sort: All run in parallel, data flows through kernel buffers
```

### 1.3 Pipe Buffer Size Tuning

Default 64 KB works for most workloads. For high‑throughput (hundreds of MB/s), increasing to 1 MB reduces context switches.

```bash
# Check current max
cat /proc/sys/fs/pipe-max-size

# Temporary increase (requires root)
echo 1048576 > /proc/sys/fs/pipe-max-size
```

To affect only a single pipe, use `fcntl(fd, F_SETPIPE_SZ, size)` in a wrapper program.

---

## 2. Standard Streams & Redirection

Every Unix process inherits three file descriptors:

| FD | Name | Default | Typical use |
|----|------|---------|--------------|
| 0 | STDIN | keyboard | reading input |
| 1 | STDOUT | terminal | normal output |
| 2 | STDERR | terminal | error messages |

**Redirections**:

- `command > file` – redirect STDOUT to file (truncate).
- `command >> file` – append STDOUT.
- `command 2> file` – redirect STDERR.
- `command 2>&1` – send STDERR to same place as STDOUT.
- `command < file` – read STDIN from file.

**Named pipes (FIFOs)**:

```bash
mkfifo mypipe
grep ERROR log.txt > mypipe &
awk '{print $2}' < mypipe
```

**Process substitution**:

```bash
diff <(ls dir1) <(ls dir2)
```

Bash creates a named pipe, runs the command inside, and passes the pipe’s path as an argument.

---

## 3. grep – Fast Pattern Matching

```bash
# Basic regex
grep 'ERROR' app.log

# Extended regex, count matches
grep -E 'ERROR|FATAL' app.log -c

# Show context: 2 lines before and after
grep -B2 -A2 'timeout' app.log

# Only first match per file
grep -m1 'WARN' *.log
```

**Production trick**: `grep -F` (fixed strings) is faster than regex; `grep -P` for Perl‑compatible regex.

---

## 4. sed – Stream Editor

```bash
# Replace first occurrence per line
sed 's/foo/bar/' file.txt

# Replace globally
sed 's/foo/bar/g' file.txt

# Delete lines containing "DEBUG"
sed '/DEBUG/d' app.log

# In‑place edit (backup first)
sed -i.bak 's/old/new/g' file.txt
```

**sed’s pattern space**: `sed` reads a line, removes the newline, applies commands, and prints (unless `-n`). The hold space allows storing data across lines.

---

## 5. awk – The Ultimate Text Processor

Awk is a streaming database. It implicitly reads STDIN, splits each line into fields (`$1`, `$2`, …), and applies patterns.

Structure:

```awk
BEGIN { ... }   # runs once before input
/pattern/ { ... }  # runs for matching lines
END { ... }     # runs once after input
```

**Examples**:

```bash
# Print second column
awk '{print $2}' data.txt

# Sum values in first column
awk '{sum+=$1} END {print sum}' numbers.txt

# Conditional (error level > 400)
awk '$4 > 400 {print $0}' http.log

# CSV processing (comma separator, with header)
awk -F, 'NR>1 {sum+=$3} END {print sum}' sales.csv

# Use associative array for counting
awk '{count[$1]++} END {for (k in count) print k, count[k]}' access.log
```

---

## 6. sort & uniq

```bash
# Sort numerically
sort -n numbers.txt

# Sort by second field
sort -k2,2 data.txt

# Unique lines (requires sorted input)
sort file.txt | uniq

# Count duplicates
sort file.txt | uniq -c

# Unique based on first field only
sort -k1,1 file.txt | uniq -f0
```

**External merge sort**: `sort` cannot hold a multi‑gigabyte file in RAM. It reads chunks, sorts them in memory (using `-S` to limit), writes temporary files, then merges them. This is called an external sort.

```bash
# Use 500MB memory buffer and /tmp for temp files
sort -S 500M -T /tmp bigfile > sorted
```

---

## 7. xargs – Build Argument Lists

```bash
# Delete all .tmp files
find . -name '*.tmp' | xargs rm

# Parallel execution (4 processes)
echo file{1..100}.txt | xargs -n1 -P4 gzip

# With placeholder
find . -name '*.log' | xargs -I{} mv {} {}.old
```

**Warning**: `xargs` splits on whitespace by default. Use `-0` for null‑separated input (e.g., from `find -print0`).

---

## 8. parallel – Advanced Parallel Runner

```bash
# Process many files with 8 jobs
parallel -j8 gzip ::: *.log

# Pass arguments from pipe
cat urls.txt | parallel -j10 curl -s {} > /dev/null

# Replace string
parallel --replace 'echo copy {} to backup/{}' ::: file1 file2
```

---

## 9. pv – Pipe Viewer

Monitor pipeline progress when you know the data size.

```bash
# Show rate, ETA, total bytes
pv largefile | gzip > largefile.gz

# Limit rate to 10MB/s
pv -L 10m largefile | gzip

# Also works between stages
pv log.txt | grep ERROR | pv | awk '{print $2}' | pv > out.txt
```

---

## 10. tee – Split Stream to File and STDOUT

```bash
# Save intermediate results while continuing pipeline
grep ERROR app.log | tee errors.log | awk '{print $2}'
```

---

## 11. Debugging Pipelines

### 11.1 Count syscalls with `strace`

```bash
strace -c -f bash -c 'cat largefile | gzip > out.gz'
```

Look for many small `read(2, buf, 1)` – indicates line‑buffering issues. Use `stdbuf` to change:

```bash
stdbuf -o0 command   # disable buffering
```

### 11.2 Measure Throughput

```bash
pv log.txt | grep ERROR | pv > errors.txt
```

### 11.3 Detect SIGPIPE

If a process exits with code 141, it received `SIGPIPE` because it tried to write to a closed pipe. This often happens when a later stage fails.

---

## 12. Engineering Labs

### Lab 1: Measure Pipe Buffer Impact

- Generate 1GB file: `dd if=/dev/urandom of=testfile bs=1M count=1024`.
- Run `strace -c bash -c 'cat testfile | wc -c'` and record number of `read`/`write` syscalls.
- Increase pipe buffer using a small C program (`fcntl` with `F_SETPIPE_SZ`). Re‑run and compare.

### Lab 2: Build a Log Parser

Given a 10GB Apache log, write a pipeline that:
- Filters 5xx errors.
- Extracts the request path.
- Counts occurrences per path.
- Outputs top 10.

### Lab 3: Parallel File Processing

Use `parallel` to compress 100 files (1GB each) in parallel, measure total time vs serial.

### Lab 4: `awk` One‑liners

Solve: given `users.csv` (id,name,age), print average age per city (assume city is third field). Use associative arrays.

---

## 13. Production Context

- **Never parse JSON/XML with grep/awk** – use `jq` or `xmlstarlet`.
- **Avoid `cat file | grep pattern`** – use `grep pattern file` (saves one process and one pipe).
- **For large data (>100GB)**, still use shell for filtering (reduces volume) before handing to Python/Spark.
- **Always quote variables**: `echo "$var"` (prevents word splitting).
- **Use `set -euo pipefail`** at the top of bash scripts to fail early.

---

## 14. Architectural Assessment

1. You have a 50GB CSV file and need to compute the sum of a column. Would you use `awk` or write a Python script? Justify your answer in terms of memory usage and speed.

2. In a long pipeline `A | B | C | D`, you notice that the pipeline blocks even though CPU usage is low. How would you identify which stage is the bottleneck?

3. Your pipeline produces inconsistent output when run on a multi‑core machine vs a single core. What could cause this? How would you make it deterministic?

---

*End of Day 2. Understanding the kernel mechanics of pipes and the streaming philosophy of classic Unix tools will make you orders of magnitude more efficient than reaching for distributed frameworks for every task.*