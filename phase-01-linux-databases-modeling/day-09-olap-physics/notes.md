---
title: "OLAP Physics Notes"
day: 9
---

# Key Concepts

| Term | Meaning |
|------|---------|
| OLTP | Online Transaction Processing – many small writes |
| OLAP | Online Analytical Processing – large reads, aggregations |
| Columnar | Stores each column separately |
| MPP | Massively Parallel Processing – many nodes share work |
| Vectorised | Process batches of rows, not one by one |
| Parquet | Popular columnar file format for data lakes |
| ORC | Optimised Row Columnar – similar to Parquet |

## Compression Types

- **Dictionary**: Map `'USA'→1, 'Canada'→2` – good for low cardinality.
- **Run‑length**: `AAAABBB` → `(A,4)(B,3)` – good for sorted data.
- **Delta**: Store differences between successive values – good for timestamps.

## When to Use Which

- **OLTP**: PostgreSQL, MySQL, Oracle, SQL Server
- **OLAP**: BigQuery, Redshift, Snowflake, ClickHouse, DuckDB
- **Lake format**: Parquet, ORC, Avro (row)

## Python: Read Parquet with Pandas

```python
import pandas as pd
df = pd.read_parquet('sales.parquet')
print(df.groupby('region')['amount'].sum())
```

## Things to remember

-  Columnar reduces I/O but increases read amplification for wide rows.
-  MPP shines when data is evenly distributed.
-  Vectorised execution can be 10x faster than tuple‑at‑a‑time.
-  Always partition large tables by a filter column (e.g., date).