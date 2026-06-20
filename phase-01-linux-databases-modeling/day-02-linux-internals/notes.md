---
title: day-02-streams
phase: phase-01-linux-databases-modeling
day: 2
difficulty: advanced
estimated_hours: 8
version: 2026.1
tags:
  - shell
  - commands
prerequisites:
  - day-01-linux
last_updated: 2026-05-24T22:10:00Z
---

# Advanced Notes on Stream Processing

This document is a reference for the internal workings of `awk`, `sed`, `sort`, and `pv`, not a repetition of the README. Use it to deepen your understanding.

## 1. `awk` Internal Loop

Awk is a streaming interpreter. Its execution model:

1. `BEGIN` block executes once before reading input.
2. For each input line:
   - Split into fields based on `FS` (field separator).
   - Evaluate each pattern (`/regex/`, `$2 == "value"`).
   - Execute corresponding action blocks.
   - `$0` is the raw line, `$1`..`$NF` are fields.
3. `END` block executes after all input.

**Memory** – Awk stores all variables in memory. Using large associative arrays can cause OOM.

## 2. `awk` Field Splitting

- Default `FS` is any whitespace (space or tab) – multiple separators treated as one.
- With `-F,`, the separator is a single comma; empty fields are preserved.
- To treat multiple commas as one, use `-F '[,]+'` (regex).

## 3. `sed` Pattern Space and Hold Space

Sed maintains two buffers:
- **Pattern space**: current line (without newline) after applying `s///` etc.
- **Hold space**: auxiliary buffer for storing data.

Common commands using hold space:
- `h` – copy pattern space to hold space.
- `H` – append pattern space to hold space.
- `g` – copy hold space to pattern space.
- `G` – append hold space to pattern space.
- `x` – exchange pattern and hold spaces.

Example: reverse lines of a file

```bash
sed -n '1h; 1!H; ${ g; p }' file
```

## 4. `sort` External Sorting Algorithm

When data does not fit in memory (`-S` limit), `sort` performs an external merge sort:

1. Read input until memory buffer is full.
2. Sort the chunk in memory (using quicksort or merge sort).
3. Write the sorted chunk to a temporary file.
4. Repeat until all input is read.
5. Perform a k‑way merge on the temporary files using a heap.
6. Output the merged result.

The number of temporary files is roughly `(input size) / (memory limit)`. Too many files cause I/O thrashing.

## 5. `pv` Implementation

`pv` (Pipe Viewer) inserts itself into a pipeline and measures data rates. It uses:
- `select()` or `poll()` to read from stdin and write to stdout.
- A timer (SIGALRM) to update the display every second.
- `splice()` if available for zero‑copy transfer.

## 6. Signal Handling in Pipelines

When a process dies in a pipeline, the kernel sends `SIGPIPE` to any process that tries to write to the broken pipe. Default action: terminate. To ignore:

```bash
trap '' PIPE
```

But this can lead to runaway processes.

## 7. Buffer Modes

Stdio buffers have three modes:
- **Unbuffered** (`_IONBF`) – every I/O operation is a syscall.
- **Line‑buffered** (`_IOLBF`) – flush on newline.
- **Full‑buffered** (`_IOFBF`) – flush when buffer fills.

`stdbuf` changes these for any command that uses stdio.

## 8. Things to Remember (Deep)

- Awk’s `NF` is the number of fields; `$NF` is the last field.
- Sed’s `n` (next) prints current pattern space and reads next line.
- `sort -u` uses the same algorithm as `uniq` but on sorted input; `uniq` is slightly faster if input is already sorted.
- `xargs -P` uses fork; each subprocess may inherit the parent’s open file descriptors.
- `parallel` is more resource‑efficient because it can reuse one shell for multiple commands.
