---
title: "Optimizer Assignments"
phase: "phase-01-linux-databases-modeling"
day: 7
---

# Assignments

## 1. Analyze a Misestimate

Create a table with 1M rows, one column with skewed distribution (e.g., 90% value A, 10% value B). Run `ANALYZE`. Query `WHERE col = 'B'` – check if estimate matches actual. Increase statistics target to 1000 and re‑analyze. Compare.

## 2. Force Different Join Strategies

Write a query joining three tables. Use `SET enable_hashjoin=OFF` to force nested loop. Compare costs.

## 3. Examine `pg_stats`

Query `pg_stats` for a column with high skew. Examine `most_common_vals` and `histogram_bounds`. Explain how optimizer uses these.

## 4. Simulate Stale Statistics

After bulk insert, run a query without `ANALYZE`. Then run `ANALYZE` and compare plans. Show the difference.

## 5. Tune Cost Constants

Change `random_page_cost` from 4 to 1.1. Re‑run a query that should prefer index scan. Verify plan change. Explain why SSDs change the trade‑off.