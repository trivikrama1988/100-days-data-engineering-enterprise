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
# Comprehensive Command Reference

This is an extended reference of shell commands for stream processing, including edge cases and advanced flags.
## 1. `grep`

| Flag | Description |
|------|-------------|
| `-F` | Fixed strings (no regex) – faster. |
| `-P` | Perl‑compatible regex (PCRE). |
| `-o` | Print only the matching part. |
| `-q` | Quiet; return exit code only. |
| `-l` | List filenames of matches. |
| `-L` | List filenames without matches. |
| `-r` | Recursive directory search. |
| `--include=*.log` | Only search certain files. |
| `--exclude-dir=node_modules` | Skip directories. |

## 2. `sed`

| Command | Meaning |
|---------|---------|
| `s/old/new/g` | Substitute global. |
| `s/old/new/2` | Substitute second occurrence. |
| `y/abc/ABC/` | Transliterate characters. |
| `d` | Delete line. |
| `p` | Print line (usually with `-n`). |
| `w file` | Write line to file. |
| `r file` | Read and insert file. |
| `=` | Print line number. |
| `q` | Quit. |

## 3. `awk`

| Built‑in Variable | Meaning |
|-------------------|---------|
| `FS` | Input field separator. |
| `OFS` | Output field separator. |
| `RS` | Record separator (default newline). |
| `ORS` | Output record separator. |
| `NR` | Current record number (across all files). |
| `FNR` | Record number in current file. |
| `NF` | Number of fields. |
| `$0` | Whole line. |
| `$NF` | Last field. |

| Common Patterns | Example |
|-----------------|---------|
| Range | `NR==10, NR==20` |
| Begin/End | `BEGIN{...} END{...}` |
| Next file | `nextfile` (skip rest of file) |
| Print with format | `printf "%s %d\n", $1, $2` |

## 4. `sort`

| Flag | Effect |
|------|--------|
| `-t,` | Field separator (comma). |
| `-k2,2` | Sort by second field only. |
| `-rn` | Reverse numeric. |
| `-h` | Human‑readable (1K, 2G). |
| `-V` | Version sort. |
| `--stable` | Stable sort (preserves order of equal keys). |
| `--compress-program=gzip` | Compress temp files. |

## 5. `uniq`

| Flag | Effect |
|------|--------|
| `-c` | Count occurrences. |
| `-d` | Only print duplicate lines. |
| `-u` | Only print unique lines. |
| `-f 2` | Skip first 2 fields. |
| `-s 10` | Skip first 10 characters. |

## 6. `xargs`

| Flag | Effect |
|------|--------|
| `-n 10` | Max 10 arguments per command. |
| `-P 4` | Run 4 processes in parallel. |
| `-I {}` | Replace `{}` with argument. |
| `-0` | Null‑delimited input (for `find -print0`). |
| `-x` | Exit if command line is too long. |

## 7. `parallel`

| Flag | Effect |
|------|--------|
| `-j+0` | Use all CPUs. |
| `--eta` | Show estimated completion. |
| `--dry-run` | Print commands without executing. |
| `--bar` | Show progress bar. |
| `--halt-on-error 2` | Stop if any job fails. |
| `--results outputdir` | Save output per job. |

## 8. `pv`

| Flag | Effect |
|------|--------|
| `-s 10G` | Assume total size 10GB (for ETA). |
| `-l` | Count lines instead of bytes. |
| `-cN label` | Label for progress. |
| `-L 10M` | Limit throughput to 10MB/s. |
| `-W` | Wait until first byte to show progress. |

## 9. Utility Commands

```bash
# Check if a command exists
type -p command

# Time a pipeline with high precision
/usr/bin/time -v bash -c 'cmd1 | cmd2'

# Count lines, words, characters
wc -l file
```

## 10. Parallel Processing Patterns

```bash
# Process files with 4 cores, keep order
parallel -k --line-buffer 'process {}' ::: inputs.txt

# Distribute lines from stdin
seq 100 | parallel -j10 'echo {}'
```

## 11. Debugging Flags

```bash
# Trace shell expansion
set -x

# Check exit status of each command
set -euo pipefail

# Simulate pipeline without executing
echo "cat file | grep pattern" | bash -n
```

## 12. Cross‑Platform Notes

- On macOS, `sed -i` requires an argument: `sed -i '' 's/old/new/g' file`.
- `parallel` is not installed by default; use `brew install parallel`.
- `pv` is not installed by default; use `brew install pv`.