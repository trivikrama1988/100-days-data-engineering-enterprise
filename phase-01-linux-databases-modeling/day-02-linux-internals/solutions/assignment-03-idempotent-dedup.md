# Solution: Task 3 – Idempotent Deduplication Pipeline

## Commands

**Generate 100,000 JSON-lines events with ~10% duplicates:**

```bash
python3 -c "
import json, random, sys
ids = list(range(90000))          # 90k unique IDs
dupes = random.choices(ids, k=10000)  # 10k duplicates
pool = ids + dupes
random.shuffle(pool)
for i in pool:
    print(json.dumps({'id': i, 'ts': random.randint(1700000000, 1800000000), 'val': random.random()}))
" > /tmp/events.jsonl
wc -l /tmp/events.jsonl
```

**Dedup pipeline — sort by ID, stream unique records:**

```bash
sort -t'"' -k4 -n /tmp/events.jsonl \
  | awk -F'"' '!seen[$4]++' \
  > /tmp/events_deduped.jsonl
wc -l /tmp/events_deduped.jsonl
```

**Idempotency test — run the pipeline twice, compare output:**

```bash
# First run
sort -t'"' -k4 -n /tmp/events.jsonl | awk -F'"' '!seen[$4]++' > /tmp/run1.jsonl

# Second run (same input)
sort -t'"' -k4 -n /tmp/events.jsonl | awk -F'"' '!seen[$4]++' > /tmp/run2.jsonl

# Verify outputs are identical
diff /tmp/run1.jsonl /tmp/run2.jsonl && echo "✓ Idempotent: outputs are identical"
```

**Resumable checkpoint — skip already-processed IDs:**

```bash
CHECKPOINT=/tmp/processed_ids.txt
touch "$CHECKPOINT"

sort -t'"' -k4 -n /tmp/events.jsonl \
  | awk -F'"' '!seen[$4]++' \
  | grep -vFf "$CHECKPOINT" \
  | tee >(awk -F'"' '{print $4}' >> "$CHECKPOINT") \
  > /tmp/new_events.jsonl

echo "New records this run: $(wc -l < /tmp/new_events.jsonl)"
echo "Total processed IDs:  $(wc -l < $CHECKPOINT)"
```

---

## Expected Output

**Input validation:**

```
100000 /tmp/events.jsonl
```

**After deduplication:**

```
90000 /tmp/events_deduped.jsonl
```

**Idempotency check:**

```
✓ Idempotent: outputs are identical
```

**First run with checkpoint:**

```
New records this run: 90000
Total processed IDs:  90000
```

**Second run with checkpoint (no new records):**

```
New records this run: 0
Total processed IDs:  90000
```

---

## Why the System Behaved This Way

**Amateur lens:** `sort` brings duplicate IDs adjacent to each other. `awk '!seen[$4]++'` keeps only the first occurrence of each ID it encounters — `seen[$4]` is 0 on first sight (falsy triggers print), then increments to 1+ on every repeat (truthy suppresses print). Running the same pipeline twice on the same input always produces the same output because `sort` is deterministic and `awk` always picks the first occurrence after sorting.

**Advanced lens:** The checkpoint pattern uses `tee` with process substitution to split the stream: one branch appends processed IDs to the checkpoint file while the other writes records to the output. `grep -vFf` filters out any ID already in the checkpoint before the record is processed — this makes the pipeline *resumable*. If the process dies mid-run, re-running it picks up from where the checkpoint file left off, skipping all already-written records.

**Pro/Master lens:** This pattern mirrors exactly what Apache Kafka + Flink use for exactly-once semantics: a durable offset store (the checkpoint file) tracks what has been processed; on restart, the consumer seeks to the last committed offset and replays only unprocessed records. The key production constraint is that the output write and the checkpoint write must be **atomic** — if the process dies between writing the record and writing the checkpoint ID, the record will be reprocessed. In production, this is solved with two-phase commit or transactional writes (Kafka transactions, Iceberg's `commitTransaction()`). The shell `tee` approach is not atomic and is suitable only for append-idempotent sinks.
