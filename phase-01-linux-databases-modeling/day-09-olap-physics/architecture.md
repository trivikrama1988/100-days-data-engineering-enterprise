---
title: "OLTP vs OLAP Architecture"
day: 9
---

# Architecture: Columnar Storage & MPP Engines

## 1. Row vs Column Internals

| Feature | Row Store | Column Store |
|---------|-----------|---------------|
| Write | Append (fast) | Slower, needs to write each column file |
| Read (projection) | Reads entire row | Reads only requested columns |
| Compression | Low (mixed types) | High (same‑type, run‑length) |
| Indexing | B‑tree, hash | Zone maps, bloom filters |

## 2. Parquet File Layout

A Parquet file consists of:
- **Row groups** (set of rows, configurable)
- **Column chunks** (each column in a row group)
- **Pages** (smallest unit of compression)
- **Footer** (metadata, schema, statistics per column chunk)

## 3. MPP Query Execution

```sql
-- Coordinating node parses, optimises, distributes
SELECT region, SUM(sales) FROM fact GROUP BY region;
```

Coordinator:
1. Sends partial aggregation to each worker.
2. Workers scan local partitions, compute partial sums.
3. Coordinator merges results.

## 4. Vectorised vs Tuple‑at‑a‑Time

```python
# Tuple‑at‑a‑time (traditional)
for row in rows:
    if row.year == 2024:
        total += row.amount

# Vectorised (batch processing)
batch = rows[0:1024]
mask = (batch.year == 2024)
total += sum(batch.amount[mask])
```

Vectorised reduces function call overhead and enables SIMD.

## 5. Trade‑offs

- **Row stores** excel at point queries (`WHERE id = 123`) and updates.
- **Column stores** excel at aggregation and scans.
- **Hybrid** (e.g., PostgreSQL with columnar extension) tries to combine both.