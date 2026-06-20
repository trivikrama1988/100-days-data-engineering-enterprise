---
title: "Optimizer Behavior & Cost Models"
phase: "phase-01-linux-databases-modeling"
day: 7
difficulty: "advanced"
estimated_hours: 8
tags: [cbo, query-optimizer, statistics, postgresql, oracle]
---

# Day 7: Optimizer Behavior & Cost Models

The query optimizer is the most sophisticated component of a database engine. It transforms SQL into a physical execution plan by estimating the cost of millions of alternatives. This module teaches you how the cost model works, how statistics drive cardinality estimates, and how to diagnose plan regressions.

## 1. Cost Components

The optimizer assigns costs to each operation:

- **I/O cost**: sequential vs random block reads.
- **CPU cost**: processing rows, evaluating expressions.
- **Network cost** (for distributed queries).

Constants are calibrated for hardware:

| Parameter | Default (PostgreSQL) | When to change |
|-----------|----------------------|----------------|
| `seq_page_cost` | 1.0 | Never (baseline) |
| `random_page_cost` | 4.0 | Set to 1.1 for SSD/NVMe |
| `cpu_tuple_cost` | 0.01 | Rarely |
| `cpu_index_tuple_cost` | 0.005 | Rarely |

## 2. Statistics

The optimizer needs:
- Number of rows in table (`reltuples`).
- Number of distinct values (`n_distinct`).
- Most common values (MCV) and histograms.

**PostgreSQL**: `pg_statistic` table, updated by `ANALYZE`. Default statistics target = 100.

**InnoDB**: sampled from index pages, updated by `ANALYZE TABLE`.

## 3. Join Strategies

- **Nested Loop**: for small outer rows, requires inner index. Cost: `O(outer * inner_access)`.
- **Hash Join**: builds hash table from one input, great for large equijoins. Cost: `O(outer + inner)`.
- **Merge Join**: requires sorted inputs. Cost: `O(outer + inner)` if both sorted.

## 4. Cardinality Estimation Misestimates

Wrong estimates lead to catastrophic plan choices (e.g., nested loop on 10M rows).

**Causes**:
- Stale statistics (no recent `ANALYZE`).
- Correlated columns (e.g., `city = 'NY'` AND `state = 'NY'`).
- Uniformity assumption (when data is heavily skewed).

## 5. Reading EXPLAIN

```sql
EXPLAIN (ANALYZE, BUFFERS, TIMING) SELECT * FROM orders WHERE amount > 1000;
```

Key fields:
- `actual time` (ms) – real execution time per node.
- `rows` estimate vs `actual` – if far apart, statistics are stale.
- `buffers: shared hit` (cache) vs `read` (disk I/O).
- `Planning Time` and `Execution Time`.

## 6. Fixing Misestimates

```sql
-- Increase statistics target for skewed column
ALTER TABLE orders ALTER COLUMN amount SET STATISTICS 500;
ANALYZE orders;

-- Force a specific join strategy (PostgreSQL)
SET enable_hashjoin = OFF;
SET enable_nestloop = OFF;
```

## 7. Monitoring Plan Changes

Use `pg_stat_statements` to track queries with high variance in execution time.

```sql
SELECT query, mean_exec_time, stddev_exec_time
FROM pg_stat_statements
WHERE stddev_exec_time / mean_exec_time > 2;
```

## 8. Architectural Assessment

1. You have a query that joins a 10‑row lookup table with a 100M‑row fact table. The optimizer chooses a nested loop, which is correct, but it takes 2 minutes. `EXPLAIN ANALYZE` shows that each lookup causes an index scan that returns 10,000 rows instead of the expected 1. What is the most likely cause? Propose two fixes.

2. A BI dashboard runs the same query every minute. After a bulk load, the query suddenly switches from a hash join to a nested loop and times out. You have no control over the application. How can you force the original plan without changing code? Explain the risks.

---

*End of Day 7 module. The optimizer is only as good as its statistics. Run `ANALYZE` after bulk changes, and increase statistics targets on columns used in `WHERE` clauses with skewed distribution.*