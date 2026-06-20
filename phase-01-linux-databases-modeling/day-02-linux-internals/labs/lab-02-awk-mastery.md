# Lab 02: awk Mastery
**Estimated Time:** 45–60 minutes  
**Prerequisites:** `awk` (GNU awk recommended), `bash`, `python3`, `/usr/bin/time`  
**Learning Outcome:** Build a complete Apache log analysis pipeline using only `awk`, from raw access logs to ranked aggregations, then profile memory usage.

---

## Setup

Generate a synthetic Apache Combined Log Format access log. This single generator is the source for all subsequent steps.

```bash
LOGFILE=/tmp/lab02_access.log

python3 << 'PYEOF'
import random, time

LOGFILE = '/tmp/lab02_access.log'
IPS      = [f'192.168.{random.randint(0,5)}.{random.randint(1,254)}' for _ in range(200)]
METHODS  = ['GET'] * 7 + ['POST'] * 2 + ['PUT', 'DELETE']
PATHS    = ['/api/users', '/api/products', '/api/orders', '/health',
            '/api/search', '/static/main.js', '/static/app.css',
            '/api/auth/login', '/api/auth/logout', '/admin/dashboard']
STATUSES = [200]*60 + [201]*10 + [301]*5 + [400]*8 + [401]*4 + [403]*3 + [404]*6 + [500]*4
SIZES    = range(512, 65536)

n = 500_000
with open(LOGFILE, 'w') as f:
    for i in range(n):
        ip      = random.choice(IPS)
        method  = random.choice(METHODS)
        path    = random.choice(PATHS)
        status  = random.choice(STATUSES)
        size    = random.randint(512, 65535)
        rt_ms   = random.randint(5, 5000)   # response time in ms
        f.write(f'{ip} - - [15/Jun/2026:10:{i//60000:02d}:{(i//1000)%60:02d} +0000] '
                f'"{method} {path} HTTP/1.1" {status} {size} {rt_ms}\n')

print(f"Generated {n:,} log lines ({open(LOGFILE).seek(0,2)} bytes)")
PYEOF

echo "Log file: $(du -sh $LOGFILE | cut -f1)  |  $(wc -l < $LOGFILE) lines"
```

---

## Step 1: Count Requests by HTTP Status Code

Use `awk` with an associative array and an `END` block to count requests per status code. Sort the results by count descending.

```bash
echo "=== Step 1: Request Count by HTTP Status Code ==="

awk '{
  # Apache Combined Log: field 9 is status code
  # Format: IP - - [date] "METHOD /path HTTP/x.x" STATUS SIZE RT_MS
  status = $9
  count[status]++
}
END {
  for (s in count)
    printf "%s %d\n", s, count[s]
}' /tmp/lab02_access.log | sort -k2 -rn | head -10

echo ""
echo "Expected: 200 should have the most entries (~60% of total requests)"
```

**What you are seeing:** `awk` reads the file once, accumulates counts in the `count[]` associative array keyed by status code, then prints all entries in the `END` block. The external `sort -k2 -rn` sorts by count (field 2) numerically in reverse. This pattern — `awk` for aggregation, `sort` for ordering — is more memory-efficient than loading everything into `sort` with a complex key expression.

---

## Step 2: Average Response Time per Endpoint

Compute mean response time (field 11 in this log format) grouped by endpoint path (field 7). Print top 5 slowest endpoints.

```bash
echo "=== Step 2: Average Response Time by Endpoint ==="

awk '{
  path   = $7
  rt_ms  = $11
  total[path] += rt_ms
  count[path]++
}
END {
  print "Avg_ms Requests Endpoint"
  for (p in total)
    printf "%.1f %d %s\n", total[p]/count[p], count[p], p
}' /tmp/lab02_access.log | sort -k1 -rn | head -5 | \
  awk 'BEGIN{printf "%-10s %-10s %s\n","Avg_ms","Requests","Endpoint"} {printf "%-10s %-10s %s\n",$1,$2,$3}'

echo ""
echo "Key: associative arrays total[] and count[] indexed by path."
echo "awk holds all unique paths in memory — safe here (10 paths), risky at 1M paths."
```

---

## Step 3: Top 10 IPs by Request Count (awk + sort | head)

Identify the most active IP addresses — a standard abuse detection pattern.

```bash
echo "=== Step 3: Top 10 IPs by Request Count ==="

awk '{count[$1]++}
  END {for (ip in count) print count[ip], ip}' /tmp/lab02_access.log \
  | sort -k1 -rn \
  | head -10 \
  | awk '{printf "  %7d requests  %s\n", $1, $2}'

echo ""
echo "Pipeline: awk (count per IP) → sort -rn (rank) → head (top 10)"
```

---

## Step 4: Top 10 IPs Using Only awk (Internal Sort with asorti)

Rewrite Step 3 using only `awk` — no external `sort` or `head`. This requires GNU awk's `asorti()` function to sort an array by value.

