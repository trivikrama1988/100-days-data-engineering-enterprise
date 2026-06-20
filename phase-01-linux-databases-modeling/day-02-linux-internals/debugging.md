---
title: day-02-streams
phase: phase-01-linux-databases-modeling
day: 2
difficulty: advanced
estimated_hours: 8
version: 2026.1
tags:
  - shell
  - debugging
prerequisites:
  - day-01-linux
last_updated: 2026-05-24T22:15:00Z
---

# Debugging Stream Pipelines – In‑Depth Scenarios

This document provides detailed troubleshooting workflows for common pipeline failures.

## Scenario 1: Pipeline Hangs After Processing Partial Data

**Symptom**: Pipeline runs for a while, then stops. Ctrl+C kills it, but no error.

**Cause**: A stage is waiting for input that will never arrive. For example, `sort` in a pipeline will not produce output until it has received EOF from its input.

**Diagnosis**: Run `ps auxf` to see process states. `sort` will be in `S` (sleep) reading input. Check `lsof` to see if the previous stage still has the pipe open.

**Fix**: Ensure the previous stage is not blocking on something else (e.g., waiting for a lock). Use `set -o pipefail` and check exit codes.

## Scenario 2: `xargs` Fails with “Argument list too long”

**Symptom**: `xargs` exits with error.

**Cause**: The total length of arguments exceeds `ARG_MAX` (typically 2MB on Linux). This can happen if `xargs` is building a single command with many filenames.

**Diagnosis**: `getconf ARG_MAX` shows the limit. `xargs -n` limits number of arguments per command.

**Fix**:
```bash
find . -name '*.log' -print0 | xargs -0 -n 1000 grep 'ERROR'
```

## Scenario 3: `sort` Uses All Memory and Crashes

**Symptom**: OOM killer terminates `sort`.

**Cause**: `sort` tries to sort entirely in memory if it estimates that the dataset fits. But if the dataset is larger than RAM, it may still attempt to allocate memory.

**Diagnosis**: `sort -S` limits memory. Default is 90% of available memory.

**Fix**: Explicitly set `sort -S 80%` or an absolute size like `-S 2G`.

## Scenario 4: `awk` Script Runs Extremely Slowly

**Symptom**: Awk takes minutes to process a 1GB file.

**Cause**: Awk is a streaming engine, but if you use `getline` incorrectly or allocate large arrays, it can become slow. Also, regular expression complexity can cause backtracking.

**Diagnosis**: Use `awk --profile` (GNU awk) to see where time is spent.

**Fix**: Rewrite regex to avoid nested quantifiers. Replace `getline` loops with built‑in patterns.

## Scenario 5: Pipeline Produces Correct Output but Non‑Zero Exit Code

**Symptom**: Pipeline works but `$?` is non‑zero.

**Cause**: A stage failed before EOF. For example, `grep` returns 0 if match, 1 if no match, 2 on error. `set -o pipefail` makes the pipeline return the exit code of the first failing stage.

**Fix**: Check exit codes: `echo ${PIPESTATUS[@]}` (bash) to see each stage’s status.

## Scenario 6: `pv` Shows Very Slow Transfer Even Though Disk Is Fast

**Symptom**: `pv` reports 10MB/s on an SSD.

**Cause**: The pipeline is line‑buffered – `pv` counts bytes, but the producer is writing small chunks (e.g., `grep` outputs line‑by‑line). Each write causes a context switch.

**Diagnosis**: `strace -c` on the producer shows many small `write()` calls.

**Fix**: Use `stdbuf -o0` to disable buffering, or increase `pv -s` guess, but the real issue is the producer. Use `grep --line-buffered` or `awk '{print; fflush()}'`.

## Scenario 7: Pipeline Stops on First Error (Desired)

**Symptom**: You want the pipeline to stop immediately when any command fails.

**Cause**: By default, shell continues after a failed command in a pipeline.

**Fix**:
```bash
set -o pipefail
``` 
in the shell, or run with `bash -o pipefail -e -c 'cmd1 | cmd2'`

## Scenario 8: Permissions Denied on Named Pipe

**Symptom**: `cat > mypipe` gives “Permission denied”.

**Cause**: Named pipe was created with restrictive permissions.

**Diagnosis**: `ls -l mypipe`.

**Fix**: `chmod 666 mypipe` (if safe) or run both ends as same user.

## Tools and Techniques

- `strace -e read,write -p $PID` – watch syscalls.
- `lsof -p $PID | grep pipe` – see which pipe ends are open.
- `cat /proc/$PID/fdinfo/*` – shows file descriptor flags, including pipe buffer size.
- `bpftrace` – powerful tracing for kernel events, can trace pipe writes.