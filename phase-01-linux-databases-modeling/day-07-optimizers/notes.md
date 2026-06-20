---
title: "Optimizer Notes"
phase: "phase-01-linux-databases-modeling"
day: 7
---

# Key Concepts

| Term | Meaning |
|------|---------|
| Cardinality | Number of rows returned by an operation. |
| Selectivity | Fraction of rows that pass a filter. |
| Cost unit | Arbitrary – compared within plan. |
| MCV | Most Common Values list for skewed columns. |
| Histogram | Distribution of values for equality estimation. |

## PostgreSQL Cost Constants

- `seq_page_cost` = 1.0
- `random_page_cost` = 4.0 (or 1.1 for SSD)
- `cpu_tuple_cost` = 0.01
- `cpu_index_tuple_cost` = 0.005
- `cpu_operator_cost` = 0.0025

## Reading EXPLAIN

- `Seq Scan`: sequential scan.
- `Index Scan`: B‑tree lookup.
- `Bitmap Heap Scan`: read many tuples from heap using bitmap.
- `Nested Loop`: cost proportional to outer rows × inner cost.
- `Hash Join`: build hash once, probe each outer row.

## Things to remember

- Run `ANALYZE` after bulk loads.
- Use `EXPLAIN (ANALYZE, BUFFERS)` to see actual vs estimate.
- Increase `default_statistics_target` for skewed columns.
- Use `pg_hint_plan` extension to force join order (PostgreSQL).
- MySQL: `OPTIMIZER_TRACE` helps debug.