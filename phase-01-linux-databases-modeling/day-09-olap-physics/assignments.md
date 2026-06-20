---
title: "OLAP Assignments"
day: 9
---

# Assignments

## 1. Convert CSV to Parquet and Compare Sizes

Generate a 100MB CSV file with random data. Convert to Parquet using Pandas. Report the size reduction and compression ratio.

## 2. Measure Column Projection Performance

Write a DuckDB query that reads 3 columns out of 20 from a large Parquet dataset. Use `.explain` to see how many bytes were scanned. Compare with `SELECT *`.

## 3. Partition a Parquet Dataset

Partition the data by `year` and `month`. Then run a query filtering on a specific month. Use `EXPLAIN` to verify partition pruning.

## 4. Simulate MPP with DuckDB

DuckDB runs single‑node. But you can simulate by partitioning data and using `UNION ALL` across files. Write a query that aggregates across 10 partition files and measure speed.

## 5. Tune Row Group Size

Write the same dataset with `row_group_size=1000`, `10000`, `100000`. Compare query times for a full scan. Explain the trade‑off.

## 6. Investigate Compression

Use `parquet-tools` to inspect compression ratios for different columns. Which column type compresses best? Why?

**Expected output**: A report with measurements and explanations.