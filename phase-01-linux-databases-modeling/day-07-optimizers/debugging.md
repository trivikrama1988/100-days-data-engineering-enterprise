---
title: "Debugging Optimizer Issues"
phase: "phase-01-linux-databases-modeling"
day: 7
---

# Debugging: Misestimates, Wrong Join Order

## Scenario 1: Nested Loop on Large Table

**Symptom**: Plan shows nested loop, but `actual rows` are 1M, not 100.

**Cause**: Underestimated cardinality of filter.

**Diagnostic**: Compare `rows` estimate vs `actual` in `EXPLAIN ANALYZE`.

**Fix**: Update statistics, increase `default_statistics_target` for the column.

## Scenario 2: Index Not Used

**Symptom**: Sequential scan on large table despite index.

**Cause**: `random_page_cost` too high relative to `seq_page_cost` (common on SSDs). Or query not selective.

**Fix**: Set `random_page_cost = 1.1` (for SSD). Or add hint (`SET enable_seqscan=OFF` temporarily).

## Scenario 3: Wrong Join Order

**Symptom**: Join order causes massive intermediate rows.

**Cause**: Statistics correlation.

**Fix**: Use CTEs to force materialization (`WITH` materialized) or set `join_collapse_limit`.

## Scenario 4: Parameter Sniffing (SQL Server, Oracle)

**Symptom**: Query runs fast for some parameters, slow for others.

**Cause**: Optimizer uses first‑encountered parameter value to build plan.

**Fix**: Use `OPTION (RECOMPILE)` or `OPTIMIZE FOR UNKNOWN`.

## Tools

- `auto_explain` module (PostgreSQL) – logs plans of slow queries.
- `pg_stat_statements` – aggregates plan performance.
- MySQL `slow_query_log` with `log_queries_not_using_indexes`.