```bash
echo "=== Step 4: Top 10 IPs — Pure awk (no external sort) ==="

gawk '{count[$1]++}
END {
  # asorti() sorts an array by VALUE into a new index array
  n = asorti(count, sorted, "@val_num_desc")
  print "Rank  Requests  IP"
  for (i = 1; i <= (n < 10 ? n : 10); i++) {
    printf "  %2d  %7d  %s\n", i, count[sorted[i]], sorted[i]
  }
}' /tmp/lab02_access.log

echo ""
echo "asorti(array, sorted_keys, \"@val_num_desc\") is a GNU awk extension."
echo "The sorted_keys array is populated with keys in descending value order."
```

**What you are seeing:** `asorti()` is GNU awk's built-in sort for associative arrays. While convenient, it holds the entire array in memory before sorting — equivalent to Step 3's `sort` command but without being able to spill to disk. For large cardinality (millions of IPs), the `awk | sort | head` pipeline in Step 3 is safer because `sort` can use external merge sort.

---

## Step 5: Filter and Transform — 5xx Errors with Context

Extract all 5xx error requests and reformat them as structured CSV for downstream analysis.

```bash
echo "=== Step 5: 5xx Error Extraction with awk ==="

awk 'BEGIN {
  print "timestamp,ip,method,path,status,size_bytes,response_ms"
  OFS=","
}
{
  ip     = $1
  # Date field $4 contains "[15/Jun/2026:10:00:00" — strip the bracket
  ts     = substr($4, 2)
  method = substr($6, 2)   # strip leading quote from "GET
  path   = $7
  status = $9
  size   = $10
  rt_ms  = $11

  if (status+0 >= 500) {
    print ts, ip, method, path, status, size, rt_ms
  }
}' /tmp/lab02_access.log | head -8

echo ""
echo "Total 5xx errors:"
awk '$9+0 >= 500 {c++} END{print c}' /tmp/lab02_access.log
```

---

## Step 6: Profile Memory Usage with /usr/bin/time -v

Compare memory consumption between the in-memory awk aggregation (Step 2) and a sort-based approach.

```bash
echo "=== Step 6: Memory Profile ==="

# Check for GNU time
if /usr/bin/time --version &>/dev/null 2>&1; then
  GNU_TIME="/usr/bin/time -v"
else
  GNU_TIME="/usr/bin/time"
  echo "  NOTE: GNU time not detected. Output format may differ."
fi

echo ""
echo "Method A: Pure awk in-memory aggregation"
$GNU_TIME awk '{rt[$7]+=$11; n[$7]++} END{for(p in rt) print p, rt[p]/n[p]}' \
  /tmp/lab02_access.log > /dev/null 2>&1 && \
$GNU_TIME awk '{rt[$7]+=$11; n[$7]++} END{for(p in rt) print p, rt[p]/n[p]}' \
  /tmp/lab02_access.log > /dev/null

echo ""
echo "Method B: sort | streaming awk (constant memory)"
$GNU_TIME bash -c "
  awk '{print \$7, \$11}' /tmp/lab02_access.log | sort -k1,1 | awk '
    \$1 != cur { if (cur) printf \"%s %.1f\n\", cur, total/cnt; cur=\$1; total=0; cnt=0 }
    { total+=\$2; cnt++ }
    END { if (cur) printf \"%s %.1f\n\", cur, total/cnt }
  ' > /dev/null
"

echo ""
echo "Key comparison: check 'Maximum resident set size' between the two methods."
echo "With only 10 unique paths, awk's in-memory approach is fine."
echo "With 10 million unique paths (e.g., user_id), Method A would OOM on a 64 GB machine."
```

---

## Cleanup

```bash
rm /tmp/lab02_access.log
echo "Log file removed."
```

---

## Verification

You have successfully completed Lab 02 if you can answer:

1. In Step 1, what does the `END` block provide that no per-line rule can?  
   *(Answer: Runs once after all input is consumed — used for final aggregation output)*

2. In Step 4, what GNU awk function sorts an associative array by value in descending order?  
   *(Answer: `asorti(array, keys, "@val_num_desc")`)*

3. In Step 6, why does Method B use less peak RAM than Method A for high-cardinality keys?  
   *(Answer: Sort produces groups of consecutive identical keys; awk only holds one group's running total in memory at a time, not all unique keys simultaneously)*

---

## Challenge Extension (Optional)

Extend Step 5 to detect **request rate anomalies**: using a single `awk` program, group requests by IP and minute, then flag any IP that exceeds 100 requests in any single minute. Output the IP, minute, and count.

```bash
# Hint: timestamp field $4 looks like [15/Jun/2026:10:02:33
# Extract the hour:minute portion with substr($4, 14, 5)
# Build a two-level key: count[ip][minute]
```

---

## Key Takeaways

- `awk` is a complete language: its `BEGIN`, per-record rules, and `END` blocks implement the **streaming map-reduce** pattern natively.
- Associative arrays in `awk` are hash maps — insertion and lookup are O(1) amortized, but they hold all keys in RAM simultaneously.
- For unbounded cardinality (millions of unique keys), sort first then use a streaming `awk` that holds only the current group's state.
- `asorti()` is a GNU awk extension; POSIX awk lacks built-in sort — use `awk | sort | head` for portable scripts.
- Field splitting defaults to whitespace collapsing (multiple spaces = one delimiter); use `-F,` for comma-separated data and be aware that CSV with quoted fields requires a proper CSV parser, not `awk -F,`.
