---
title: "Debugging OLAP Performance"
day: 9
---

# Debugging OLAP Performance

## Scenario 1: Query is slow despite columnar storage

**Symptom**: `SELECT * FROM huge_table` takes minutes.

**Cause**: Selecting all columns defeats columnar benefit. You're reading every column.

**Fix**: Only select needed columns. Use `EXPLAIN` to see scanned bytes.

## Scenario 2: Parquet file has many small row groups

**Symptom**: Scanning is slow, many I/O operations.

**Cause**: Default row group size too small (e.g., 1000 rows per group).

**Fix**: Increase `row_group_size` to 100,000+ when writing.

## Scenario 3: High memory usage during aggregation

**Symptom**: Query crashes with OOM.

**Cause**: The engine tried to do in‑memory aggregation on a huge group (e.g., `GROUP BY` on high‑cardinality column).

**Fix**: Enable disk‑spilling (e.g., DuckDB `PRAGMA memory_limit='4GB'`).

## Scenario 4: Data skew in MPP

**Symptom**: One worker takes much longer than others.

**Cause**: Partition key is skewed (e.g., `user_id` where one user has 90% of data).

**Fix**: Use salted distribution or repartition with a different key.

## Scenario 5: Poor compression

**Symptom**: Parquet file size almost as large as CSV.

**Cause**: Data is not sorted before writing, ruining run‑length encoding.

**Fix**: Sort by high‑cardinality column before writing Parquet.

## Tools

- `parquet-tools inspect` – see row groups, compression ratios.
- `duckdb` with `.explain` – see execution plan.
- `clickhouse` with `EXPLAIN indexes=1` – see which indexes (zone maps) were used.