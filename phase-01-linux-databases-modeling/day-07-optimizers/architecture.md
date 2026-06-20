---
title: "Optimizer Behavior & Cost Models"
phase: "phase-01-linux-databases-modeling"
day: 7
difficulty: "advanced"
estimated_hours: 8
tags: [cbo, query-optimizer, statistics, postgresql, oracle]
---

# Architecture: Cost‑Based Optimizer (CBO)

The optimizer transforms SQL into an execution plan by estimating the cost of many possible paths and choosing the cheapest.

## 1. Cost Components

- **I/O cost**: sequential vs random block reads.
- **CPU cost**: processing rows, evaluating expressions.
- **Network cost** (for distributed queries).

Constants are calibrated for hardware.

## 2. Statistics

The optimizer needs:
- Number of rows in table (`reltuples`).
- Number of distinct values (`n_distinct`).
- Most common values (MCV) and histograms.

**PostgreSQL**: `pg_statistic` table, updated by `ANALYZE`. Default statistics target = 100.

**InnoDB**: sampled from index pages, updated by `ANALYZE TABLE`.

## 3. Join Strategies

- **Nested Loop**: for small outer rows, requires inner index.
- **Hash Join**: builds hash table from one input, great for large equijoins.
- **Merge Join**: requires sorted inputs.

```mermaid
flowchart TD
    A[Join candidate] --> B{Is one input small?}
    B -->|Yes| C[Nested Loop]
    B -->|No| D{Are both inputs sorted?}
    D -->|Yes| E[Merge Join]
    D -->|No| F[Hash Join]
```

## 4. Cardinality Estimation

The single most important factor. Wrong estimates lead to catastrophic plan choices (e.g., nested loop on 10M rows).

**Cause of misestimates**:
- Stale statistics.
- Correlated columns.
- Uniformity assumption (when data is skewed).

## 5. Plan Choice Example

```sql
SELECT * FROM orders JOIN customers ON orders.cust_id = customers.id
WHERE orders.amount > 1000;
```

Optimizer estimates:
- Filter selectivity for `amount > 1000` (maybe 1%).
- Then decides join method.

If statistics are old, it may choose a nested loop that takes hours.