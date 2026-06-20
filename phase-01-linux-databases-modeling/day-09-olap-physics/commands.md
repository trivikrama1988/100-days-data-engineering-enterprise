---
title: "OLAP Commands"
day: 9
---

# Commands: Working with Columnar Data

## 1. Convert CSV to Parquet (Python)

```python
import pandas as pd
df = pd.read_csv('sales.csv')
df.to_parquet('sales.parquet', engine='pyarrow')
```

## 2. Read only specific columns from Parquet

```python
import pandas as pd
df = pd.read_parquet('sales.parquet', columns=['region', 'amount'])
```

## 3. DuckDB – embeddable columnar engine

```sql
-- Install: pip install duckdb
duckdb
CREATE TABLE sales AS SELECT * FROM read_parquet('sales.parquet');
SELECT region, SUM(amount) FROM sales GROUP BY region;
```

## 4. BigQuery SQL (cloud MPP)

```sql
SELECT region, SUM(amount)
FROM `project.dataset.sales`
WHERE date >= '2024-01-01'
GROUP BY region;
```

## 5. Redshift Spectrum – query S3 Parquet

```sql
CREATE EXTERNAL TABLE sales (region varchar, amount decimal)
STORED AS PARQUET
LOCATION 's3://bucket/sales/';
SELECT region, SUM(amount) FROM sales GROUP BY region;
```

## 6. ClickHouse – columnar database

```sql
CREATE TABLE sales (region String, amount Decimal) ENGINE = MergeTree ORDER BY region;
INSERT INTO sales SELECT * FROM file('sales.csv');
SELECT region, sum(amount) FROM sales GROUP BY region;
```

## 7. Check Parquet schema

```python
import pyarrow.parquet as pq
schema = pq.read_schema('sales.parquet')
print(schema)
```

## 8. Compare row vs column performance

Use DuckDB to run the same query on CSV (row) and Parquet (column).

```sql
.timer on
SELECT count(*) FROM 'sales.csv';  -- row store
SELECT count(*) FROM 'sales.parquet'; -- columnar
```

## 9. Partition a Parquet dataset

```python
df.to_parquet('sales_partitioned/', partition_cols=['year', 'month'])
```

## 10. Row group size tuning

```python
df.to_parquet('out.parquet', row_group_size=100000)
```

## Diagnostic: Check Parquet file metadata

```bash
pip install parquet-tools
parquet-tools meta sales.parquet