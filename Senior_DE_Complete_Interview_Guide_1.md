# Senior Data Engineer & Platform Engineer — Interview Preparation Guide
## Principal / Staff Level — Complete Q&A Reference

> **Covers:** SQL · NoSQL · Snowflake · Python · PySpark · Airflow · dbt · Azure · GCP · CI/CD · FastAPI  
> **Level:** Senior → Staff → Principal Data Engineer / Platform Engineer  
> **Style:** Deep architectural answers — the *why* behind every answer is as important as the *what*

---

# PART 1 — SQL, RDBMS & DATABASE INTERNALS

---

## Q1. Explain the difference between a Clustered Index and a Non-Clustered Index. When would you choose each?

**Answer:**

A **clustered index** determines the **physical order of data rows on disk**. Because data can only be stored in one physical order, a table can have exactly one clustered index. In SQL Server, the primary key is clustered by default. In PostgreSQL, there is no true clustered index (the heap is always unordered), though `CLUSTER` can physically reorder rows once.

In MySQL's InnoDB, the primary key is always the clustered index — the B-tree leaf nodes *are* the actual data rows. Secondary indexes store the primary key value and require a second lookup (key lookup) to fetch non-indexed columns.

A **non-clustered index** is a separate B-tree structure whose leaf nodes hold the indexed column values plus a pointer (row locator) to the actual row. Multiple non-clustered indexes can exist per table.

**When to choose:**

| Scenario | Recommendation |
|----------|---------------|
| Column used in range queries (date ranges, sequential IDs) | Clustered index — avoids page jumps during range scans |
| Columns frequently used in `WHERE`, `JOIN`, `ORDER BY` | Non-clustered |
| Covering a specific query without a table lookup | Covering non-clustered index (include all referenced columns) |
| Frequently updated columns | Avoid clustering — updates require physical row movement |

**Production insight:** In high-throughput OLTP systems, using a monotonically increasing surrogate key (e.g., `BIGINT IDENTITY`) as the clustered index avoids **page splits** and **index fragmentation**, which are silent performance killers in write-heavy workloads.

---

## Q2. How does MVCC (Multi-Version Concurrency Control) work? How does it differ from lock-based concurrency?

**Answer:**

**MVCC** maintains **multiple versions of a row** simultaneously, allowing readers to see a consistent snapshot without blocking writers and vice versa. When a row is updated:

1. The old version is kept in an **undo log** (Oracle/MySQL) or **heap** (PostgreSQL).
2. The new version is written with a new transaction ID stamp.
3. Readers use the transaction's **snapshot timestamp** to determine which version is visible to them — they always read the most recent committed version that existed at snapshot start.

**PostgreSQL MVCC specifics:**
- Every row has `xmin` (transaction that inserted) and `xmax` (transaction that deleted/updated).
- A row is visible to a transaction if `xmin` is committed and less than the current transaction's snapshot, and `xmax` is either not committed or greater than the snapshot.
- **Dead tuples** (old versions) accumulate and must be reclaimed by `VACUUM`.

**Lock-based concurrency (2PL — Two-Phase Locking):**
- SQL Server (by default) uses shared locks on reads and exclusive locks on writes.
- A `SELECT` holds a shared lock; an `UPDATE` acquires an exclusive lock; these are incompatible, so readers **block** writers and vice versa.
- Leads to lock contention and deadlocks in high-concurrency scenarios.

**Key tradeoff:**

| | MVCC | Lock-Based (2PL) |
|--|------|-----------------|
| Readers block writers? | No | Yes |
| Write throughput | Higher | Lower under contention |
| Storage overhead | Dead tuple bloat | No row versioning |
| Deadlock risk | Lower | Higher |

**Production insight:** PostgreSQL's MVCC requires disciplined `VACUUM` and `autovacuum` tuning. A long-running transaction that starts a snapshot prevents vacuum from reclaiming dead tuples, causing **table bloat** — a production emergency that requires careful `pg_stat_user_tables` monitoring.

---

## Q3. Walk me through how you would diagnose and optimize a slow SQL query in production.

**Answer:**

**Step 1 — Capture the execution plan:**
```sql
-- PostgreSQL
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) 
SELECT ...;

-- SQL Server
SET STATISTICS IO ON;
SET STATISTICS TIME ON;
SELECT ...;
```

**Step 2 — Look for red flags in the plan:**
- **Sequential / Full Table Scans** on large tables — missing index.
- **High estimated vs actual row count mismatch** — stale statistics. Run `ANALYZE` / `UPDATE STATISTICS`.
- **Hash Join on large tables** — might need indexes to enable Merge Join.
- **Nested Loop on large outer tables** — O(n²) complexity, missing index on inner table.
- **Sort on large datasets** — can spill to disk; add index to avoid sort.
- **Key Lookup / RID Lookup** — index is missing included columns; make it a covering index.

**Step 3 — Check wait statistics (SQL Server) / `pg_stat_activity`:**
```sql
-- SQL Server: find blocking
SELECT blocking_session_id, wait_type, wait_time, sql_text
FROM sys.dm_exec_requests
WHERE blocking_session_id > 0;
```

**Step 4 — Common remediation patterns:**

| Problem | Fix |
|---------|-----|
| Missing index | Add targeted index; avoid over-indexing |
| Stale statistics | `ANALYZE` / `UPDATE STATISTICS` |
| Parameter sniffing (SQL Server) | `OPTION (OPTIMIZE FOR UNKNOWN)` or plan guide |
| N+1 query pattern | Rewrite with JOIN or batch fetching |
| Non-SARGable predicate | Rewrite `WHERE YEAR(created_at) = 2024` → `WHERE created_at >= '2024-01-01' AND created_at < '2025-01-01'` |
| Large sort without index | Add covering index with correct sort order |

**Step 5 — Validate fix in staging** with realistic data volumes, then deploy during low-traffic window.

**Production insight:** Never create indexes blindly. Each additional index increases write latency (`INSERT`, `UPDATE`, `DELETE` must update all indexes). The `sys.dm_db_index_usage_stats` (SQL Server) or `pg_stat_user_indexes` (PostgreSQL) reveals unused indexes consuming write overhead for zero read benefit.

---

## Q4. Explain Window Functions. Differentiate between ROW_NUMBER, RANK, DENSE_RANK, NTILE, LAG, and LEAD.

**Answer:**

Window functions perform calculations **across a set of rows related to the current row** without collapsing rows (unlike `GROUP BY`). They use the `OVER()` clause with optional `PARTITION BY` and `ORDER BY`.

```sql
SELECT 
    employee_id,
    department,
    salary,
    ROW_NUMBER() OVER (PARTITION BY department ORDER BY salary DESC) AS row_num,
    RANK()        OVER (PARTITION BY department ORDER BY salary DESC) AS rnk,
    DENSE_RANK()  OVER (PARTITION BY department ORDER BY salary DESC) AS dense_rnk,
    NTILE(4)      OVER (PARTITION BY department ORDER BY salary DESC) AS quartile,
    LAG(salary, 1, 0)  OVER (PARTITION BY department ORDER BY hire_date) AS prev_salary,
    LEAD(salary, 1, 0) OVER (PARTITION BY department ORDER BY hire_date) AS next_salary
FROM employees;
```

| Function | Tie-handling | Gap in sequence? | Use case |
|----------|-------------|-----------------|---------|
| `ROW_NUMBER()` | Arbitrary for ties | N/A — always sequential | Deduplication, pagination |
| `RANK()` | Tied rows get same rank | Yes — gaps after ties | Top-N with gaps (e.g., "2nd place") |
| `DENSE_RANK()` | Tied rows get same rank | No gaps | Leaderboards, percentile bands |
| `NTILE(n)` | Distributes rows into n buckets | N/A | Quartile/decile analysis |
| `LAG(col, n)` | Access previous n-th row value | N/A | Period-over-period comparison |
| `LEAD(col, n)` | Access next n-th row value | N/A | Churn prediction, next event |

**Advanced use — running totals and moving averages:**
```sql
SELECT 
    date,
    revenue,
    SUM(revenue) OVER (ORDER BY date 
                       ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS cumulative,
    AVG(revenue) OVER (ORDER BY date 
                       ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) AS moving_avg_7d
FROM daily_revenue;
```

**Production insight:** Window functions operate on the result set **after** `WHERE` and `GROUP BY` but **before** `HAVING` and `SELECT DISTINCT`. Misunderstanding this ordering causes subtle bugs. Also, large window frames (`RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`) can cause significant memory pressure on large datasets — always test with production data volumes.

---

## Q5. Explain the physical join algorithms: Hash Join, Merge Join, and Nested Loop Join. When does the optimizer choose each?

**Answer:**

### Nested Loop Join (NLJ)
For each row in the outer table, scan the inner table.
- **Complexity:** O(n × m) — quadratic.
- **Optimal when:** Outer table is small AND inner table has an index on the join key.
- **Avoid when:** Both tables are large — becomes catastrophic.

```
FOR each row in outer_table:
    FOR each row in inner_table WHERE inner.key = outer.key:
        emit row
```

### Hash Join
Builds a hash table from the smaller table (build input), then probes it with the larger table (probe input).
- **Complexity:** O(n + m) — linear.
- **Optimal when:** Large tables, no useful indexes on join key, equi-joins only.
- **Memory risk:** If the hash table doesn't fit in memory, it **spills to disk** (grace hash join) — catastrophic performance degradation.

### Merge Join (Sort-Merge Join)
Both inputs must be **sorted on the join key**. Then a single linear pass through both sorted inputs.
- **Complexity:** O(n log n + m log m) for sorting; O(n + m) for the merge itself.
- **Optimal when:** Both inputs already sorted (indexes), or sort cost is worthwhile.
- **Only works for:** Equi-joins and inequality joins (>, <).

**Optimizer decision factors:**
1. **Table statistics** — row counts, selectivity of predicates.
2. **Available indexes** — presence of an index can enable NLJ or Merge.
3. **Available memory** — hash join requires build-side to fit in memory.
4. **Join type** — hash joins don't support `<`, `>` predicates (only `=`).

**Production insight:** In Spark and MPP systems (Snowflake, BigQuery), Hash Joins dominate. The Broadcast Hash Join (BHJ) is the "golden path" — small table broadcast to all executors, zero shuffle. Always check if your join has a **data skew problem** — one key value with 80% of rows causes a single task/partition to do all the work.

---

## Q6. CTEs vs Subqueries vs Temporary Tables — when do you use each?

**Answer:**

### Common Table Expressions (CTEs)
```sql
WITH sales_summary AS (
    SELECT region, SUM(amount) AS total
    FROM orders
    GROUP BY region
),
ranked AS (
    SELECT *, RANK() OVER (ORDER BY total DESC) AS rnk
    FROM sales_summary
)
SELECT * FROM ranked WHERE rnk <= 5;
```

**Characteristics:**
- Syntactic scoping — the optimizer typically **inlines** them into the outer query (same as subquery in PostgreSQL pre-v12).
- PostgreSQL v12+ supports `MATERIALIZED` / `NOT MATERIALIZED` hints.
- **Recursive CTEs** are uniquely powerful for hierarchical data (org charts, BOM traversal).

### Subqueries
Inline, always re-evaluated per row (correlated) or once (non-correlated).
- Non-correlated subqueries: optimizer can often flatten them.
- Correlated subqueries (reference outer query per row): **O(n) additional queries** — avoid on large datasets.

### Temporary Tables
```sql
CREATE TEMPORARY TABLE temp_summary AS
SELECT region, SUM(amount) AS total FROM orders GROUP BY region;

CREATE INDEX ON temp_summary(region); -- Can add indexes
```

**Choose Temp Tables when:**
- Intermediate result is **large and reused multiple times** in subsequent queries.
- You need to add **indexes** on intermediate results.
- Multi-step ETL logic where materializing helps the optimizer.
- Avoiding repeated expensive computations (CTE is not always materialized).

| | CTE | Subquery | Temp Table |
|--|-----|----------|------------|
| Readability | High | Medium | High |
| Reusable in same query | Yes (multi-reference) | No | Yes |
| Materialized | Optional | No | Yes (always) |
| Indexable | No | No | Yes |
| Survives transaction | No | No | Until session end |

**Production insight:** In data warehouses (Snowflake, BigQuery), CTEs are **always materialized** within the query plan — a performance advantage over relational databases where the optimizer may expand them multiple times.

---

## Q7. Explain Transaction Isolation Levels and the anomalies each prevents.

**Answer:**

SQL standard defines four isolation levels, each preventing a subset of concurrency anomalies:

| Isolation Level | Dirty Read | Non-Repeatable Read | Phantom Read | Performance |
|----------------|-----------|-------------------|-------------|-------------|
| READ UNCOMMITTED | ✓ Possible | ✓ Possible | ✓ Possible | Highest |
| READ COMMITTED | ✗ Prevented | ✓ Possible | ✓ Possible | High |
| REPEATABLE READ | ✗ Prevented | ✗ Prevented | ✓ Possible | Medium |
| SERIALIZABLE | ✗ Prevented | ✗ Prevented | ✗ Prevented | Lowest |

**Anomaly definitions:**
- **Dirty Read:** Reading a row modified by an uncommitted transaction.
- **Non-Repeatable Read:** Reading the same row twice within a transaction yields different values (another transaction committed an update in between).
- **Phantom Read:** A range query executed twice returns different sets of rows (another transaction inserted/deleted rows matching the predicate).

**PostgreSQL note:** PostgreSQL's REPEATABLE READ actually also prevents phantom reads due to MVCC snapshot semantics — it behaves more like SERIALIZABLE for reads but not writes.

**Serializable Snapshot Isolation (SSI)** — PostgreSQL's SERIALIZABLE uses SSI, which detects serialization anomalies at commit time and rolls back conflicting transactions — much higher throughput than traditional locking-based SERIALIZABLE.

**Production usage:**
- **OLTP applications:** READ COMMITTED (default in PostgreSQL, SQL Server) — best balance.
- **Financial reconciliation:** REPEATABLE READ or SERIALIZABLE — prevents balance inconsistencies.
- **Analytics / reporting:** READ COMMITTED with MVCC — consistent snapshot without blocking.
- **Batch processing:** SERIALIZABLE for critical invariants (inventory deduction).

---

## Q8. Explain database partitioning strategies: Range, List, Hash. When does each shine?

**Answer:**

Partitioning divides a large table into smaller, manageable **physical segments** while maintaining a logical unified view.

### Range Partitioning
Data divided by continuous ranges (most common for time-series data):
```sql
CREATE TABLE orders (
    order_date DATE,
    amount NUMERIC
) PARTITION BY RANGE (order_date);

CREATE TABLE orders_2024 PARTITION OF orders
    FOR VALUES FROM ('2024-01-01') TO ('2025-01-01');
```

**Best for:** Time-series data, log tables, financial data by fiscal period. Enables **partition pruning** — queries with `WHERE order_date >= '2024-06-01'` only scan relevant partitions.

### List Partitioning
Data divided by discrete, known values:
```sql
CREATE TABLE sales PARTITION BY LIST (region);
CREATE TABLE sales_us PARTITION OF sales FOR VALUES IN ('US', 'CA');
CREATE TABLE sales_eu PARTITION OF sales FOR VALUES IN ('UK', 'DE', 'FR');
```

**Best for:** Geographic regions, product categories, status codes. Enables pruning when filtering by the partition key.

### Hash Partitioning
Data distributed using a hash function on the partition key:
```sql
CREATE TABLE users PARTITION BY HASH (user_id);
CREATE TABLE users_0 PARTITION OF users FOR VALUES WITH (modulus 4, remainder 0);
-- Creates 4 partitions
```

**Best for:** Distributing write load evenly when no natural range/list exists. **No partition pruning** on range queries.

### Composite Partitioning
Range-Hash or Range-List combinations for large multi-dimensional datasets.

**Production considerations:**
1. **Partition key must appear in WHERE clauses** — otherwise every query does a full partition scan (worse than no partitioning due to overhead).
2. **Partition count matters** — thousands of partitions cause planning overhead. Keep under 1,000 in PostgreSQL.
3. **Foreign keys cannot span partitions** in most databases.
4. **Partition pruning** must be verified via `EXPLAIN` — it's not guaranteed if the predicate uses a function on the key.

---

## Q9. What are covering indexes? How do they eliminate table lookups?

**Answer:**

A **covering index** is an index that contains **all columns referenced by a query** — both the filter columns (predicate) and the select columns (projection). When a covering index exists, the database engine can satisfy the query entirely from the index B-tree without touching the base table.

**Example:**
```sql
-- Query
SELECT email, created_at FROM users WHERE status = 'active' AND country = 'IN';

-- Regular index — covers predicate only, requires table lookup for email, created_at
CREATE INDEX idx_users_status_country ON users(status, country);

-- Covering index — no table lookup needed
CREATE INDEX idx_users_covering ON users(status, country) INCLUDE (email, created_at);
```

In the covering index case:
1. Index B-tree is scanned for `(status='active', country='IN')`.
2. `email` and `created_at` are read directly from the index leaf nodes.
3. **Zero** page reads from the heap/clustered table.

**INCLUDE clause (SQL Server, PostgreSQL 11+):** Non-key columns stored only at the leaf level — they enable covering but don't affect sort order (can't filter on them at the index level).

**Performance impact:**
- Eliminates **Key Lookup** operations in execution plans.
- Reduces I/O dramatically for selective queries on large tables.
- **Trade-off:** Wider indexes consume more storage and slow down writes — include only essential columns.

---

## Q10. Explain deadlocks: how they form, how to detect, and how to prevent them.

**Answer:**

A **deadlock** occurs when two or more transactions permanently block each other because each holds a lock the other needs.

**Classic pattern:**
```
Transaction A:                Transaction B:
LOCK row_1 (exclusive)        LOCK row_2 (exclusive)
  → waits for row_2              → waits for row_1
       ↑_____________________________|  ← Deadlock!
```

**Detection:** Database engines run a background deadlock detector (SQL Server detects within ~5 seconds). The engine chooses a **victim** transaction (cheapest to rollback) and terminates it with error 1205 (SQL Server) or `ERROR 40P01` (PostgreSQL).

**Prevention strategies:**

1. **Consistent lock ordering:** Always acquire locks in the same order across all transactions:
```python
# Bad — T1 locks user then order; T2 locks order then user
# Good — both always lock user_id < order_id first
```

2. **Short transactions:** Minimize the time locks are held. Commit quickly.

3. **Use appropriate isolation level:** `READ COMMITTED` with MVCC avoids many read-write deadlocks.

4. **Avoid user interaction inside transactions:** Never wait for user input while holding locks.

5. **Row-level locks over table locks:** Finer granularity reduces contention.

6. **Retry logic in application code:**
```python
import time
from sqlalchemy.exc import OperationalError

def execute_with_retry(session, operation, max_retries=3):
    for attempt in range(max_retries):
        try:
            return operation(session)
        except OperationalError as e:
            if 'deadlock' in str(e).lower() and attempt < max_retries - 1:
                session.rollback()
                time.sleep(2 ** attempt * 0.1)  # Exponential backoff
            else:
                raise
```

**Production insight:** Enable deadlock trace flags (`DBCC TRACEON(1222)` in SQL Server) or check `pg_locks` + `pg_blocking_pids()` in PostgreSQL during a deadlock incident. Deadlock graphs in SQL Server's System Health XEvent session capture full history.

---

## Q11. Explain Recursive CTEs. Provide a real-world example.

**Answer:**

Recursive CTEs enable hierarchical/graph traversal queries — employee org charts, bill-of-materials, folder structures, network topology.

**Structure:**
```sql
WITH RECURSIVE cte_name AS (
    -- Anchor member (base case)
    SELECT ... FROM table WHERE condition

    UNION ALL

    -- Recursive member (references cte_name)
    SELECT ... FROM table
    JOIN cte_name ON join_condition
)
SELECT * FROM cte_name;
```

**Example — Employee org chart traversal:**
```sql
WITH RECURSIVE org_hierarchy AS (
    -- Anchor: Start with CEO (no manager)
    SELECT 
        employee_id, 
        name, 
        manager_id, 
        0 AS depth,
        ARRAY[employee_id] AS path
    FROM employees
    WHERE manager_id IS NULL

    UNION ALL

    -- Recursive: Add direct reports
    SELECT 
        e.employee_id,
        e.name,
        e.manager_id,
        oh.depth + 1,
        oh.path || e.employee_id
    FROM employees e
    JOIN org_hierarchy oh ON e.manager_id = oh.employee_id
    WHERE NOT e.employee_id = ANY(oh.path)  -- Cycle detection
)
SELECT 
    REPEAT('  ', depth) || name AS indented_name,
    depth,
    path
FROM org_hierarchy
ORDER BY path;
```

**Cycle detection** is critical — without it, a circular reference in data causes infinite recursion. The `path` array approach above is one pattern; PostgreSQL also supports `CYCLE` clause in newer versions.

**Production use cases:**
- Multi-level product categories (e-commerce)
- Supply chain BOM (Bill of Materials) explosion
- Network path finding
- Account hierarchy in financial systems

---

# PART 2 — NoSQL DATABASES

---

## Q12. Explain the CAP Theorem. Give real database examples for each partition.

**Answer:**

**CAP Theorem** (Brewer, 2000): In a distributed system, it is impossible to simultaneously guarantee all three of:

- **C — Consistency:** Every read receives the most recent write or an error.
- **A — Availability:** Every request receives a response (not necessarily the most recent data).
- **P — Partition Tolerance:** The system continues operating even when network partitions (message loss between nodes) occur.

**Key insight:** Network partitions in distributed systems are **inevitable** — every system must handle P. The real choice is **C vs A during a partition**.

**Real database examples:**

| Database | Trade-off | Rationale |
|----------|-----------|-----------|
| Apache Cassandra | AP | Returns best-available data during partition; prioritizes uptime. Tunable consistency per operation. |
| Amazon DynamoDB | AP (default) / CP (optional) | Eventually consistent reads by default; strongly consistent reads available at higher cost. |
| Apache ZooKeeper | CP | Will refuse writes if quorum not available — strong consistency for coordination. |
| MongoDB (w:majority) | CP | Majority write concern ensures data durability at cost of availability. |
| CockroachDB | CP | Raft consensus — refuses writes without quorum. |
| Couchbase | AP | Designed for maximum availability with eventual consistency. |

**PACELC Extension (Daniel Abadi):** CAP only describes behavior during partitions. PACELC also models the **latency vs consistency tradeoff under normal operation**:
- Amazon DynamoDB: PA/EL — Available during partition, low Latency normally.
- Google Spanner: PC/EC — Consistent during partition, consistent normally (but higher latency via TrueTime).

**Production interview depth:** Cassandra's `QUORUM` read + write (`W + R > N`) creates **strong consistency** without being a CP system — it's a tunable middle ground at the application level.

---

## Q13. How does Cassandra's data model work? Explain partition keys, clustering keys, and data modeling principles.

**Answer:**

Cassandra's data model is fundamentally **query-driven** — you design tables around your read patterns, not normalization principles.

### Data Structure Hierarchy
```
Keyspace → Table → Partition → Rows (sorted by clustering key)
```

### Partition Key
Determines **which node(s)** store the data via consistent hashing. All rows with the same partition key are stored together — this is the unit of locality.

```sql
CREATE TABLE events (
    user_id    UUID,          -- Partition key
    event_date DATE,          -- Clustering key (sort order)
    event_time TIMESTAMP,     -- Clustering key
    event_type TEXT,
    payload    TEXT,
    PRIMARY KEY ((user_id), event_date, event_time)
);
```

### Clustering Key
Defines the **sort order of rows within a partition**. Enables efficient range queries *within* a partition.

```sql
-- Efficient: Filter on partition key + range on clustering key
SELECT * FROM events 
WHERE user_id = ? AND event_date >= '2024-01-01' AND event_date < '2024-02-01';

-- Inefficient (full table scan — ALLOW FILTERING required):
SELECT * FROM events WHERE event_type = 'purchase';
```

### Critical Data Modeling Rules:

1. **One table per query pattern** — denormalize aggressively.
2. **Partition key must be in every query** — without it, you do a full cluster scan.
3. **Avoid large partitions** — rule of thumb: < 100MB, < 100,000 rows per partition. Large partitions cause GC pressure and compaction bottlenecks.
4. **Cannot update partition key** — immutable after insert; model accordingly.
5. **Avoid unbounded partition growth** — time-bucketed partition keys for time-series data:

```sql
-- Bad: all events for a user in one partition (unbounded growth)
PRIMARY KEY (user_id, event_timestamp)

-- Good: bucket by month to cap partition size
PRIMARY KEY ((user_id, event_month), event_timestamp)
```

**Production insight:** Cassandra has **no joins, no aggregations across partitions** (pre-4.0). Every multi-table query pattern requires a separate denormalized table. This "write it multiple times, read it fast once" model is the fundamental paradigm shift from RDBMS thinking.

---

## Q14. Explain LSM Trees (Log-Structured Merge Trees) vs B-Trees. Which databases use each and why?

**Answer:**

### B-Tree (Balanced Tree)
**Structure:** Self-balancing tree where each node can have multiple keys and children. Leaf nodes contain the actual data (clustered) or pointers to data.

**Write path:**
1. Find the correct leaf page.
2. Write in-place (overwrite existing data).
3. If page is full → **page split** (expensive, can cascade up).

**Read path:** O(log n) — traverse from root to leaf.

**Databases:** PostgreSQL, MySQL InnoDB, SQL Server, SQLite, Oracle.

**B-Tree characteristics:**
- Read-optimized — O(log n) random reads.
- Write amplification — each update requires random I/O to the correct page.
- Works well when reads >> writes.

### LSM Tree (Log-Structured Merge Tree)
**Structure:** Multi-level store: in-memory MemTable → immutable SSTables (Sorted String Tables) on disk, with background compaction.

**Write path:**
1. Write to in-memory **MemTable** (sorted structure, like a sorted map).
2. When MemTable is full → flush to **SSTable** on disk (sequential write — very fast).
3. Background **compaction** merges SSTables to reclaim space and maintain read performance.

**Read path:**
1. Check MemTable (in memory).
2. Check Bloom filter (probabilistic — "definitely not here" or "maybe here").
3. Check SSTables from newest to oldest.
4. **Worst case:** Multiple SSTable reads (mitigated by compaction and Bloom filters).

**Databases using LSM:** Apache Cassandra, RocksDB (used by CockroachDB, TiDB, MyRocks), HBase, LevelDB.

| Metric | B-Tree | LSM Tree |
|--------|--------|----------|
| Write throughput | Medium (random I/O) | High (sequential I/O) |
| Read latency | Low (O(log n)) | Variable (Bloom filter helps) |
| Space amplification | Low | Higher (pre-compaction) |
| Write amplification | Medium | Higher (compaction rewrites) |
| Best for | Read-heavy OLTP | Write-heavy append workloads |

**Production insight:** Cassandra's write path is so fast (sequential disk write + in-memory) that a single node can sustain >100K writes/second. But reads suffer when too many SSTables exist between compactions — this is why Cassandra compaction strategy selection (`STCS`, `LCS`, `TWCS`) is a critical tuning lever.

---

## Q15. How do you design a time-series data model in Cassandra for IoT sensor data?

**Answer:**

**Requirements:** 10,000 IoT sensors, each sending readings every 10 seconds. Query patterns: "get readings for sensor X in time range [T1, T2]" and "get latest reading for sensor X."

**Naive approach (wrong):**
```sql
CREATE TABLE sensor_readings (
    sensor_id  UUID,
    timestamp  TIMESTAMP,
    value      DOUBLE,
    PRIMARY KEY (sensor_id, timestamp)
);
-- Problem: Partition grows FOREVER — one partition per sensor with millions of rows
```

**Correct approach — Time-bucketed partition key:**
```sql
CREATE TABLE sensor_readings (
    sensor_id    UUID,
    bucket       TEXT,           -- 'YYYY-MM-DD' or 'YYYY-MM-DD-HH'
    recorded_at  TIMESTAMP,
    sensor_value DOUBLE,
    unit         TEXT,
    PRIMARY KEY ((sensor_id, bucket), recorded_at)
) WITH CLUSTERING ORDER BY (recorded_at DESC)
  AND default_time_to_live = 2592000;  -- Auto-expire after 30 days
```

**Bucket size calculation:**
- 10-second intervals × 6/min × 60 min × 24 hrs = 8,640 rows/day per sensor.
- Daily bucket = ~8,640 rows = acceptable size.
- Hourly bucket = 360 rows — too many partitions, hurts coordinator overhead.

**Query pattern — range within a day:**
```sql
SELECT * FROM sensor_readings
WHERE sensor_id = ? AND bucket = '2024-06-20'
  AND recorded_at >= '2024-06-20 08:00:00'
  AND recorded_at < '2024-06-20 12:00:00';
```

**Query pattern — range spanning multiple days (application-side fan-out):**
```python
def get_readings(sensor_id, start_dt, end_dt):
    # Generate all bucket keys in range
    buckets = generate_daily_buckets(start_dt, end_dt)
    
    # Execute concurrent queries per bucket
    futures = [session.execute_async(query, [sensor_id, b]) for b in buckets]
    return merge_sorted([f.result() for f in futures])
```

**Additional tables for access patterns:**
```sql
-- Latest reading per sensor (wide row, ordered descending)
CREATE TABLE sensor_latest (
    sensor_id UUID,
    recorded_at TIMESTAMP,
    value DOUBLE,
    PRIMARY KEY (sensor_id, recorded_at)
) WITH CLUSTERING ORDER BY (recorded_at DESC);
```

**Production insight:** Use Cassandra's `USING TTL` or table-level `default_time_to_live` to auto-expire old sensor data — this prevents unbounded disk growth and automatically triggers tombstone creation and compaction cleanup. For IoT, **TimeWindowCompactionStrategy (TWCS)** is the ideal compaction strategy — it only compacts data within the same time window, avoiding expensive cross-window merges.

---

## Q16. Explain Redis data structures and their appropriate use cases in a data platform.

**Answer:**

Redis is an in-memory data structure store — not just a key-value cache. Its rich data structures enable distinct use cases:

### String
```python
# Counters, simple cache, distributed locks
redis.set('api_rate:user_123', 0, ex=3600)
redis.incr('api_rate:user_123')
redis.set('lock:job_42', 1, nx=True, ex=30)  # SET IF NOT EXISTS — distributed lock
```

### Hash
```python
# Store multiple fields for an entity — like a row
redis.hset('user:123', mapping={
    'name': 'Priya', 'email': 'priya@co.in', 'tier': 'premium'
})
redis.hget('user:123', 'tier')
```

### List
```python
# Message queues, activity feeds, event logs (FIFO/LIFO)
redis.lpush('job_queue', json.dumps({'type': 'etl', 'id': 42}))
job = redis.brpop('job_queue', timeout=10)  # Blocking pop
```

### Set
```python
# Unique membership, deduplication, tagging
redis.sadd('online_users', 'user_123', 'user_456')
redis.sismember('online_users', 'user_123')  # O(1) membership check
redis.sunion('active:2024-06', 'active:2024-07')  # Set operations
```

### Sorted Set (ZSet)
```python
# Leaderboards, priority queues, rate limiting with sliding windows
redis.zadd('leaderboard', {'player_1': 9850, 'player_2': 8720})
redis.zrevrange('leaderboard', 0, 9, withscores=True)  # Top 10

# Sliding window rate limiting
now = time.time()
redis.zremrangebyscore(f'ratelimit:{user_id}', 0, now - 60)  # Remove old
redis.zadd(f'ratelimit:{user_id}', {str(now): now})
count = redis.zcard(f'ratelimit:{user_id}')
```

### Stream
```python
# Kafka-like persistent ordered log, consumer groups
redis.xadd('events', {'type': 'login', 'user': 'u123'})
redis.xreadgroup('consumer_group', 'worker_1', {'events': '>'}, count=10)
```

**Data platform use cases:**
| Pattern | Redis Structure | Why |
|---------|----------------|-----|
| API response cache | String/Hash | Sub-millisecond reads |
| Distributed job locking | String (SET NX EX) | Prevents duplicate execution |
| Session storage | Hash | Rich structure per session |
| Pub/Sub notifications | Pub/Sub | Lightweight event broadcasting |
| Rate limiting | ZSet | Sliding window with score = timestamp |
| Bloom filter | RedisBloom module | Probabilistic deduplication |
| Semantic cache (AI) | Vector (RediSearch) | Embedding similarity lookup |

---

# PART 3 — SNOWFLAKE

---

## Q17. Explain Snowflake's architecture. What makes the compute-storage separation revolutionary?

**Answer:**

Snowflake is built on a **three-layer architecture**:

### Layer 1 — Cloud Storage (S3/ADLS/GCS)
- All data stored as **micro-partitioned columnar files** (compressed, encrypted Parquet-like format).
- Infinitely scalable, pay-per-GB stored.
- **Shared across all virtual warehouses** — no data copying when scaling compute.
- Automatic replication and durability managed by the cloud provider.

### Layer 2 — Query Processing (Virtual Warehouses)
- Clusters of compute nodes (EC2/VMs) provisioned on-demand.
- Each warehouse has its own **local SSD cache** (S3 file cache — hot data reuse).
- Multiple warehouses can simultaneously query the **same data** with zero interference.
- Scale up (larger nodes) or scale out (more nodes/multi-cluster) independently.
- Auto-suspend (saves cost) and auto-resume (transparent to users).

### Layer 3 — Cloud Services
- **Query optimizer** (cost-based, metadata-driven).
- **Transaction management** (ACID via optimistic concurrency).
- **Metadata store** — partition statistics, micro-partition metadata (min/max values per column), access control.
- **Authentication, security, governance**.

**Why separation is revolutionary:**

| Traditional MPP (Redshift, Teradata) | Snowflake |
|--------------------------------------|-----------|
| Compute and storage tightly coupled | Fully decoupled |
| Scale storage → must scale compute too | Scale independently |
| Multiple workloads compete for same cluster | Each workload gets its own VW |
| Long provisioning times | Auto-resume in seconds |
| Pay for idle compute | Pause and pay only for storage |

**Production example:** A BI team's heavy morning dashboards and a data engineering team's batch ETL jobs can run concurrently on **different virtual warehouses** accessing the **same tables** — zero resource contention, zero data copying.

---

## Q18. What are micro-partitions? How do they enable automatic partition pruning?

**Answer:**

**Micro-partitions** are Snowflake's physical storage units:
- **Size:** 50–500MB of uncompressed data.
- **Format:** Columnar (like Parquet), heavily compressed (typically 3-5x compression).
- **Immutable:** Never updated in-place — updates create new micro-partitions and mark old ones for deletion.
- Typically 1–16 million rows per micro-partition depending on row width.

### How Micro-Partitions Enable Pruning

For every micro-partition, Snowflake stores **metadata** in the Cloud Services layer:
- **Min and max values for every column.**
- Null count, distinct count.
- Clustering depth metrics.

When you run:
```sql
SELECT * FROM orders WHERE order_date = '2024-06-15';
```

Snowflake's optimizer:
1. Consults metadata — instantly identifies which micro-partitions have `min(order_date) ≤ 2024-06-15 ≤ max(order_date)`.
2. Skips all other micro-partitions **without reading them**.
3. Only scans qualifying micro-partitions.

This is **automatic** — no manual partition declarations required. This also works on **multiple columns simultaneously**, unlike traditional partitioning which typically supports a single partition key.

### Clustering Keys (Manual Enhancement)

For very large tables where natural ingestion order doesn't correlate with query predicates, **clustering keys** tell Snowflake to co-locate related rows:

```sql
ALTER TABLE orders CLUSTER BY (order_date, region);
```

Snowflake's background **Automatic Clustering** service re-sorts micro-partitions over time — transparent and maintenance-free.

**When to cluster:**
- Table > 1 TB.
- Queries consistently filter on the same columns.
- Current pruning ratio is poor (check via `SYSTEM$CLUSTERING_INFORMATION()`).

**When NOT to cluster:**
- Tables < 500 GB (natural micro-partition pruning is sufficient).
- Highly selective queries (point lookups by primary key — use search optimization service instead).

---

## Q19. Explain Snowflake's caching layers. How do they affect query performance?

**Answer:**

Snowflake has three distinct caching layers, each with different lifetimes and behaviors:

### 1. Metadata Cache (Cloud Services Layer)
- Stores table statistics, micro-partition metadata, query result metadata.
- **Duration:** Persistent (survives cluster restarts).
- Enables instant query compilation and pruning decisions without reading data.

### 2. Result Cache (Cloud Services Layer)
- Stores the **complete result set** of every query for 24 hours.
- If an identical query is re-executed within 24 hours AND the underlying data has not changed → **instant result return, zero compute cost.**
- Cache is shared across all users in the same account.

```sql
-- First execution: 10 seconds, uses warehouse compute
SELECT region, SUM(revenue) FROM orders GROUP BY region;

-- Second execution (within 24h, data unchanged): 0 seconds, result cache hit
SELECT region, SUM(revenue) FROM orders GROUP BY region;
-- Check via: query profile → "Query Result Reuse"
```

**Invalidated when:** Any DML (`INSERT`, `UPDATE`, `DELETE`, `MERGE`) on underlying tables, or 24 hours elapsed.

### 3. Local Disk Cache (Virtual Warehouse Layer)
- Each warehouse node has local SSD that caches **S3 file pages** (micro-partition data) recently accessed.
- **Duration:** Lives as long as the warehouse is running (cleared on suspend).
- Subsequent queries accessing the same micro-partitions hit this cache instead of re-downloading from S3.
- This is why **warehouse auto-suspend timing matters** — too aggressive suspension destroys cache warmth.

**Cache lifecycle management:**
```sql
-- Check if a query used the result cache
SELECT query_id, query_text, result_from_cache
FROM snowflake.account_usage.query_history
WHERE result_from_cache = TRUE
ORDER BY start_time DESC LIMIT 10;
```

**Production insight:** BI dashboards with repeated queries (morning standup dashboards, executive reports) benefit enormously from the result cache. Structure dashboard queries to be **identical** (same formatting, spacing, case) to maximize cache hits. Even a trailing space difference creates a cache miss.

---

## Q20. Explain Snowflake Streams and Tasks. How do you implement incremental data processing?

**Answer:**

**Streams** are Snowflake's native CDC (Change Data Capture) mechanism — they track row-level changes (`INSERT`, `UPDATE`, `DELETE`) on a source table.

```sql
-- Create a stream on a source table
CREATE STREAM orders_stream ON TABLE raw_orders;

-- Stream columns added automatically:
-- METADATA$ACTION: 'INSERT' or 'DELETE'
-- METADATA$ISUPDATE: TRUE if part of an UPDATE pair
-- METADATA$ROW_ID: Unique row identifier

-- Consume the stream
SELECT * FROM orders_stream WHERE METADATA$ACTION = 'INSERT';
```

**Stream mechanics:**
- Streams use an **offset** (like Kafka's) that advances only when consumed within a DML transaction.
- **Two-row representation for UPDATE:** DELETE of old values + INSERT of new values.
- Stream data is retained until consumed — it queues changes indefinitely.

**Types:**
- `STANDARD` — tracks all DML changes (INSERT, UPDATE, DELETE).
- `APPEND-ONLY` — tracks only inserts (cheaper, better for append-only ingestion patterns).
- `INSERT-ONLY` — for external tables.

**Tasks** are scheduled SQL execution units — Snowflake's native scheduler:

```sql
-- Create a task to process stream every 5 minutes
CREATE TASK process_orders_task
    WAREHOUSE = transform_wh
    SCHEDULE = '5 MINUTE'
    WHEN SYSTEM$STREAM_HAS_DATA('orders_stream')  -- Only run if data exists
AS
    INSERT INTO silver_orders
    SELECT 
        order_id,
        customer_id,
        amount,
        METADATA$ACTION,
        CURRENT_TIMESTAMP() AS processed_at
    FROM orders_stream
    WHERE METADATA$ACTION = 'INSERT' OR METADATA$ISUPDATE;

-- Activate task
ALTER TASK process_orders_task RESUME;
```

**Task DAGs (Snowflake 2023+):**
```sql
-- Root task
CREATE TASK root_task SCHEDULE = '1 HOUR' AS ...;

-- Child task (depends on root)
CREATE TASK child_task AFTER root_task AS ...;
```

**Production pattern — Streams + Tasks for Medallion Architecture:**
```
Raw Table → Stream → Task (Bronze→Silver) → Stream → Task (Silver→Gold)
```

**Limitation:** Streams on tables with `TIME TRAVEL` require careful management — the stream offset must not lag behind the data retention window, or the stream becomes stale.

---

## Q21. How do you optimize Snowflake query performance? Walk through your diagnostic process.

**Answer:**

**Step 1 — Query Profile Analysis**
```sql
-- Access via Snowsight UI or:
SELECT query_id, query_text, total_elapsed_time, bytes_scanned, 
       partitions_scanned, partitions_total,
       bytes_spilled_to_local_storage, bytes_spilled_to_remote_storage
FROM snowflake.account_usage.query_history
WHERE warehouse_name = 'TRANSFORM_WH'
ORDER BY total_elapsed_time DESC LIMIT 20;
```

**Key metrics to examine:**
- `partitions_scanned / partitions_total` — pruning efficiency (want < 5% scanned).
- `bytes_spilled_to_local_storage` > 0 → warehouse too small (scale up).
- `bytes_spilled_to_remote_storage` > 0 → severe memory pressure (critical).
- Query Profile nodes with > 80% time → the bottleneck.

**Step 2 — Common Optimizations:**

| Problem | Diagnosis | Fix |
|---------|-----------|-----|
| Poor pruning | High `partitions_scanned` ratio | Add clustering key on filter columns |
| Memory spills | `bytes_spilled_to_remote_storage > 0` | Scale up warehouse size |
| Cartesian product | Exploding row counts in profile | Fix missing join condition |
| Large UNION ALL | Many sequential scans | Use `INTERSECT`/`EXCEPT` if applicable |
| Repeated subquery | Same subquery computed multiple times | Materialize as CTE or temp table |
| Non-prunable function | `WHERE YEAR(date_col) = 2024` | Rewrite as range predicate |

**Step 3 — Query rewrite patterns:**

```sql
-- Bad: Function prevents pruning
WHERE TO_DATE(created_timestamp) = '2024-06-15'

-- Good: Direct range enables pruning
WHERE created_timestamp >= '2024-06-15' AND created_timestamp < '2024-06-16'

-- Bad: SELECT *
SELECT * FROM large_table WHERE region = 'APAC'

-- Good: Select only needed columns (columnar storage benefits)
SELECT order_id, amount, customer_id FROM large_table WHERE region = 'APAC'
```

**Step 4 — Warehouse sizing:**
- Join-heavy analytical queries → larger warehouses (fewer spills).
- Simple aggregations on large tables → medium warehouse + good clustering is better.
- Concurrent users → multi-cluster warehouse with auto-scaling.

**Step 5 — Search Optimization Service (for point lookups):**
```sql
-- For queries doing highly selective point lookups by non-clustered columns
ALTER TABLE customers ADD SEARCH OPTIMIZATION ON EQUALITY(email, phone);
```

---
# PART 4 — PYTHON FOR DATA ENGINEERS

---

## Q22. Explain Python's GIL (Global Interpreter Lock). How does it affect data engineering workloads?

**Answer:**

The **GIL** is a mutex in CPython that ensures only **one thread executes Python bytecode at a time**, even on multi-core machines. It was introduced to simplify CPython's memory management (reference counting).

**Implication for data engineering:**

```python
import threading

# CPU-bound task — GIL prevents true parallelism
def matrix_multiply(data):
    # Pure Python computation
    return [[sum(a*b for a,b in zip(row, col)) 
             for col in zip(*data)] for row in data]

# These threads DON'T truly parallelize on a multi-core CPU
threads = [threading.Thread(target=matrix_multiply, args=(data,)) for _ in range(8)]
```

**When GIL IS a problem:**
- CPU-bound Python code (data transformation, parsing).
- Multiple threads doing pure Python computation — only one core used.

**When GIL is NOT a problem:**
- **I/O-bound tasks** (network calls, file reads) — GIL is released during I/O waits.
- **NumPy/Pandas operations** — C-extension code releases the GIL.
- **PySpark** — actual computation is in JVM, Python just orchestrates.

**Solutions for CPU-bound parallelism:**

```python
# Option 1: multiprocessing — separate processes, no GIL
from multiprocessing import Pool
with Pool(8) as pool:
    results = pool.map(transform_chunk, data_chunks)

# Option 2: concurrent.futures ProcessPoolExecutor
from concurrent.futures import ProcessPoolExecutor
with ProcessPoolExecutor(max_workers=8) as executor:
    futures = [executor.submit(process_batch, batch) for batch in batches]

# Option 3: NumPy/Pandas — C extensions bypass GIL
import numpy as np
result = np.dot(matrix_a, matrix_b)  # Parallelizes across cores

# Option 4: Python 3.13+ — experimental free-threaded mode (no GIL)
```

**Data engineering reality:** Most production data engineering Python code is I/O bound (reading from S3, calling APIs, writing to databases). The GIL rarely causes real production bottlenecks in these scenarios. When you need CPU parallelism, **PySpark handles it in the JVM** or you use **multiprocessing**.

---

## Q23. Explain Python generators. How do they enable memory-efficient ETL pipelines?

**Answer:**

A **generator** is a function that uses `yield` to produce values lazily — one at a time — rather than computing and storing all values in memory at once.

```python
# Regular function — loads ALL rows into memory
def read_all_rows(cursor):
    return cursor.fetchall()  # Could be millions of rows — OOM risk

# Generator function — streams one row at a time
def stream_rows(cursor, chunk_size=1000):
    while True:
        rows = cursor.fetchmany(chunk_size)
        if not rows:
            break
        for row in rows:
            yield row  # Yields one row, then suspends until next() is called
```

**Generator pipeline for ETL:**
```python
def extract(file_path):
    """Generator: yields one line at a time"""
    with open(file_path) as f:
        for line in f:  # Files are iterators in Python — already lazy
            yield line.strip()

def parse(lines):
    """Generator: transform each line"""
    for line in lines:
        yield json.loads(line)

def filter_valid(records):
    """Generator: filter"""
    for record in records:
        if record.get('status') == 'active':
            yield record

def enrich(records, lookup_table):
    """Generator: enrich"""
    for record in records:
        record['category'] = lookup_table.get(record['product_id'], 'unknown')
        yield record

def load_batch(records, sink, batch_size=500):
    """Materializes batches for bulk insert"""
    batch = []
    for record in records:
        batch.append(record)
        if len(batch) >= batch_size:
            sink.bulk_insert(batch)
            batch.clear()
    if batch:
        sink.bulk_insert(batch)

# Pipeline composition — processes 100GB file in constant ~50MB memory
pipeline = enrich(
    filter_valid(
        parse(
            extract('/data/events.jsonl')
        )
    ),
    lookup_table
)
load_batch(pipeline, database_sink)
```

**`itertools` for generator composition:**
```python
from itertools import chain, islice, groupby

# Process multiple files as one stream
all_records = chain(extract('file1.jsonl'), extract('file2.jsonl'))

# Take first 1000 for testing
sample = islice(all_records, 1000)

# Group records without loading all into memory
for key, group in groupby(sorted_records, key=lambda r: r['date']):
    process_group(key, group)
```

**Production insight:** Generator pipelines process data in constant memory regardless of input size. A 100GB JSON file can be streamed through a multi-stage transformation pipeline using < 100MB of RAM. This is the Python equivalent of Spark's **lazy evaluation** — no computation happens until you materialize the pipeline.

---

## Q24. Explain Python decorators. Show practical data engineering examples.

**Answer:**

A decorator is a function that wraps another function to extend its behavior without modifying the original code. Decorators use the `@` syntax.

```python
def my_decorator(func):
    def wrapper(*args, **kwargs):
        # Pre-processing
        result = func(*args, **kwargs)
        # Post-processing
        return result
    return wrapper
```

**Data engineering decorator patterns:**

### 1. Retry with Exponential Backoff
```python
import time
import functools
from typing import Type, Tuple

def retry(max_attempts: int = 3, 
          exceptions: Tuple[Type[Exception], ...] = (Exception,),
          backoff_base: float = 2.0):
    def decorator(func):
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            for attempt in range(max_attempts):
                try:
                    return func(*args, **kwargs)
                except exceptions as e:
                    if attempt == max_attempts - 1:
                        raise
                    wait = backoff_base ** attempt
                    print(f"Attempt {attempt+1} failed: {e}. Retrying in {wait}s")
                    time.sleep(wait)
        return wrapper
    return decorator

@retry(max_attempts=5, exceptions=(ConnectionError, TimeoutError), backoff_base=2.0)
def fetch_from_api(endpoint: str) -> dict:
    response = requests.get(endpoint, timeout=10)
    response.raise_for_status()
    return response.json()
```

### 2. Timing / Performance Telemetry
```python
import time
import functools
import logging

def timed(logger=None):
    def decorator(func):
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            start = time.perf_counter()
            try:
                result = func(*args, **kwargs)
                elapsed = time.perf_counter() - start
                (logger or logging.getLogger()).info(
                    f"{func.__name__} completed in {elapsed:.3f}s"
                )
                return result
            except Exception as e:
                elapsed = time.perf_counter() - start
                (logger or logging.getLogger()).error(
                    f"{func.__name__} failed after {elapsed:.3f}s: {e}"
                )
                raise
        return wrapper
    return decorator

@timed()
def run_spark_job(df):
    return df.groupBy("region").agg({"revenue": "sum"})
```

### 3. Cache (Memoization) for Expensive Lookups
```python
from functools import lru_cache
import redis

def redis_cache(ttl: int = 300, key_prefix: str = ''):
    def decorator(func):
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            cache_key = f"{key_prefix}{func.__name__}:{args}:{kwargs}"
            cached = redis_client.get(cache_key)
            if cached:
                return json.loads(cached)
            result = func(*args, **kwargs)
            redis_client.setex(cache_key, ttl, json.dumps(result))
            return result
        return wrapper
    return decorator

@redis_cache(ttl=600, key_prefix='lookup:')
def get_customer_tier(customer_id: str) -> str:
    return db.query("SELECT tier FROM customers WHERE id = %s", customer_id)
```

---

## Q25. Explain async/await in Python. When should you use it in data engineering?

**Answer:**

Python's `asyncio` implements **cooperative multitasking** — a single thread handles many concurrent operations by switching between them during I/O waits (rather than blocking).

```python
import asyncio
import aiohttp
import aioboto3

# Synchronous — sequential, slow
def sync_fetch_multiple(urls):
    results = []
    for url in urls:
        response = requests.get(url)  # Blocks thread for each request
        results.append(response.json())
    return results  # 100 URLs × 200ms = 20 seconds

# Async — concurrent, fast
async def async_fetch_multiple(urls):
    async with aiohttp.ClientSession() as session:
        tasks = [fetch_one(session, url) for url in urls]
        return await asyncio.gather(*tasks)  # All 100 URLs in parallel

async def fetch_one(session, url):
    async with session.get(url) as response:
        return await response.json()

# Run: 100 URLs × 200ms ≈ 200ms total (bounded by slowest)
results = asyncio.run(async_fetch_multiple(urls))
```

**Data engineering async patterns:**

### Async S3 operations:
```python
import aioboto3

async def upload_many_files(file_paths: list, bucket: str):
    session = aioboto3.Session()
    async with session.client('s3') as s3:
        tasks = [
            s3.upload_file(path, bucket, Path(path).name)
            for path in file_paths
        ]
        await asyncio.gather(*tasks, return_exceptions=True)
```

### FastAPI async endpoints (covered in Part 10):
```python
@app.get("/data/{table_name}")
async def get_data(table_name: str, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Table).where(Table.name == table_name))
    return result.scalars().all()
```

**When to use async vs threading vs multiprocessing:**

| Scenario | Best Approach |
|----------|--------------|
| Many concurrent API calls | `async/await` |
| Database queries (with async driver) | `async/await` |
| CPU-bound computation | `multiprocessing` |
| Legacy sync library with I/O | `threading` or `asyncio.run_in_executor` |
| Spark jobs | PySpark (JVM handles parallelism) |

**Caveat:** Mixing sync and async incorrectly causes deadlocks. Never call a sync blocking function inside an async function without `run_in_executor`:
```python
# Wrong — blocks the event loop
async def bad_example():
    result = requests.get(url)  # Sync call inside async!

# Correct — offload to thread pool
async def good_example():
    loop = asyncio.get_event_loop()
    result = await loop.run_in_executor(None, requests.get, url)
```

---

## Q26. Explain Python context managers. How do you implement a custom one for database connections?

**Answer:**

Context managers implement the `__enter__` / `__exit__` protocol (or use `@contextmanager` generator syntax) to ensure resources are properly acquired and released, even if exceptions occur.

```python
# Class-based context manager
class DatabaseConnection:
    def __init__(self, dsn: str, pool_size: int = 5):
        self.dsn = dsn
        self.pool_size = pool_size
        self.connection = None
        
    def __enter__(self):
        self.connection = psycopg2.connect(self.dsn)
        return self.connection
    
    def __exit__(self, exc_type, exc_val, exc_tb):
        if exc_type is not None:
            # Exception occurred — rollback
            self.connection.rollback()
            print(f"Transaction rolled back due to: {exc_val}")
        else:
            # Success — commit
            self.connection.commit()
        self.connection.close()
        return False  # Don't suppress the exception

# Usage
with DatabaseConnection("postgresql://...") as conn:
    cursor = conn.cursor()
    cursor.execute("INSERT INTO events VALUES (%s, %s)", (event_id, data))
    # Auto-commits on exit, rolls back on exception
```

**Generator-based (simpler for single resources):**
```python
from contextlib import contextmanager

@contextmanager
def managed_spark_session(app_name: str, config: dict = None):
    spark = None
    try:
        builder = SparkSession.builder.appName(app_name)
        if config:
            for key, value in config.items():
                builder = builder.config(key, value)
        spark = builder.getOrCreate()
        yield spark  # Code inside `with` block runs here
    finally:
        if spark:
            spark.stop()  # Always executes, even on exception
            print(f"SparkSession '{app_name}' stopped")

with managed_spark_session("ETL_Job", {"spark.sql.shuffle.partitions": "200"}) as spark:
    df = spark.read.parquet("s3://bucket/data/")
    df.write.parquet("s3://bucket/output/")
# SparkSession always stopped here
```

**Production pattern — S3 temp file with cleanup:**
```python
@contextmanager  
def temp_s3_staging(s3_client, bucket: str, prefix: str):
    """Context manager for temporary S3 staging with guaranteed cleanup"""
    staging_key = f"{prefix}/temp_{uuid.uuid4()}"
    try:
        yield f"s3://{bucket}/{staging_key}"
    finally:
        # Always delete temp file
        try:
            s3_client.delete_object(Bucket=bucket, Key=staging_key)
        except Exception as e:
            logging.warning(f"Failed to clean up temp file: {e}")
```

---

# PART 5 — APACHE SPARK & PYSPARK OPTIMIZATION

---

## Q27. Explain Spark's architecture. What is the role of the Driver, Executors, and the DAG?

**Answer:**

### Driver Program
The Driver is the **control plane** of a Spark application:
- Runs the `main()` function / PySpark script.
- Converts the user's code into a **logical plan**.
- The **Catalyst Optimizer** transforms the logical plan into an optimized physical plan.
- Breaks the physical plan into **stages** and **tasks**.
- Coordinates task assignment to Executors via the Cluster Manager.
- **Never processes data itself** — only orchestrates.

### Cluster Manager
Allocates resources (Executors) to the Driver's application:
- YARN (Hadoop), Kubernetes, Standalone, Apache Mesos.
- In **cluster mode**: Driver runs inside the cluster.
- In **client mode**: Driver runs on the submitting machine.

### Executors
- JVM processes launched on worker nodes.
- Execute the actual **tasks** assigned by the Driver.
- Store data in memory (RDD cache, broadcast variables) and disk (shuffle, spill).
- Report task status and results back to Driver.
- **Each partition = one task = one core for one time slot.**

### DAG (Directed Acyclic Graph)
The Spark DAG represents the **computation graph** of transformations:

```
Stage 1: Read Parquet → Filter → Project
    ↓ (shuffle boundary — wide transformation)
Stage 2: HashAggregate (partial)
    ↓ (shuffle)
Stage 3: HashAggregate (final) → Write
```

**Narrow vs Wide Transformations:**
- **Narrow:** Each output partition depends on one input partition only. `map`, `filter`, `select`, `withColumn`. Can be pipelined without shuffle.
- **Wide:** Output partition depends on multiple input partitions. Requires **shuffle** (data movement across nodes). `groupBy`, `join`, `repartition`, `distinct`. Creates a new stage boundary.

```python
# Understanding stages
df = spark.read.parquet("s3://bucket/events/")  # Stage 1 starts
filtered = df.filter(df.event_type == 'purchase')  # Narrow — same stage
aggregated = filtered.groupBy("region").sum("amount")  # WIDE — new stage (Stage 2)
aggregated.write.parquet("s3://bucket/output/")  # Action triggers execution
```

**Key metric — Shuffle Read/Write bytes:** Visible in Spark UI → Stages tab. High shuffle indicates expensive wide transformations. Minimizing shuffle is the primary optimization goal.

---

## Q28. Explain Spark's different join strategies. When does each apply and how do you control them?

**Answer:**

Spark has five join strategies, selected by the Catalyst Optimizer based on table sizes and configuration:

### 1. Broadcast Hash Join (BHJ) — The Golden Path
**Mechanism:** The smaller table is **broadcast** to every executor. Each executor builds a local hash table from it, then probes it with its partition of the larger table.
- **Zero shuffle** of the larger table.
- **Requires:** Smaller table fits in executor memory (default threshold: `spark.sql.autoBroadcastJoinThreshold = 10MB`).

```python
from pyspark.sql.functions import broadcast

# Force broadcast
df_large.join(broadcast(df_small), "customer_id")

# Or increase threshold for larger dimension tables
spark.conf.set("spark.sql.autoBroadcastJoinThreshold", "100MB")
```

### 2. Sort-Merge Join (SMJ) — Default for Large Tables
**Mechanism:** Both tables are **sorted on the join key** across matching partitions, then merged linearly.
- Requires shuffle + sort of BOTH tables.
- Works for very large tables that can't be broadcast.
- **Excellent for:** Equi-joins on large tables with similar row counts.

```python
# Force SMJ
from pyspark.sql.functions import hint
df_a.hint("merge").join(df_b, "key")
```

### 3. Shuffle Hash Join (SHJ)
**Mechanism:** Shuffle both tables by join key, then build a hash table from the smaller table on each partition.
- Faster than SMJ (no sort) when smaller side fits per-partition in memory.
- Disabled by default in newer Spark versions (`spark.sql.join.preferSortMergeJoin = true`).

### 4. Broadcast Nested Loop Join (BNLJ)
- For **non-equi joins** (e.g., range joins: `a.date BETWEEN b.start AND b.end`).
- Broadcasts one side, then does a nested loop on each partition.
- O(n×m) — avoid on large tables.

### 5. Cartesian Product
- For cross joins (no join key) — extremely expensive.
- Requires explicit `crossJoin()` in Spark (safety measure).

**Join optimization cheat sheet:**
```python
# Check which join strategy was chosen
df.explain(mode='extended')  # Look for BroadcastHashJoin, SortMergeJoin, etc.

# Common patterns
# 1. Dimension joins — always broadcast small dimension tables
fact.join(broadcast(dim_customer), "customer_id") \
    .join(broadcast(dim_product), "product_id")

# 2. Skewed key — use AQE skew join handling (Spark 3.x)
spark.conf.set("spark.sql.adaptive.skewJoin.enabled", "true")
spark.conf.set("spark.sql.adaptive.skewJoin.skewedPartitionThresholdInBytes", "256MB")

# 3. Range join optimization — use bucketing on the key
df_events.write.bucketBy(200, "user_id").sortBy("user_id").saveAsTable("events_bucketed")
df_users.write.bucketBy(200, "user_id").sortBy("user_id").saveAsTable("users_bucketed")
# Join on bucketed tables — avoids shuffle entirely (co-located buckets)
```

---

## Q29. Explain data skew in Spark. How do you detect and fix it?

**Answer:**

**Data skew** occurs when data is unevenly distributed across partitions — some partitions have many more rows than others (e.g., one key represents 80% of the data). The result: a few tasks take 10-100x longer than others, causing the job to hang at "99% complete."

**Detection:**
1. Spark UI → Stages → Task Duration distribution — huge variance indicates skew.
2. Spark UI → Stages → Metrics → Input Size per task — one task processing GBs while others do MBs.
3. Explicit profiling:
```python
# Find skewed keys
df.groupBy("customer_id") \
  .count() \
  .orderBy(col("count").desc()) \
  .show(20)
# If top key has 10M rows and median is 1K rows → severe skew
```

**Fix 1 — Salting (Manual):**
For group-by aggregations on a skewed key:
```python
import random
from pyspark.sql.functions import concat, lit, col, floor

NUM_BUCKETS = 50

# Add salt to skewed key
df_salted = df.withColumn(
    "salted_key",
    concat(col("customer_id"), lit("_"), (floor(rand() * NUM_BUCKETS)).cast("string"))
)

# First aggregation — works across salted partitions
partial_agg = df_salted.groupBy("salted_key").agg(sum("amount").alias("partial_sum"))

# Remove salt, do final aggregation
final_agg = partial_agg \
    .withColumn("customer_id", split(col("salted_key"), "_")[0]) \
    .groupBy("customer_id") \
    .agg(sum("partial_sum").alias("total_amount"))
```

**Fix 2 — Adaptive Query Execution (AQE) Skew Join (Spark 3.x+):**
```python
# Enable AQE — automatically detects and splits skewed partitions
spark.conf.set("spark.sql.adaptive.enabled", "true")
spark.conf.set("spark.sql.adaptive.skewJoin.enabled", "true")

# Thresholds — tune based on your data
spark.conf.set("spark.sql.adaptive.skewJoin.skewedPartitionFactor", "5")
spark.conf.set("spark.sql.adaptive.skewJoin.skewedPartitionThresholdInBytes", "256MB")
```

**Fix 3 — Broadcast the Skewed Side:**
If the skewed table is a dimension table, broadcast it:
```python
# If skewed_dim is < 200MB after filtering
result = fact_table.join(broadcast(skewed_dim), "skewed_key")
```

**Fix 4 — Repartition to Break Skew:**
```python
# Use a composite key that distributes more evenly
df.repartition(200, col("customer_id"), col("date"))
```

**Production insight:** The most common cause of Spark job hangs is skew on `NULL` keys in joins — NULL values all go to the same partition. Always filter or handle NULLs before joining: `df.filter(col("join_key").isNotNull())`.

---

## Q30. Explain repartition vs coalesce. When does each cause problems?

**Answer:**

Both change the number of partitions, but with fundamentally different mechanisms:

### `repartition(n, *cols)` — Full Shuffle
- Creates **exactly n partitions** via a full shuffle.
- **Even distribution** when using a column as partition key.
- **Expensive:** Triggers a shuffle (network transfer of all data).
- Use to **increase or decrease** partitions and **achieve even distribution.**

```python
# Use before a join — align partition count and keys for SMJ optimization
df = df.repartition(200, col("customer_id"))

# Use after reading a small table with many partitions
df = spark.read.parquet("s3://...").repartition(8)  # Was 200 partitions, now 8
```

### `coalesce(n)` — Partial Merge (No Shuffle)
- **Merges** existing partitions by moving data locally within executors.
- Can only **decrease** partition count.
- **No shuffle** — very cheap.
- **Problem:** Can create **uneven partitions** — it combines adjacent partitions, not evenly.

```python
# Efficient way to reduce partitions before write
df.coalesce(1).write.csv("output/")  # Single output file, no shuffle

# After filter that reduced data volume dramatically
df_filtered = df.filter(df.status == 'cancelled')  # Maybe 1% of data remains
df_filtered.coalesce(10)  # Reduce from 200 to 10 — no shuffle needed
```

**When `coalesce` causes problems:**
- If you `coalesce(1)` then do a join → single-task bottleneck.
- If you `coalesce` early and partitions are severely uneven → skew-like behavior downstream.

**Rule of thumb — partition sizing:**
```python
# Target: 128MB - 256MB per partition
target_bytes = 200 * 1024 * 1024  # 200MB
data_bytes = df.rdd.countApprox(1000, 0.9)  # Estimate (expensive)

optimal_partitions = max(spark.sparkContext.defaultParallelism, 
                         data_bytes // target_bytes)
df = df.repartition(optimal_partitions)

# Or: common rule — 2-4 tasks per CPU core
num_executors = 20
cores_per_executor = 4
optimal = num_executors * cores_per_executor * 3  # 240 partitions
```

---

## Q31. Explain Spark's memory model. What causes OOM errors and how do you fix them?

**Answer:**

Spark executor memory is divided into several regions:

```
Total Executor Memory = spark.executor.memory + spark.executor.memoryOverhead
Example: 8g + 800m = 8.8g total

Within spark.executor.memory (8g):
├── Reserved Memory: 300MB (system)
├── User Memory (40% default): ~3.1g — Python UDFs, RDD metadata
└── Spark Memory (60% default): ~4.6g
    ├── Execution Memory (dynamic): ~2.3g — Joins, aggregations, sort
    └── Storage Memory (dynamic): ~2.3g — Cached RDDs/DataFrames
```

**Dynamic Allocation between Execution and Storage:**
Execution memory can borrow from Storage (evicting cached data) and vice versa. This is the **Unified Memory Model** (Spark 1.6+).

**Common OOM causes and fixes:**

### 1. Java Heap OOM (GC overhead limit exceeded)
```
java.lang.OutOfMemoryError: Java heap space
```
**Fix:** Increase `spark.executor.memory`:
```bash
spark-submit --executor-memory 16g --executor-cores 4
```

### 2. Off-Heap (Native) OOM (memoryOverhead)
Occurs when off-heap allocations (Python UDFs, PySpark serialization, native code) exceed limit:
```bash
# Increase overhead
spark-submit --conf spark.executor.memoryOverhead=4g
```

### 3. Shuffle Spill (Not OOM but performance killer)
When execution memory can't hold shuffle data → spills to local disk → then remote storage.

Check: Spark UI → Stage metrics → `Shuffle Spill (Memory)` and `Shuffle Spill (Disk)`.

**Fix:**
```python
# Increase partitions to reduce per-partition size
spark.conf.set("spark.sql.shuffle.partitions", "800")  # Default 200 is often too low

# Or increase executor memory/cores
```

### 4. Driver OOM
Happens when collecting data to Driver:
```python
# Dangerous — collects ALL data to Driver
result = df.collect()  # Can kill Driver with 100M rows

# Safe alternatives
df.write.parquet("s3://...")  # Write to storage
df.take(100)  # Take small sample
df.toPandas()  # Only for small DataFrames < driver memory
```

**Memory tuning formula:**
```python
# Calculate optimal executor config
data_size_gb = 500
target_parallelism = 500  # partitions
partition_size_mb = (data_size_gb * 1024) / target_parallelism  # ~1GB — too large

# Better: 200MB per partition → need 2560 partitions for 500GB
target_partitions = (500 * 1024) // 200  # 2560

# Executor sizing: 4-5 cores per executor (avoid HDFS throughput issues with 6+)
cores = 4
executor_memory = "8g"
memory_overhead = "2g"
```

---

## Q32. Explain Spark Structured Streaming. How do watermarks handle late data?

**Answer:**

Structured Streaming treats a live data stream as an **unbounded table** that continuously grows. Queries on this table produce result tables that update as new data arrives.

```python
# Read from Kafka
raw_stream = spark.readStream \
    .format("kafka") \
    .option("kafka.bootstrap.servers", "broker:9092") \
    .option("subscribe", "events") \
    .option("startingOffsets", "latest") \
    .load()

# Parse and process
events = raw_stream.select(
    from_json(col("value").cast("string"), schema).alias("data")
).select("data.*")

# Windowed aggregation with watermark
result = events \
    .withWatermark("event_timestamp", "10 minutes") \  # Late data tolerance
    .groupBy(
        window(col("event_timestamp"), "5 minutes", "1 minute"),
        col("region")
    ) \
    .agg(count("*").alias("event_count"), sum("amount").alias("total_amount"))

# Write to sink
query = result.writeStream \
    .format("delta") \
    .outputMode("append") \  # append, complete, update
    .option("checkpointLocation", "s3://bucket/checkpoints/events/") \
    .trigger(processingTime="30 seconds") \
    .start()
```

### Watermarks — Handling Late-Arriving Data

Without watermarks, Spark must keep **all past window state** indefinitely (waiting for late data) — unbounded memory growth.

**Watermark definition:** "I will wait up to N minutes for late data. Data arriving more than N minutes late will be discarded."

```python
.withWatermark("event_timestamp", "10 minutes")
```

**How it works:**
```
Event time:    T                          T + 10min    T + 20min
                |___________________________|____________|
Watermark:     T - 10min                T             T + 10min
                                                ↑
                               Spark drops data older than watermark
```

**Output modes:**
- **`append`:** Only writes final, closed windows (watermark-triggered). No updates to already-written data. Best for streaming to data lakes.
- **`complete`:** Rewrites the entire result table every trigger. Only for small aggregations.
- **`update`:** Writes only changed rows — requires a sink that supports upserts.

**Checkpoint internals:**
```
checkpointLocation/
├── offsets/           ← Kafka offsets — "what was processed"
├── commits/           ← Committed micro-batches
└── state/             ← Window aggregation state (RocksDB backend in Spark 3.x)
```

**Production insight:** Always set `spark.sql.streaming.stateStore.rocksdb.enabled = true` for large stateful streams — RocksDB state backend spills to disk, preventing OOM from large state. The default in-memory state store can OOM with large time windows or high-cardinality keys.

---

# PART 6 — APACHE AIRFLOW

---

## Q33. Explain Airflow's architecture. What are the key components?

**Answer:**

Apache Airflow is a **workflow orchestration platform** — it schedules, monitors, and manages pipeline dependencies. It is explicitly **not** a data processing engine.

### Core Components:

**1. Scheduler**
- The heart of Airflow.
- Parses DAG files (Python), evaluates scheduling intervals, creates `DagRun` and `TaskInstance` objects.
- Submits ready tasks to the Executor.
- **Critical:** In HA setups, multiple schedulers can run simultaneously (Airflow 2.x supports multiple scheduler instances).

**2. Executor**
- Defines HOW tasks run:
  - `LocalExecutor`: Tasks in separate processes on the scheduler machine. Good for small setups.
  - `CeleryExecutor`: Tasks dispatched to a pool of Celery workers via a message broker (Redis/RabbitMQ). Horizontal scaling.
  - `KubernetesExecutor`: Each task runs in its own Kubernetes pod. Maximum isolation and resource efficiency.
  - `CeleryKubernetesExecutor`: Hybrid — routine tasks on Celery workers, resource-intensive tasks on K8s pods.

**3. Metadata Database (PostgreSQL / MySQL)**
- Stores all state: DAG definitions, task instances, run history, variables, connections, SLA misses.
- The source of truth for the Airflow UI and scheduler.
- **Critical production concern:** Metadata DB performance directly impacts scheduler performance. Regular cleanup (`airflow db clean`) is essential.

**4. Web Server**
- Flask application serving the Airflow UI.
- Reads metadata DB to display DAG runs, task logs, status.
- Does NOT affect scheduling directly — can be restarted without impacting runs.

**5. Workers (Celery/K8s)**
- Execute the actual task code.
- Fetch task details from the metadata DB, run the task, report result back.

**6. Triggerer**
- New in Airflow 2.2 — handles async sensors and deferrables.
- Allows sensors to wait without occupying a worker slot (huge efficiency gain).

### DAG Processing Flow:
```
DAG file in /dags/ folder
    → Scheduler parses file (every 30 seconds by default)
    → Creates DagRun at scheduled time
    → Evaluates task dependencies
    → Submits ready tasks to Executor queue
    → Worker picks up task
    → Worker executes task code
    → Reports success/failure to metadata DB
    → Scheduler evaluates downstream dependencies
```

---

## Q34. Compare LocalExecutor, CeleryExecutor, and KubernetesExecutor.

**Answer:**

### LocalExecutor
```python
# airflow.cfg
executor = LocalExecutor
parallelism = 32  # Max concurrent tasks
```

**How it works:** Scheduler spawns subprocess per task on the same machine.

| Pros | Cons |
|------|------|
| Simple setup — no extra infrastructure | Single machine — no horizontal scaling |
| Good for < 50 concurrent tasks | Scheduler and tasks compete for same CPU/RAM |
| Debug-friendly | Single point of failure |

**Best for:** Small teams, CI/CD pipelines, development, < 50 DAGs.

### CeleryExecutor
```python
executor = CeleryExecutor
broker_url = redis://redis:6379/0
result_backend = db+postgresql://airflow:pass@postgres/airflow
```

**How it works:** Scheduler publishes tasks to a Redis/RabbitMQ queue. Celery workers consume from the queue. Multiple worker machines can be added.

| Pros | Cons |
|------|------|
| Horizontal scaling — add workers | Requires Redis/RabbitMQ infrastructure |
| Worker specialization (queues) | All workers need same environment/packages |
| Battle-tested, mature | Worker fleet management overhead |

**Worker queues for task routing:**
```python
@task(queue='gpu_queue')
def train_model():
    ...

@task(queue='light_tasks')
def send_notification():
    ...
```

### KubernetesExecutor
```python
executor = KubernetesExecutor
# Each task = its own K8s Pod
```

**How it works:** Scheduler creates a K8s pod per task via the K8s API. Pod runs the task, reports result, terminates.

| Pros | Cons |
|------|------|
| Perfect isolation per task | Pod startup overhead (~15-30 seconds) |
| Per-task resource specs (CPU/GPU/memory) | Requires K8s expertise |
| Auto-cleanup — no lingering workers | Not ideal for latency-sensitive tasks |
| Dynamic environment per task (different Docker images) | Higher complexity |

**Per-task resource overrides:**
```python
from airflow.providers.cncf.kubernetes.operators.kubernetes_pod import KubernetesPodOperator

KubernetesPodOperator(
    task_id='heavy_transform',
    image='my-etl:v1.2',
    container_resources=V1ResourceRequirements(
        requests={'memory': '8Gi', 'cpu': '4'},
        limits={'memory': '16Gi', 'cpu': '8'}
    )
)
```

**Production recommendation:** KubernetesExecutor is the gold standard for production at scale — it handles heterogeneous resource requirements, isolates failures, and leverages K8s autoscaling. The pod startup overhead is the main tradeoff.

---

## Q35. Explain the TaskFlow API. How does it differ from traditional Operator-based DAGs?

**Answer:**

The **TaskFlow API** (Airflow 2.0+) uses Python decorators to define DAGs and tasks, eliminating boilerplate and handling XCom passing automatically.

### Traditional Operator Style:
```python
from airflow.operators.python import PythonOperator
from airflow.utils.dates import days_ago

def extract_data(**context):
    data = fetch_from_api()
    context['ti'].xcom_push(key='raw_data', value=data)  # Manual XCom

def transform_data(**context):
    raw = context['ti'].xcom_pull(task_ids='extract', key='raw_data')  # Manual XCom
    return clean_and_transform(raw)

with DAG('etl_dag', schedule_interval='@daily', start_date=days_ago(1)) as dag:
    extract_task = PythonOperator(task_id='extract', python_callable=extract_data)
    transform_task = PythonOperator(task_id='transform', python_callable=transform_data)
    extract_task >> transform_task  # Explicit dependency
```

### TaskFlow API Style:
```python
from airflow.decorators import dag, task
from datetime import datetime

@dag(schedule_interval='@daily', start_date=datetime(2024, 1, 1))
def etl_pipeline():
    
    @task()
    def extract() -> dict:
        return fetch_from_api()  # Return value auto-pushed to XCom
    
    @task()
    def transform(raw_data: dict) -> list:
        return clean_and_transform(raw_data)  # Input auto-pulled from XCom
    
    @task()
    def load(clean_data: list) -> None:
        insert_to_db(clean_data)
    
    # Dependencies inferred from data flow
    raw = extract()
    clean = transform(raw)
    load(clean)

dag_instance = etl_pipeline()
```

**Advantages of TaskFlow:**
1. **Automatic XCom handling** — return values are serialized and passed between tasks transparently.
2. **Type annotations** — cleaner, more Pythonic.
3. **Dependencies from data flow** — no explicit `>>` needed when task outputs are chained.
4. **Dataset-aware scheduling** — TaskFlow integrates cleanly with Dataset scheduling (Airflow 2.4+).

**Custom XCom backend for large data:**
```python
# Default XCom stores in metadata DB — dangerous for large data (> 1MB)
# Use S3 XCom backend:
@task()
def heavy_extract() -> str:  # Return S3 path, not the data itself
    df = load_large_dataset()
    path = f"s3://temp-bucket/xcom/{run_id}/extract.parquet"
    df.to_parquet(path)
    return path  # Pass path, not data

@task()
def heavy_transform(data_path: str) -> str:
    df = pd.read_parquet(data_path)
    # ... transform
    output_path = data_path.replace('extract', 'transformed')
    df.to_parquet(output_path)
    return output_path
```

---

## Q36. How do you implement idempotent DAGs? Why is it critical for production?

**Answer:**

An **idempotent DAG** produces the same result whether it runs once or multiple times for the same logical date. This is critical because:
- Tasks can fail and be retried.
- Backfills re-run historical periods.
- Manual re-triggers for data quality fixes.

**Non-idempotent patterns (dangerous):**
```python
# WRONG — APPEND without checking — creates duplicates on retry
def load_data(**context):
    df = transform_data()
    df.to_sql('sales', engine, if_exists='append')  # Duplicates on retry!
```

**Idempotent patterns:**

### 1. DELETE-INSERT (Logical Date Partitioned)
```python
@task()
def load_data(logical_date: str) -> None:
    """Delete data for this date, then re-insert — safe to retry"""
    with engine.begin() as conn:
        conn.execute(
            text("DELETE FROM sales WHERE sale_date = :date"),
            {"date": logical_date}
        )
        df = transform_data(logical_date)
        df.to_sql('sales', conn, if_exists='append', index=False)
```

### 2. MERGE / UPSERT (Based on Natural Key)
```python
@task()
def upsert_customers(data: list) -> None:
    """Insert or update based on customer_id — safe to retry"""
    upsert_sql = """
        INSERT INTO customers (customer_id, name, email, updated_at)
        VALUES (:customer_id, :name, :email, :updated_at)
        ON CONFLICT (customer_id) 
        DO UPDATE SET
            name = EXCLUDED.name,
            email = EXCLUDED.email,
            updated_at = EXCLUDED.updated_at
    """
    session.execute(text(upsert_sql), data)
```

### 3. Partitioned Overwrite (Spark)
```python
@task()
def spark_load(logical_date: str) -> None:
    spark.conf.set("spark.sql.sources.partitionOverwriteMode", "dynamic")
    df = transform_data(logical_date)
    df.withColumn("partition_date", lit(logical_date)) \
      .write \
      .mode("overwrite") \
      .partitionBy("partition_date") \
      .parquet("s3://datalake/sales/")
    # Only overwrites the specific date partition — safe for other dates
```

### 4. Idempotent S3 paths using logical_date
```python
@task()
def extract(data_interval_start, data_interval_end):
    # Path includes the run interval — deterministic, unique per period
    output_path = f"s3://raw/{data_interval_start.date()}/events.parquet"
    
    if s3_key_exists(output_path):
        logger.info(f"Output already exists at {output_path}, skipping extraction")
        return output_path
    
    data = fetch_api(data_interval_start, data_interval_end)
    write_to_s3(data, output_path)
    return output_path
```

**Production insight:** Use `data_interval_start` and `data_interval_end` (Airflow 2.2+) instead of `execution_date` for clarity. These represent the data time window, not when the DAG actually ran. Design every task to be **stateless** — its output should be completely determined by its inputs, not by execution order or external mutable state.

---

## Q37. What are Sensors in Airflow? Explain the difference between poke and reschedule modes. When should you use Deferrable Operators?

**Answer:**

**Sensors** are special operators that wait for a condition to be true before proceeding.

```python
from airflow.sensors.s3_key_sensor import S3KeySensor
from airflow.sensors.external_task import ExternalTaskSensor
from airflow.sensors.base import BaseSensorOperator

# Wait for upstream S3 file
wait_for_file = S3KeySensor(
    task_id='wait_for_upstream_file',
    bucket_name='data-lake',
    bucket_key='raw/{{ ds }}/events.parquet',
    poke_interval=60,          # Check every 60 seconds
    timeout=3600,              # Fail after 1 hour
    mode='reschedule'          # Release worker slot between checks
)

# Wait for another DAG to complete
wait_for_dag = ExternalTaskSensor(
    task_id='wait_for_etl_dag',
    external_dag_id='upstream_etl',
    external_task_id='final_load',
    allowed_states=['success'],
    mode='reschedule'
)
```

### Poke Mode vs Reschedule Mode

**Poke Mode:**
- Worker slot is **held** while the sensor waits.
- Sensor polls every `poke_interval` seconds.
- Simple but wasteful — a worker holding a slot while sleeping.
- Recommended only for very short wait times (< 5 minutes).

**Reschedule Mode:**
- Worker slot is **released** between checks.
- Scheduler re-queues the sensor at each interval.
- Much more resource-efficient for long waits.
- **Use this for most production sensors.**

**Deferrable Operators (Airflow 2.2+):**
```python
from airflow.providers.amazon.aws.sensors.s3 import S3KeySensorAsync

# Uses the Triggerer component — zero worker slots during wait
wait_for_file = S3KeySensorAsync(
    task_id='wait_async',
    bucket_name='data-lake',
    bucket_key='raw/{{ ds }}/events.parquet',
    # Triggers AWS EventBridge or polls via async HTTP — no worker slot held
)
```

**Deferrable vs Reschedule:**
- **Reschedule:** Releases worker slot but still uses Scheduler resources and DB writes every interval.
- **Deferrable:** Hands control to the **Triggerer** component entirely. No scheduler overhead, no DB polling. The triggerer uses asyncio to handle thousands of concurrent waits with minimal resources.

**Use deferrable when:** You have hundreds/thousands of concurrent sensors waiting long periods. Without deferrable, you'd need hundreds of worker slots doing nothing.

---
# PART 7 — dbt (DATA BUILD TOOL)

---

## Q38. Explain dbt's core concepts. What problem does it solve?

**Answer:**

dbt (data build tool) solves the **transformation layer** problem in the modern data stack. Before dbt, SQL transformations were managed as unversioned, untested, tangled stored procedures or ad-hoc scripts — impossible to maintain at scale.

**dbt's core value proposition:** Bring **software engineering best practices** (version control, testing, documentation, modularity) to SQL-based data transformations.

### Core Concepts:

**1. Models** — SQL `SELECT` statements (one file = one table/view):
```sql
-- models/mart/fct_orders.sql
{{ config(
    materialized='incremental',
    unique_key='order_id',
    schema='mart'
) }}

SELECT
    o.order_id,
    o.customer_id,
    c.customer_tier,
    o.order_amount,
    o.order_status,
    o.created_at
FROM {{ ref('stg_orders') }} o          -- ref() creates dependency
LEFT JOIN {{ ref('dim_customers') }} c  -- ref() on another model
    ON o.customer_id = c.customer_id
{% if is_incremental() %}
WHERE o.created_at > (SELECT MAX(created_at) FROM {{ this }})
{% endif %}
```

**2. `ref()`** — Creates the **dependency graph**. dbt parses all `ref()` calls to build the DAG, determines execution order, and substitutes the correct database schema.table at compile time.

**3. `source()`** — References raw source tables (not dbt models):
```sql
-- models/staging/stg_orders.sql
SELECT order_id, customer_id, amount, created_at
FROM {{ source('raw_db', 'orders') }}  -- Defined in sources.yml
```

**4. Tests** — Data quality assertions run after each build:
```yaml
# models/schema.yml
models:
  - name: fct_orders
    columns:
      - name: order_id
        tests:
          - unique
          - not_null
      - name: customer_id
        tests:
          - not_null
          - relationships:
              to: ref('dim_customers')
              field: customer_id
      - name: order_status
        tests:
          - accepted_values:
              values: ['pending', 'processing', 'shipped', 'delivered', 'cancelled']
```

**5. Documentation** — Auto-generated from schema.yml descriptions + lineage graph via `dbt docs generate && dbt docs serve`.

**The dbt workflow:**
```bash
dbt debug          # Test connection
dbt run            # Execute all models
dbt test           # Run data tests
dbt docs generate  # Generate docs
dbt build          # run + test + snapshot in one command (recommended for CI)
```

---

## Q39. Explain dbt materializations. When do you use table, view, incremental, and ephemeral?

**Answer:**

A **materialization** defines how dbt physically persists a model in the database.

### 1. `view` — Virtual (Default)
```sql
{{ config(materialized='view') }}
```
- Creates a SQL view — no data stored.
- Query re-executed every time the view is queried.
- **Use for:** Staging models, simple transformations, rarely queried models, when freshness > performance.
- **Avoid for:** Complex transformations queried frequently — re-executes heavy logic each time.

### 2. `table` — Full Rebuild Each Run
```sql
{{ config(materialized='table') }}
```
- Drops and recreates the table every `dbt run`.
- Data is physically stored — fast to query.
- **Use for:** Smaller datasets (< 10M rows), reference/dimension tables, when full refresh is acceptable.
- **Avoid for:** Large fact tables where full rebuild takes hours.

### 3. `incremental` — Append/Merge Only New Data
```sql
{{ config(
    materialized='incremental',
    unique_key='order_id',          -- For merge/upsert strategy
    incremental_strategy='merge',   -- or 'append', 'delete+insert'
    on_schema_change='append_new_columns'
) }}

SELECT order_id, customer_id, amount, event_ts
FROM {{ source('raw', 'orders') }}

{% if is_incremental() %}
  -- Only process new/updated records on incremental runs
  WHERE event_ts > (SELECT COALESCE(MAX(event_ts), '2000-01-01') FROM {{ this }})
{% endif %}
```

**Incremental strategies:**
- `append` — Insert new rows only (no updates). Fastest. Requires immutable source data.
- `merge` — Upsert: update existing rows, insert new ones. Requires `unique_key`. Best for mutable sources.
- `delete+insert` — Delete matching rows, re-insert. Useful for partition-aligned data.
- `insert_overwrite` — BigQuery/Spark-specific. Overwrites affected partitions.

**Use for:** Large fact tables, event tables, any table where full refresh is prohibitively expensive.

### 4. `ephemeral` — CTE-Only (No Database Object)
```sql
{{ config(materialized='ephemeral') }}
```
- Not stored in the database at all.
- Inlined as a CTE into any model that `ref()`s it.
- **Use for:** Lightweight transformations shared across models, avoid database object proliferation.
- **Avoid for:** Models referenced by many other models — the CTE is duplicated each time.

### Decision Matrix:
| Model Type | Size | Query Frequency | Recommended |
|-----------|------|-----------------|-------------|
| Raw staging | Any | High | `view` |
| Small lookup table | < 1M rows | High | `table` |
| Large fact table | > 100M rows | High | `incremental` |
| Shared sub-logic | Small | Via other models | `ephemeral` |
| Reporting layer | Medium | Very high | `table` with partitioning |

---

## Q40. Explain dbt Snapshots (SCD Type 2). How do you implement slowly changing dimensions?

**Answer:**

A **Slowly Changing Dimension (SCD Type 2)** tracks the **history of changes** to dimension attributes by inserting new rows rather than overwriting, with effective date ranges.

```sql
-- snapshots/snp_customers.sql
{% snapshot snp_customers %}

{{ config(
    target_database='analytics',
    target_schema='snapshots',
    unique_key='customer_id',
    strategy='timestamp',            -- or 'check'
    updated_at='updated_at',         -- timestamp column for change detection
    invalidate_hard_deletes=True     -- Mark deleted source rows as invalid
) }}

SELECT
    customer_id,
    name,
    email,
    subscription_tier,
    country,
    updated_at
FROM {{ source('crm', 'customers') }}

{% endsnapshot %}
```

**dbt automatically manages:**
- `dbt_scd_id` — unique identifier for each snapshot row.
- `dbt_updated_at` — when the snapshot was captured.
- `dbt_valid_from` — when this version became valid.
- `dbt_valid_to` — when this version was superseded (NULL = currently active).

**Result table:**
```
customer_id | name  | tier    | dbt_valid_from | dbt_valid_to
100         | Priya | basic   | 2024-01-01     | 2024-06-15
100         | Priya | premium | 2024-06-15     | NULL         ← Current
101         | Raj   | premium | 2024-01-01     | NULL
```

**Two snapshot strategies:**

**`timestamp` strategy** — detects changes by comparing `updated_at` column (recommended):
```sql
strategy='timestamp', updated_at='updated_at'
```

**`check` strategy** — compares specific column values (when no `updated_at` available):
```sql
strategy='check',
check_cols=['name', 'email', 'subscription_tier', 'country']
```

**Querying snapshot history:**
```sql
-- Point-in-time query: Customer state on June 1, 2024
SELECT *
FROM {{ ref('snp_customers') }}
WHERE customer_id = 100
  AND dbt_valid_from <= '2024-06-01'
  AND (dbt_valid_to > '2024-06-01' OR dbt_valid_to IS NULL);

-- Join fact table to historical dimension (as-of join)
SELECT 
    o.order_id,
    o.amount,
    c.subscription_tier  -- What tier was the customer WHEN the order was placed
FROM fct_orders o
JOIN snp_customers c
  ON o.customer_id = c.customer_id
  AND o.created_at >= c.dbt_valid_from
  AND (o.created_at < c.dbt_valid_to OR c.dbt_valid_to IS NULL)
```

---

## Q41. How do you implement CI/CD with dbt? What does a production dbt pipeline look like?

**Answer:**

**Target state:** Every PR triggers automated testing. Only tested, approved models reach production.

### Project Structure:
```
dbt_project/
├── dbt_project.yml
├── profiles.yml           # Connection configs (CI uses env vars)
├── models/
│   ├── staging/           # Raw → Typed/Renamed
│   ├── intermediate/      # Business logic
│   └── mart/              # Final analytics tables
├── snapshots/
├── tests/                 # Custom SQL tests
├── macros/
├── seeds/                 # Static reference data (CSV)
└── .github/workflows/
    ├── dbt_ci.yml
    └── dbt_prod.yml
```

### GitHub Actions CI (on Pull Request):
```yaml
# .github/workflows/dbt_ci.yml
name: dbt CI

on:
  pull_request:
    paths:
      - 'dbt/**'

jobs:
  dbt-ci:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      
      - name: Set up Python
        uses: actions/setup-python@v4
        with:
          python-version: '3.11'
      
      - name: Install dbt
        run: pip install dbt-snowflake==1.7.0
      
      - name: Compile dbt (syntax check)
        run: dbt compile --profiles-dir . --target ci
        env:
          DBT_SNOWFLAKE_ACCOUNT: ${{ secrets.SF_ACCOUNT }}
          DBT_SNOWFLAKE_USER: ${{ secrets.SF_USER }}
          DBT_SNOWFLAKE_PASSWORD: ${{ secrets.SF_PASSWORD }}
      
      - name: Run changed models only
        run: |
          # Use dbt's state comparison to run only changed models
          dbt run --select state:modified+ \
                  --defer --state ./prod_artifacts \
                  --target ci
      
      - name: Run tests on changed models
        run: |
          dbt test --select state:modified+ \
                   --defer --state ./prod_artifacts \
                   --target ci
      
      - name: Generate docs
        run: dbt docs generate --target ci
      
      - name: Upload artifacts
        uses: actions/upload-artifact@v3
        with:
          name: dbt-artifacts
          path: target/
```

### Slim CI with `--defer` (Critical Pattern):
```bash
# In CI: Only build changed models, reference production data for unchanged ones
dbt run --select state:modified+ --defer --state ./prod_artifacts
```

**`--defer`** tells dbt: "For any model I'm NOT running, use the production version instead." This means CI only builds changed models but can still test with their full lineage context.

### Production Deploy (on merge to main):
```yaml
# .github/workflows/dbt_prod.yml
name: dbt Production Deploy

on:
  push:
    branches: [main]

jobs:
  dbt-prod:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      
      - name: Run full production build
        run: |
          dbt build --target prod \
                    --full-refresh \  # Monthly full refresh
                    --fail-fast       # Stop on first failure
      
      - name: Archive production artifacts
        # Save manifest.json for next CI slim comparison
        run: aws s3 cp target/manifest.json s3://dbt-artifacts/prod/manifest.json
```

**Production dbt best practices:**
1. **Separate CI and prod targets** — CI writes to a staging schema (e.g., `ci_PR_123`), never to prod.
2. **`--full-refresh` on schedule** — Weekly or monthly full refresh of incremental models to fix accumulated data drift.
3. **Source freshness checks:** `dbt source freshness` before running to detect upstream delays.
4. **Alerts on test failures** — Slack notifications via dbt Cloud or custom webhook.

---

# PART 8 — CLOUD PLATFORMS: AZURE & GCP

---

## Q42. Explain Azure Data Lake Storage Gen2 architecture. What makes it superior to Blob Storage for analytics?

**Answer:**

**ADLS Gen2** combines Azure Blob Storage's massive scale with a **hierarchical namespace (HNS)** — making it purpose-built for analytics workloads.

### Key Difference: Hierarchical Namespace
```
Blob Storage (flat namespace):
  container/a/b/c/file1.parquet  ← Just a key with "/" in the name
  container/a/b/c/file2.parquet  ← Another key, no real hierarchy

ADLS Gen2 (true hierarchy):
  filesystem/
  └── a/
      └── b/
          └── c/
              ├── file1.parquet  ← Real directory, O(1) atomic rename
              └── file2.parquet
```

**Why HNS matters for analytics:**

1. **Atomic directory operations:** Rename/move a directory with millions of files is **O(1)** — a single metadata operation. In Blob Storage, it's O(n) — must copy every file then delete originals. Critical for Spark's `_SUCCESS`-based commit protocol.

2. **POSIX-compatible permissions:** Fine-grained ACLs at file and directory level — critical for multi-tenant data platforms and compliance.

3. **Performance:** Parallel directory listing is dramatically faster — Spark job initialization on HNS tables is 10-100x faster than equivalent Blob containers.

### ADLS Gen2 Access Patterns:
```python
# Using Azure Storage Python SDK
from azure.storage.filedatalake import DataLakeServiceClient

service_client = DataLakeServiceClient(
    account_url="https://account.dfs.core.windows.net",  # .dfs. not .blob.
    credential=DefaultAzureCredential()
)

# Create directory
directory_client = service_client \
    .get_file_system_client("bronze") \
    .get_directory_client("events/2024/06")
directory_client.create_directory()

# Set ACL on directory (inherits to new files)
acl = "user:data-engineers-sp:rwx,user:read-only-group:r-x"
directory_client.set_access_control(acl=acl)
```

### Integration with Databricks:
```python
# ABFS protocol (Azure Blob File System driver)
spark.conf.set(
    "fs.azure.account.auth.type.account.dfs.core.windows.net",
    "OAuth"
)
spark.conf.set(
    "fs.azure.account.oauth.provider.type.account.dfs.core.windows.net",
    "org.apache.hadoop.fs.azurebfs.oauth2.ClientCredsTokenProvider"
)

df = spark.read.parquet("abfss://bronze@account.dfs.core.windows.net/events/2024/")
```

---

## Q43. Explain Azure Synapse Analytics architecture. How does it compare to Databricks?

**Answer:**

**Azure Synapse Analytics** is Microsoft's unified analytics platform combining data warehousing (Synapse SQL Pools) and big data processing (Spark Pools) with an integrated workspace.

### Synapse Components:

**1. Dedicated SQL Pool (formerly SQL Data Warehouse)**
- MPP (Massively Parallel Processing) architecture.
- Data distributed across **60 compute nodes** via hash/round-robin distribution.
- **Best for:** BI workloads, complex analytical queries on structured data, high concurrency.
- **Scaling:** DWUs (Data Warehouse Units) — pause when not in use to save costs.

```sql
-- Distribution matters enormously
CREATE TABLE fct_sales
WITH (
    DISTRIBUTION = HASH(customer_id),  -- Co-locate data for join on customer_id
    CLUSTERED COLUMNSTORE INDEX        -- Default, best for analytics
);

-- Avoid round-robin for large tables joined on a column
-- Avoid replicated for tables > 2GB
```

**2. Serverless SQL Pool**
- Query files in ADLS Gen2 directly using T-SQL — no data loading.
- Pay per TB scanned.
- **Best for:** Data exploration, ad-hoc queries, external table queries.

```sql
-- Query Parquet in ADLS directly
SELECT TOP 100 *
FROM OPENROWSET(
    BULK 'https://account.dfs.core.windows.net/bronze/events/**',
    FORMAT='PARQUET'
) AS events;
```

**3. Apache Spark Pools**
- Managed Spark clusters within Synapse.
- Integrated with ADLS, Synapse SQL, Power BI.

### Synapse vs Databricks:

| Feature | Azure Synapse | Databricks |
|---------|--------------|------------|
| SQL Warehouse | Dedicated SQL Pool (mature, MPP) | Databricks SQL (Photon engine) |
| Spark | Basic Spark integration | Deep Spark optimization (Delta, Photon, Unity Catalog) |
| Delta Lake | Limited support | Native, deeply integrated |
| ML/AI | Limited (Azure ML integration) | MLflow, feature store, model registry built-in |
| Governance | Purview integration | Unity Catalog (superior) |
| Cost model | Complex DWU/Spark billing | Per-DBU with spot instances |
| Best for | Pure SQL BI workloads | Modern lakehouse, ML, complex engineering |

**Production decision:** Most new architectures on Azure use **ADLS Gen2 + Databricks + dbt** over Synapse SQL Pool unless there's a specific SQL DW requirement or existing investment.

---

## Q44. Explain BigQuery's architecture. How does Dremel, Colossus, and Jupiter work together?

**Answer:**

BigQuery is built on three Google infrastructure pillars that together enable its "query TB in seconds" capability:

### Colossus — Distributed Storage
- Google's next-generation distributed file system (successor to GFS).
- Stores all BigQuery data as **columnar Capacitor files** (Google's internal columnar format, similar to Parquet).
- Data is stored in a **separate tier** from compute — the foundation of BQ's serverless model.
- Massive replication and automatic compression.

### Jupiter — Petabit Network
- Google's internal datacenter network providing **1+ petabit/second** of aggregate bandwidth.
- The critical enabler for separating compute from storage — data can flow from Colossus to compute nodes at network speed, not disk speed.
- Makes the "scan TB from remote storage" model practical.

### Dremel — Query Execution Engine
- Columnar, tree-based MPP query engine.
- **Execution tree structure:**
  ```
  Root Server (1)
  ├── Mixer Nodes (N)  ← Partial aggregations, query routing
  └── Leaf Nodes (M)  ← Physical data scanning workers
  ```
- Leaf nodes read Capacitor columns directly from Colossus.
- Mixers aggregate partial results and return to root.
- **Slot = 1 unit of CPU** (thread). BigQuery auto-allocates slots dynamically.

### BigQuery Storage Format — Capacitor with Dremel Encoding
BigQuery stores **nested/repeated fields** natively using **Dremel's record shredding algorithm**:
```sql
-- BigQuery natively stores nested records
SELECT 
    order_id,
    customer.name,
    customer.address.city,
    ARRAY_LENGTH(line_items) AS item_count,
    line_items[OFFSET(0)].product_id AS first_item
FROM orders
WHERE customer.address.country = 'IN'  -- Pruned at column level
```

No denormalization required — nested structures are first-class citizens.

---

## Q45. How do you optimize BigQuery costs and performance?

**Answer:**

BigQuery has two pricing models: **On-demand** (pay per TB scanned) and **Capacity** (pay per slot-hour). Optimization strategies differ by model:

### For On-Demand (per TB scanned):

**1. Partition Pruning:**
```sql
-- ALWAYS filter on partition column
SELECT * FROM events
WHERE DATE(event_timestamp) = '2024-06-15'
-- Scans only one day's partition vs entire table

-- Check partitioning
SELECT table_name, partition_expiration_ms
FROM `project.dataset.__PARTITIONS_SUMMARY__`;
```

**2. Clustering (Automatic Sort Order):**
```sql
CREATE TABLE events
PARTITION BY DATE(event_timestamp)
CLUSTER BY region, event_type  -- Sorts within each partition
AS SELECT ...;

-- Queries filtering on region AND event_type benefit from block pruning
SELECT * FROM events
WHERE DATE(event_timestamp) = '2024-06-15'
  AND region = 'APAC'  -- Reads only APAC cluster blocks
  AND event_type = 'purchase'
```

**3. Avoid SELECT *:**
```sql
-- Bad: Scans all columns
SELECT * FROM large_table;

-- Good: Only scan needed columns (columnar — zero cost for unselected)
SELECT order_id, amount, customer_id FROM large_table;
```

**4. Use LIMIT carefully (doesn't reduce scan cost):**
```sql
-- SELECT * still scans everything even with LIMIT
SELECT * FROM large_table LIMIT 100;  -- Full scan cost!

-- Use partitioned table + WHERE for cost reduction
SELECT * FROM large_table 
WHERE _PARTITIONDATE = '2024-06-15' 
LIMIT 100;
```

**5. Materialize repeated subqueries with CTE or partitioned table:**
```sql
-- Bad: Subquery re-scanned for each reference
SELECT a.*, (SELECT COUNT(*) FROM events e WHERE e.user_id = a.user_id) 
FROM users a;

-- Good: Pre-aggregate
WITH user_event_counts AS (
    SELECT user_id, COUNT(*) AS cnt FROM events GROUP BY user_id
)
SELECT a.*, u.cnt FROM users a LEFT JOIN user_event_counts u ON a.user_id = u.user_id;
```

### For Capacity Pricing (slots):

**6. Materialized Views:**
```sql
CREATE MATERIALIZED VIEW mv_daily_revenue
OPTIONS (enable_refresh = true, refresh_interval_minutes = 60)
AS
SELECT DATE(created_at) AS dt, region, SUM(amount) AS revenue
FROM orders
GROUP BY 1, 2;
-- BQ auto-refreshes and uses this for matching queries
```

**7. Reservations and Workload Management:**
```sql
-- Create a reservation for production workloads
-- via console or API: 500 baseline slots, auto-scaling to 2000
```

**8. Table Expiry and Cost Control:**
```sql
-- Set dataset expiry for temp tables
ALTER TABLE my_temp_table SET OPTIONS (expiration_timestamp = TIMESTAMP '2024-07-01');
```

---

## Q46. Explain Google Cloud Pub/Sub vs Kafka. When do you choose each?

**Answer:**

Both are distributed messaging systems for event streaming, but with fundamentally different operational models:

### Cloud Pub/Sub
- **Fully managed** — zero infrastructure management.
- **Serverless** — auto-scales to millions of messages/second with no provisioning.
- **Push and Pull** delivery models.
- **Message retention:** 7 days maximum.
- **No concept of partitions or consumer offsets** — you can't replay from a specific offset.
- **At-least-once delivery** — deduplication is the consumer's responsibility.

```python
from google.cloud import pubsub_v1

publisher = pubsub_v1.PublisherClient()
topic_path = publisher.topic_path('project-id', 'events')

future = publisher.publish(topic_path, data=json.dumps(event).encode(), 
                          source='api', env='prod')
future.result()
```

**Best for:**
- Decoupled microservice communication on GCP.
- Event-driven architectures where you don't need offset management.
- Integration with Dataflow / Cloud Functions.
- Very high throughput with zero ops overhead.

### Apache Kafka (on GCP: Confluent Cloud, Google's Managed Kafka)
- **Rich semantics:** Partitions, consumer groups, offset management, compaction.
- **Exactly-once semantics** possible with transactions.
- **Long-term retention** (days to forever via log compaction).
- **Replay capability** — rewind to any offset, re-process history.
- **Ecosystem** — Kafka Streams, ksqlDB, Kafka Connect, Schema Registry.
- **More complex** to operate (or pay Confluent's premium).

| Feature | Pub/Sub | Kafka |
|---------|---------|-------|
| Managed | Fully (GCP) | Self-managed or Confluent |
| Throughput | Auto-scales | Partition-bound |
| Message replay | No (only 7 days via seek) | Full history with retention |
| Ordering guarantee | Per-ordering key | Per-partition |
| Consumer groups | Yes (subscription model) | Yes (offset-based) |
| Schema enforcement | No (PubSub Lite has Avro) | Confluent Schema Registry |
| Cost model | Pay per message | Pay per throughput/storage |

**Decision:**
- Pure GCP, microservices, want zero ops → **Pub/Sub**.
- Complex event streaming, CDC, need Schema Registry, multi-datacenter, Kafka Streams → **Kafka** (Confluent on GCP or Google Managed Kafka).
- Dataflow pipelines as consumers → **Pub/Sub** (native integration) or Kafka (with Dataflow Kafka connector).

---

## Q47. Explain Google Dataflow (Apache Beam). How does its unified batch/stream model work?

**Answer:**

**Apache Beam** is a unified programming model for both **batch** and **streaming** data processing. **Google Dataflow** is the fully managed execution engine for Beam pipelines on GCP.

### Beam's Core Abstractions:

**PCollection** — The distributed dataset (like Spark's RDD/DataFrame):
```python
import apache_beam as beam

with beam.Pipeline(runner='DataflowRunner', options=options) as p:
    
    # Create PCollection from GCS (batch) or Pub/Sub (stream)
    events = (
        p 
        | 'Read from PubSub' >> beam.io.ReadFromPubSub(
            subscription='projects/project/subscriptions/events-sub')
        | 'Parse JSON' >> beam.Map(json.loads)
    )
    
    # Transform
    enriched = (
        events
        | 'Filter active' >> beam.Filter(lambda e: e['status'] == 'active')
        | 'Add processing time' >> beam.Map(lambda e: {**e, 'processed_at': time.time()})
    )
    
    # Windowed aggregation (streaming-specific)
    windowed = (
        enriched
        | 'Add timestamps' >> beam.Map(lambda e: beam.window.TimestampedValue(
            e, e['event_timestamp']))
        | 'Window' >> beam.WindowInto(
            beam.window.FixedWindows(300),  # 5-minute windows
            allowed_lateness=beam.window.Duration(seconds=600)  # 10min late data
        )
        | 'Group and count' >> beam.combiners.Count.PerElement()
    )
    
    # Write to BigQuery
    windowed | 'Write to BQ' >> beam.io.WriteToBigQuery(
        'project:dataset.table',
        write_disposition=beam.io.BigQueryDisposition.WRITE_APPEND
    )
```

**Key Beam concepts:**

| Concept | Description |
|---------|-------------|
| `PTransform` | A data transformation (Map, GroupByKey, Flatten) |
| `Window` | Time-based grouping (Fixed, Sliding, Session) |
| `Trigger` | When to emit window results |
| `Watermark` | Late data handling (same as Spark watermarks) |
| `Sink/Source` | I/O connectors |

**The unified model:**
```python
# Same pipeline code works for BATCH (GCS file) and STREAM (Pub/Sub)
# Just change the runner and source/sink
```

**Dataflow advantages:**
- **Auto-scaling** — dynamically adds/removes workers based on backlog.
- **Streaming Engine** — separates state storage from compute workers.
- **Horizontal autoscaling** — scales to 0 when idle (unique vs Spark's always-on cluster model).
- **Shuffle Service** — managed shuffle operation, faster than local disk-based shuffle.

---

# PART 9 — CI/CD FOR DATA PLATFORMS

---

## Q48. How do you design CI/CD for data pipelines? What are the unique challenges vs application CI/CD?

**Answer:**

Data pipeline CI/CD has unique challenges that application CI/CD doesn't face:
1. **Test data** — You can't mock a 10TB production table.
2. **Non-determinism** — Pipelines processing real data produce different outputs over time.
3. **Infrastructure dependencies** — Spark clusters, Snowflake, Kafka can't easily be containerized locally.
4. **Data quality validation** — Code correctness ≠ data correctness.

### CI/CD Pipeline Architecture for Data:

```
Developer PR
    ↓
┌─────────────────────────────────────────────────────┐
│ CI Pipeline (GitHub Actions)                        │
│  ├── 1. Lint & Format (ruff, sqlfluff, black)       │
│  ├── 2. Unit Tests (pytest, dbt compile)            │
│  ├── 3. Integration Tests (against CI data env)     │
│  ├── 4. Schema Validation (great_expectations)      │
│  └── 5. dbt Slim CI (state:modified+ with defer)    │
└─────────────────────────────────────────────────────┘
    ↓ (PR merge to main)
┌─────────────────────────────────────────────────────┐
│ CD Pipeline                                         │
│  ├── 6. Deploy to Staging (full test run)           │
│  ├── 7. Data reconciliation (staging vs prod)       │
│  ├── 8. Approval gate (manual or automated)         │
│  └── 9. Deploy to Production                        │
└─────────────────────────────────────────────────────┘
```

### GitHub Actions Example:
```yaml
# .github/workflows/data_pipeline_ci.yml
name: Data Pipeline CI

on: [pull_request]

jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - name: Lint Python
        run: |
          pip install ruff black mypy
          ruff check .
          black --check .
          mypy src/ --ignore-missing-imports
      
      - name: Lint SQL (dbt)
        run: |
          pip install sqlfluff
          sqlfluff lint models/ --dialect snowflake
  
  unit-tests:
    runs-on: ubuntu-latest
    steps:
      - name: Run pytest with coverage
        run: |
          pip install pytest pytest-cov
          pytest tests/unit/ -v --cov=src --cov-report=xml
          
  dbt-ci:
    needs: [lint, unit-tests]
    runs-on: ubuntu-latest
    steps:
      - name: dbt compile (syntax check)
        run: dbt compile --target ci
        
      - name: Run changed models with defer
        run: |
          # Download prod manifest for comparison
          aws s3 cp s3://artifacts/prod/manifest.json ./prod_artifacts/manifest.json
          dbt run --select state:modified+ --defer --state ./prod_artifacts --target ci
          dbt test --select state:modified+ --defer --state ./prod_artifacts --target ci
  
  data-quality:
    needs: [dbt-ci]
    runs-on: ubuntu-latest  
    steps:
      - name: Run Great Expectations
        run: |
          great_expectations checkpoint run nightly_ci_checkpoint
```

### Testing Strategy for Data Pipelines:

```python
# Unit tests — pure Python, no external dependencies
def test_transform_order_status():
    raw = [{"status": "ACTIVE", "amount": 100}]
    result = transform_orders(raw)
    assert result[0]["status"] == "active"  # Lowercased
    assert result[0]["amount"] == 100.0     # Float

# Integration test — uses test database/schema
@pytest.fixture
def test_db_connection():
    return create_engine(os.environ["CI_DATABASE_URL"])

def test_incremental_load(test_db_connection):
    # Load test data
    test_data = load_fixture("tests/fixtures/orders_sample.parquet")
    run_incremental_load(test_data, test_db_connection, date="2024-06-15")
    
    # Assert
    result = pd.read_sql("SELECT COUNT(*) FROM ci_orders WHERE sale_date = '2024-06-15'", 
                          test_db_connection)
    assert result.iloc[0, 0] == len(test_data)

# Data contract test
def test_schema_compatibility():
    current_schema = infer_schema_from_s3("s3://prod/events/latest/")
    expected_schema = load_schema_contract("schemas/events_v2.json")
    
    assert current_schema.is_compatible_with(expected_schema), \
        f"Schema breaking change detected: {diff}"
```

---

## Q49. Explain Terraform for data platform infrastructure. How do you manage state safely in a team?

**Answer:**

**Terraform** manages infrastructure as code (IaC) — declarative, version-controlled, reviewable.

### Typical Data Platform Terraform Structure:
```
terraform/
├── modules/
│   ├── snowflake/          # Reusable Snowflake resources
│   │   ├── main.tf
│   │   ├── variables.tf
│   │   └── outputs.tf
│   ├── gcp-bigquery/
│   └── kafka/
├── environments/
│   ├── staging/
│   │   ├── main.tf         # Calls modules with staging config
│   │   ├── backend.tf      # Remote state config
│   │   └── terraform.tfvars
│   └── production/
│       ├── main.tf
│       ├── backend.tf
│       └── terraform.tfvars
└── .github/workflows/
    └── terraform.yml
```

### Remote State with Locking:
```hcl
# terraform/environments/production/backend.tf
terraform {
  backend "gcs" {
    bucket = "tf-state-prod"
    prefix = "data-platform/state"
    # GCS automatically handles state locking
  }
  
  required_providers {
    snowflake = {
      source  = "Snowflake-Labs/snowflake"
      version = "~> 0.73"
    }
    google = {
      source  = "hashicorp/google"
      version = "~> 5.0"
    }
  }
}
```

### Snowflake Resource Example:
```hcl
# modules/snowflake/main.tf
resource "snowflake_database" "analytics" {
  name    = var.database_name
  comment = "Analytics database for ${var.environment}"
  
  data_retention_time_in_days = var.environment == "prod" ? 7 : 1
}

resource "snowflake_warehouse" "transform" {
  name           = "${var.environment}_TRANSFORM_WH"
  warehouse_size = var.environment == "prod" ? "X-LARGE" : "SMALL"
  auto_suspend   = 120
  auto_resume    = true
  
  max_cluster_count    = var.environment == "prod" ? 4 : 1
  min_cluster_count    = 1
  scaling_policy       = "ECONOMY"
}

resource "snowflake_schema" "bronze" {
  database = snowflake_database.analytics.name
  name     = "BRONZE"
}
```

### CI/CD for Terraform:
```yaml
# .github/workflows/terraform.yml
name: Terraform

on:
  pull_request:
    paths: ['terraform/**']
  push:
    branches: [main]
    paths: ['terraform/**']

jobs:
  terraform-plan:
    if: github.event_name == 'pull_request'
    steps:
      - name: Terraform Plan
        run: |
          terraform init
          terraform validate
          terraform plan -out=tfplan
          terraform show -no-color tfplan > plan.txt
      
      - name: Comment plan on PR
        uses: actions/github-script@v6
        with:
          script: |
            const plan = fs.readFileSync('plan.txt', 'utf8');
            github.rest.issues.createComment({
              body: `### Terraform Plan\n\`\`\`\n${plan}\n\`\`\``
            });
  
  terraform-apply:
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    steps:
      - name: Terraform Apply
        run: terraform apply -auto-approve tfplan
```

**State safety in teams:**
1. **Remote backend always** (GCS, S3, Terraform Cloud) — never local state files.
2. **State locking** — GCS/S3 native locking prevents concurrent applies.
3. **State isolation** — separate state files per environment (staging, prod).
4. **Never `terraform apply` locally on prod** — only via CI/CD pipeline.
5. **Terraform Workspaces** — alternative to separate directories for environment management.
6. **Sensitive values** — never in state file; use `sensitive = true` for Terraform variables, secrets in Vault/Secret Manager.

---

# PART 10 — FASTAPI

---

## Q50. Explain FastAPI's architecture. Why is it built on ASGI rather than WSGI?

**Answer:**

### WSGI (Web Server Gateway Interface) — The Legacy
WSGI is a **synchronous** Python web standard. Each request occupies a thread until it completes. Handling 1,000 concurrent requests requires 1,000 threads — expensive in memory and context switching.

```
Request → Thread 1 → handles request → blocks while waiting for DB → responds
Request → Thread 2 → handles request → blocks while waiting for DB → responds
...
# 1000 concurrent requests = 1000 blocked threads
```

**Frameworks:** Flask, Django (default).

### ASGI (Asynchronous Server Gateway Interface) — The Modern Standard
ASGI uses an **event loop** (asyncio). A single thread handles many requests by switching between them when one is waiting for I/O.

```
Request A → starts processing → awaits DB query (non-blocking)
  → (while waiting) processes Request B → awaits API call
  → (while waiting) resumes Request A (DB responded) → sends response
  → (immediately) resumes Request B → ...
# 10,000 concurrent requests on a single thread
```

**FastAPI architecture:**
```
Client Request
    ↓
Uvicorn/Hypercorn (ASGI Server)  ← Production: gunicorn + uvicorn workers
    ↓
Starlette (the routing/middleware framework FastAPI is built on)
    ↓
FastAPI (adds Pydantic validation, dependency injection, OpenAPI generation)
    ↓
Your async route handler
```

### FastAPI strengths for data platforms:
1. **Automatic request validation** via Pydantic — type errors return 422 automatically.
2. **Auto-generated OpenAPI docs** (`/docs`, `/redoc`) — zero manual documentation.
3. **Dependency Injection** — reusable auth, DB connections, feature flags.
4. **Background tasks** — fire-and-forget without blocking the response.
5. **Performance** — benchmarks near Node.js and Go for I/O-bound workloads.

---

## Q51. How does FastAPI's Dependency Injection work? Show practical patterns.

**Answer:**

FastAPI's DI system resolves **function parameters** automatically. Dependencies are just Python functions decorated or typed with `Depends()`.

### Basic Dependency — Database Session:
```python
from fastapi import FastAPI, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine, async_sessionmaker

engine = create_async_engine("postgresql+asyncpg://user:pass@host/db")
AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False)

# Dependency function
async def get_db() -> AsyncSession:
    async with AsyncSessionLocal() as session:
        try:
            yield session  # Session injected into route
            await session.commit()
        except Exception:
            await session.rollback()
            raise

# Route using the dependency
@app.get("/orders/{order_id}")
async def get_order(order_id: int, db: AsyncSession = Depends(get_db)):
    result = await db.get(Order, order_id)
    if not result:
        raise HTTPException(status_code=404, detail="Order not found")
    return result
```

### Authentication Dependency:
```python
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
import jwt

security = HTTPBearer()

async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security)
) -> dict:
    token = credentials.credentials
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=["HS256"])
        return payload
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.JWTError:
        raise HTTPException(status_code=403, detail="Invalid token")

# Protect a route
@app.get("/analytics/revenue")
async def get_revenue(
    current_user: dict = Depends(get_current_user),  # Auth enforced
    db: AsyncSession = Depends(get_db)
):
    if current_user.get("role") != "analyst":
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    ...
```

### Dependency Chains:
```python
# Dependencies can depend on other dependencies
async def get_premium_user(
    user: dict = Depends(get_current_user)  # Chains on auth
) -> dict:
    if user.get("tier") != "premium":
        raise HTTPException(status_code=402, detail="Premium subscription required")
    return user

@app.get("/advanced/query")
async def advanced_query(user: dict = Depends(get_premium_user)):
    ...
```

### Caching Dependencies (single evaluation per request):
```python
from functools import lru_cache

@lru_cache()  # Instantiated once — shared across all requests
def get_settings() -> Settings:
    return Settings()  # Reads from env vars

@app.get("/config")
async def get_config(settings: Settings = Depends(get_settings)):
    return {"database": settings.database_url.host}
```

---

## Q52. Explain Pydantic models in FastAPI. How does validation work?

**Answer:**

**Pydantic** provides data validation and serialization using Python type annotations. FastAPI uses Pydantic for:
- Request body parsing and validation.
- Response model serialization.
- Query parameter validation.

```python
from pydantic import BaseModel, Field, validator, model_validator
from datetime import datetime
from typing import Optional, List
from enum import Enum

class EventType(str, Enum):
    purchase = "purchase"
    view = "view"
    click = "click"

class IngestEventRequest(BaseModel):
    event_id: str = Field(..., min_length=36, max_length=36, 
                           pattern=r'^[0-9a-f-]{36}$',
                           description="UUID v4 format")
    event_type: EventType
    user_id: str
    amount: Optional[float] = Field(None, gt=0, le=1_000_000)
    timestamp: datetime
    metadata: dict = Field(default_factory=dict)
    
    @validator('amount')
    def amount_required_for_purchase(cls, v, values):
        if values.get('event_type') == EventType.purchase and v is None:
            raise ValueError("amount is required for purchase events")
        return v
    
    class Config:
        # Extra fields cause validation error (default is 'ignore')
        extra = 'forbid'
        # Schema examples for OpenAPI docs
        json_schema_extra = {
            "example": {
                "event_id": "550e8400-e29b-41d4-a716-446655440000",
                "event_type": "purchase",
                "user_id": "user_123",
                "amount": 99.99,
                "timestamp": "2024-06-15T10:30:00Z"
            }
        }

class IngestResponse(BaseModel):
    accepted: bool
    event_id: str
    queued_at: datetime

@app.post("/events", response_model=IngestResponse, status_code=202)
async def ingest_event(event: IngestEventRequest):
    # FastAPI auto-validates request body against IngestEventRequest
    # Returns 422 with field-level errors if validation fails
    await queue.publish(event.model_dump())
    return IngestResponse(
        accepted=True,
        event_id=event.event_id,
        queued_at=datetime.utcnow()
    )
```

**Automatic 422 response on validation failure:**
```json
{
  "detail": [
    {
      "loc": ["body", "amount"],
      "msg": "ensure this value is greater than 0",
      "type": "value_error.number.not_gt"
    }
  ]
}
```

---

## Q53. How do you implement rate limiting and security in a FastAPI data ingestion API?

**Answer:**

### Rate Limiting with Redis Sliding Window:
```python
from fastapi import Request, HTTPException
import redis.asyncio as aioredis
import time

redis_client = aioredis.from_url("redis://redis:6379")

class RateLimiter:
    def __init__(self, max_requests: int = 100, window_seconds: int = 60):
        self.max_requests = max_requests
        self.window = window_seconds
    
    async def __call__(self, request: Request) -> None:
        # Identify client (IP or API key)
        client_id = request.headers.get("X-API-Key") or request.client.host
        key = f"rate_limit:{client_id}"
        now = time.time()
        
        async with redis_client.pipeline(transaction=True) as pipe:
            # Remove events outside the window
            await pipe.zremrangebyscore(key, 0, now - self.window)
            # Count remaining events
            await pipe.zcard(key)
            # Add current request
            await pipe.zadd(key, {str(now): now})
            # Set expiry
            await pipe.expire(key, self.window)
            results = await pipe.execute()
        
        current_count = results[1]
        if current_count >= self.max_requests:
            raise HTTPException(
                status_code=429,
                detail="Rate limit exceeded",
                headers={"Retry-After": str(self.window)}
            )

# Apply globally or per-route
rate_limiter = RateLimiter(max_requests=1000, window_seconds=60)

@app.post("/events", dependencies=[Depends(rate_limiter)])
async def ingest_event(event: IngestEventRequest):
    ...
```

### JWT Authentication with Scopes:
```python
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/token")

def require_scope(required_scope: str):
    async def verify_scope(token: str = Depends(oauth2_scheme)) -> dict:
        try:
            payload = jwt.decode(token, SECRET_KEY, algorithms=["HS256"])
            scopes = payload.get("scopes", [])
            if required_scope not in scopes:
                raise HTTPException(
                    status_code=403,
                    detail=f"Scope '{required_scope}' required"
                )
            return payload
        except JWTError as e:
            raise HTTPException(status_code=401, detail=str(e))
    return verify_scope

# Read scope vs write scope
@app.get("/data", dependencies=[Depends(require_scope("data:read"))])
async def read_data():
    ...

@app.post("/events", dependencies=[Depends(require_scope("events:write"))])
async def write_event():
    ...
```

### Background Tasks for Non-Blocking Ingestion:
```python
from fastapi import BackgroundTasks

async def publish_to_kafka(event: dict):
    """Long-running operation — don't block the HTTP response"""
    await kafka_producer.send("events", value=json.dumps(event).encode())
    await kafka_producer.flush()

@app.post("/events", status_code=202)  # 202 Accepted
async def ingest_event(
    event: IngestEventRequest,
    background_tasks: BackgroundTasks
):
    # Validate immediately, process asynchronously
    event_dict = event.model_dump()
    background_tasks.add_task(publish_to_kafka, event_dict)
    
    # Return immediately — don't wait for Kafka
    return {"accepted": True, "event_id": event.event_id}
```

---

## Q54. How do you build a high-throughput FastAPI data ingestion service? What are the bottlenecks?

**Answer:**

### Architecture for High-Throughput Ingestion:

```
Client (10K req/sec)
    ↓
Load Balancer (NGINX/ALB)
    ↓
FastAPI Instances (5 pods, each: 4 uvicorn workers)
    ├── Pydantic validation (CPU-bound, ~1ms)
    ├── Async queue publish (I/O-bound, ~5ms)
    └── Return 202 Accepted
    ↓
Kafka / Redis Queue (durable buffer)
    ↓
Worker Pool (10 pods)
    ├── Batch processing
    └── Database writes (bulk upserts)
```

### Optimizations:

**1. Async database driver (critical):**
```python
# WRONG — blocks event loop
import psycopg2  # Sync driver
conn = psycopg2.connect(...)

# CORRECT — async driver
import asyncpg  # or sqlalchemy[asyncio] with asyncpg
conn = await asyncpg.connect(DATABASE_URL)

# Or SQLAlchemy async
from sqlalchemy.ext.asyncio import create_async_engine
engine = create_async_engine("postgresql+asyncpg://...", pool_size=10, max_overflow=20)
```

**2. Connection pooling:**
```python
# Database connection pool
engine = create_async_engine(
    DATABASE_URL,
    pool_size=10,           # Keep 10 connections alive
    max_overflow=20,        # Allow up to 30 total
    pool_pre_ping=True,     # Validate connections before use
    pool_recycle=3600       # Recycle after 1 hour
)
```

**3. Batch writes (don't insert row by row):**
```python
@app.post("/events/batch")
async def ingest_batch(events: List[IngestEventRequest], db: AsyncSession = Depends(get_db)):
    # One database round-trip for entire batch
    event_dicts = [e.model_dump() for e in events]
    await db.execute(
        text("INSERT INTO events (id, type, amount, ts) VALUES :values"),
        event_dicts
    )
    # Or use SQLAlchemy bulk_insert_mappings
```

**4. Async Kafka producer:**
```python
from aiokafka import AIOKafkaProducer

producer = None

@app.on_event("startup")
async def startup():
    global producer
    producer = AIOKafkaProducer(
        bootstrap_servers="kafka:9092",
        value_serializer=lambda v: json.dumps(v).encode(),
        compression_type="gzip",
        batch_size=32768,           # 32KB batch before send
        linger_ms=10                # Wait 10ms to accumulate batch
    )
    await producer.start()

@app.post("/events")
async def ingest(event: IngestEventRequest):
    # Non-blocking Kafka send
    await producer.send("events", value=event.model_dump())
    return {"accepted": True}
```

**5. Uvicorn + Gunicorn for production:**
```bash
# Production deployment
gunicorn app:app \
  --workers 4 \              # 4 processes (use 2 × CPU cores)
  --worker-class uvicorn.workers.UvicornWorker \
  --bind 0.0.0.0:8000 \
  --max-requests 10000 \    # Restart workers after N requests (memory leak prevention)
  --max-requests-jitter 1000 \
  --timeout 30 \
  --keep-alive 5
```

**Common bottlenecks:**
1. **Sync code inside async route** — blocks entire event loop. Always use async libraries.
2. **No connection pooling** — new DB connection per request is catastrophic.
3. **Pydantic validation on very large payloads** — use `model_validate_json()` (faster than `dict` conversion).
4. **Logging to stdout** — use async logging or offload to separate thread.
5. **No backpressure** — if Kafka is slow, the API buffers unboundedly → OOM. Implement backpressure via queue depth checks.

---

# PART 11 — SYSTEM DESIGN & ARCHITECTURAL QUESTIONS

---

## Q55. Design a real-time fraud detection pipeline. Walk through the full architecture.

**Answer:**

**Requirements:** 100K transactions/second, < 50ms fraud decision latency, historical pattern analysis, configurable fraud rules, alert generation.

```
Transaction Event (Kafka)
    ↓ (Real-time path — < 50ms)
┌──────────────────────────────────────────┐
│ Flink Stream Processing                  │
│  ├── Enrichment (Redis lookup — 2ms)     │
│  │   └── Customer profile, account age  │
│  ├── Feature computation                 │
│  │   ├── Txn velocity (last 1/5/60 min) │
│  │   ├── Geographic anomaly             │
│  │   └── Merchant category              │
│  ├── Rule engine (CEP — Flink)          │
│  │   ├── > 5 txns in 1 minute           │
│  │   ├── Amount > 3σ of user baseline   │
│  │   └── Cross-country in 30 min        │
│  └── ML Model scoring (TF Serving)      │
│      └── Gradient boosted tree          │
└──────────────────────────────────────────┘
    ├── Fraud score > 0.8 → Block + Alert (Kafka → notification service)
    ├── Fraud score 0.5-0.8 → Flag for review (Kafka → case management)
    └── Fraud score < 0.5 → Approve (write to Kafka cleared-events topic)

    ↓ (Batch path — feature training)
┌──────────────────────────────────────────┐
│ Spark on Kubernetes (every 4 hours)      │
│  ├── Aggregate feature store update     │
│  ├── Model retraining trigger           │
│  └── Rule performance analytics         │
└──────────────────────────────────────────┘
    ↓
BigQuery / Snowflake (analytics + BI)
```

**Key components:**

**Feature Store — Redis for real-time:**
```python
# Pre-compute and cache rolling features
redis.setex(f"user:{user_id}:txn_count_1m", 60, txn_count)
redis.setex(f"user:{user_id}:avg_amount_30d", 86400, avg_amount)
```

**Flink CEP (Complex Event Processing):**
```java
// Detect: 3+ transactions in 1 minute from different countries
Pattern<Transaction, ?> fraudPattern = Pattern
    .<Transaction>begin("first_txn")
    .next("second_txn")
        .where(new SimpleCondition<>() {
            public boolean filter(Transaction t) {
                return !t.country.equals(getPreviousCountry());
            }
        })
    .within(Time.minutes(1));
```

**State management for velocity checks:**
```python
# Flink stateful function — per user_id state
class VelocityChecker(KeyedProcessFunction):
    def open(self, runtime_context):
        self.txn_count = runtime_context.get_state(ValueStateDescriptor("count", Types.INT()))
        self.window_start = runtime_context.get_state(ValueStateDescriptor("window_start", Types.LONG()))
    
    def process_element(self, txn, ctx):
        now = ctx.timestamp()
        if now - self.window_start.value() > 60_000:  # New window
            self.txn_count.update(0)
            self.window_start.update(now)
        
        count = (self.txn_count.value() or 0) + 1
        self.txn_count.update(count)
        
        if count > 5:
            ctx.output(FRAUD_SIDE_OUTPUT, FraudAlert(txn, "velocity_exceeded"))
```

---

## Q56. Design a data lakehouse architecture for a large e-commerce platform.

**Answer:**

**Requirements:** 10M orders/day, 500M events/day, 100 analysts, real-time dashboards, ML feature store, regulatory compliance (7-year retention).

```
┌─────────────────────────────────────────────────────────────────┐
│ SOURCE SYSTEMS                                                  │
│  Orders DB (PostgreSQL) │ Clickstream (Kafka) │ CRM (Salesforce)│
└──────────┬─────────────────────┬───────────────────┬───────────┘
           ↓ CDC (Debezium)     ↓ Producer         ↓ API
┌─────────────────────────────────────────────────────────────────┐
│ INGESTION LAYER                                                 │
│              Apache Kafka (central message bus)                 │
│  events-raw │ orders-cdc │ clickstream-raw │ crm-changes        │
└──────────────────────────────┬──────────────────────────────────┘
                               ↓ Kafka consumers
┌─────────────────────────────────────────────────────────────────┐
│ BRONZE LAYER (Raw Landing) — S3 / ADLS Gen2 / GCS              │
│  Format: Parquet (partitioned by ingestion_date)                │
│  Retention: 7 years (cold storage lifecycle after 90 days)      │
│  Table format: Apache Iceberg (ACID, time travel)               │
└──────────────────────────────┬──────────────────────────────────┘
                               ↓ Spark Streaming / Databricks
┌─────────────────────────────────────────────────────────────────┐
│ SILVER LAYER (Cleaned & Conformed) — Iceberg Tables             │
│  ├── Deduplication (exactly-once via Iceberg MERGE)             │
│  ├── Schema validation (Great Expectations)                     │
│  ├── PII tokenization (Presidio → hashed/encrypted)             │
│  └── Partitioned by event_date, region                          │
└──────────────────────────────┬──────────────────────────────────┘
                               ↓ dbt transformations
┌─────────────────────────────────────────────────────────────────┐
│ GOLD LAYER (Business-Ready) — Snowflake / BigQuery              │
│  ├── fct_orders (incremental, clustered on order_date)          │
│  ├── fct_events (incremental, partitioned by day)               │
│  ├── dim_customers (SCD Type 2 via dbt snapshot)                │
│  └── agg_daily_revenue (materialized view)                      │
└──────────┬──────────────────────────────────────────────────────┘
           ↓                    ↓                    ↓
┌──────────┴──────────┐ ┌──────┴──────┐ ┌──────────┴────────────┐
│ BI / Reporting      │ │ ML Platform │ │ Operational Analytics  │
│ Looker / Metabase   │ │ Feature     │ │ Real-time dashboard    │
│ (Snowflake)         │ │ Store       │ │ (Redpanda/ClickHouse)  │
└─────────────────────┘ └─────────────┘ └────────────────────────┘
```

**Governance Layer (cross-cutting):**
- **Unity Catalog / Apache Atlas** — lineage, access control, PII tagging.
- **Great Expectations** — automated data quality gates between layers.
- **OpenTelemetry** — pipeline observability, SLA tracking.
- **Terraform** — all infrastructure as code.
- **ArgoCD** — GitOps deployment of all pipeline changes.

---

# PART 12 — BEHAVIORAL & SENIOR-LEVEL QUESTIONS

---

## Q57. Describe a production incident you've handled. What was the root cause and what was your systematic approach?

**Framework Answer (STAR format + technical depth):**

Use the **STAR method** with technical specificity:

**Situation:** "We had a Spark job that processed 2TB of daily user events suddenly failing at 3 AM with OOM errors after a seemingly routine update."

**Task:** "As the on-call engineer, I needed to diagnose and resolve it before the morning BI team arrived at 9 AM, as their dashboards depended on this data."

**Action (systematic debugging steps):**
1. Checked Spark UI — found Stage 3 tasks with 12GB heap usage vs expected 2GB.
2. Examined query plan (`df.explain(extended=True)`) — found a new column added in the upstream join that changed cardinality estimation.
3. The Catalyst Optimizer had switched from Broadcast Hash Join to Sort Merge Join due to the updated statistics.
4. The SMJ on a 500M-row dataset was spilling 8TB to remote storage.
5. Immediate fix: Forced BHJ with `broadcast()` hint on the smaller table.
6. Long-term fix: Added `spark.sql.adaptive.enabled=true` (AQE) to automatically handle this.
7. Wrote runbook documenting the symptoms and fix.

**Result:** "Job completed in 45 minutes vs the usual 20 (acceptable). Morning dashboards were ready. I added automated alerts for `bytes_spilled_to_remote_storage > 0` in our Spark metrics dashboard to catch this class of issue proactively."

**What interviewers want to hear:**
- Systematic debugging (not random guessing).
- Root cause analysis (not just symptoms).
- Prevention measures (runbook, monitoring, automated alerts).
- Communication (stakeholder updates during the incident).

---

## Q58. How do you approach schema evolution in a large data platform with many downstream consumers?

**Answer:**

Schema evolution is one of the hardest problems in data engineering because a change can silently break dozens of downstream consumers.

### Schema Evolution Strategy:

**1. Schema Registry as the Contract (Kafka / Confluent):**
```json
// Avro schema with backward-compatible evolution
{
  "type": "record",
  "name": "OrderEvent",
  "namespace": "com.platform.events",
  "fields": [
    {"name": "order_id", "type": "string"},
    {"name": "amount", "type": "double"},
    // New field with default — backward compatible
    {"name": "currency", "type": ["null", "string"], "default": null}
  ]
}
```

**Compatibility modes:**
- **BACKWARD:** New schema can read data written with old schema. Consumers can be updated first.
- **FORWARD:** Old schema can read data written with new schema. Producers can be updated first.
- **FULL:** Both backward and forward compatible.

**2. OpenLineage + Data Contracts:**
```yaml
# data_contracts/orders/v2.yml
schema:
  version: 2.0
  fields:
    - name: order_id
      type: string
      required: true
      description: "UUID v4 format"
    - name: amount
      type: decimal(10,2)
      required: true
breaking_changes:
  - version: 2.0
    changes: ["amount precision changed from DOUBLE to DECIMAL(10,2)"]
    migration_notes: "Downstream consumers must handle precision change"
consumers:
  - team: analytics
    contact: analytics@company.com
  - team: fraud-detection
```

**3. Versioned API endpoints + gradual deprecation:**
```python
@app.post("/v1/events")  # Keep old endpoint alive
@app.post("/v2/events")  # New schema
async def ingest_event_v2(event: EventV2Request):
    ...
```

**4. dbt `on_schema_change` for incremental models:**
```sql
{{ config(
    materialized='incremental',
    on_schema_change='append_new_columns'  -- Don't fail, add new columns
    -- Options: 'fail', 'ignore', 'append_new_columns', 'sync_all_columns'
) }}
```

**5. Communication process:**
- Breaking changes require **30-day deprecation notice** to all downstream team leads.
- Schema registry enforces compatibility mode — FULL or BACKWARD in production.
- PR review requires sign-off from affected consumer teams.

---

## Q59. How do you handle PII (Personally Identifiable Information) in a data platform?

**Answer:**

PII handling requires a **defense-in-depth** approach: tokenization at ingestion, access controls at every layer, and audit trails.

### Strategy:

**1. Identify and Classify at Source:**
```python
from presidio_analyzer import AnalyzerEngine
from presidio_anonymizer import AnonymizerEngine

analyzer = AnalyzerEngine()
anonymizer = AnonymizerEngine()

def classify_and_mask_pii(text: str) -> tuple[str, list]:
    results = analyzer.analyze(text, entities=["PERSON", "EMAIL", "PHONE", "CREDIT_CARD"], language='en')
    anonymized = anonymizer.anonymize(text=text, analyzer_results=results)
    return anonymized.text, results  # Return masked text + PII metadata
```

**2. Tokenization at the Bronze Layer:**
```python
import hashlib
import hmac

HASH_KEY = os.environ['PII_HASH_KEY']  # Rotatable secret

def tokenize_email(email: str) -> str:
    """One-way deterministic token — linkable but not reversible without the key"""
    return hmac.new(
        HASH_KEY.encode(), 
        email.lower().encode(), 
        hashlib.sha256
    ).hexdigest()

def tokenize_pii_columns(df: DataFrame) -> DataFrame:
    return df \
        .withColumn("email_token", udf(tokenize_email)(col("email"))) \
        .drop("email") \
        .withColumn("phone_token", udf(tokenize_phone)(col("phone_number"))) \
        .drop("phone_number")
```

**3. Column-Level Encryption for sensitive fields that need to be readable:**
```sql
-- Snowflake column-level security
CREATE MASKING POLICY email_mask AS (val STRING) 
RETURNS STRING ->
  CASE
    WHEN CURRENT_ROLE() IN ('PII_ADMIN', 'LEGAL_TEAM') THEN val
    WHEN CURRENT_ROLE() IN ('ANALYSTS') THEN SHA2(val)  -- Tokenized
    ELSE '***MASKED***'
  END;

ALTER TABLE customers MODIFY COLUMN email 
    SET MASKING POLICY email_mask;
```

**4. Row-Level Security (for multi-tenant data):**
```sql
-- Analysts only see data from their assigned regions
CREATE ROW ACCESS POLICY region_access AS (region STRING) 
RETURNS BOOLEAN ->
  EXISTS (
    SELECT 1 FROM analyst_permissions 
    WHERE analyst_id = CURRENT_USER() AND permitted_region = region
  );
```

**5. Audit trail:**
- All queries on PII tables logged to `QUERY_HISTORY`.
- Alert on bulk `SELECT *` on PII tables (potential data exfiltration).
- Regular access reviews — remove stale permissions.

---

## Q60. What is your approach to monitoring and observability for data pipelines?

**Answer:**

Observability for data pipelines goes beyond infrastructure monitoring — it requires **data quality** and **business KPI** monitoring in addition to technical metrics.

### Three Pillars of Data Platform Observability:

**1. Technical Metrics (infrastructure health):**
```python
# Prometheus metrics in PySpark jobs
from prometheus_client import Counter, Histogram, push_to_gateway

records_processed = Counter('etl_records_total', 
                            'Total records processed', ['pipeline', 'status'])
processing_time = Histogram('etl_processing_seconds', 
                            'Time for ETL pipeline', ['pipeline'])

@processing_time.labels(pipeline='orders_etl').time()
def run_orders_etl():
    result = spark.sql("...")
    count = result.count()
    records_processed.labels(pipeline='orders_etl', status='success').inc(count)
    push_to_gateway('pushgateway:9091', job='spark_etl')
```

**Key technical metrics:**
- Pipeline duration vs SLA threshold.
- Records processed (and rate).
- Error rate per pipeline.
- Spark: shuffle bytes, spill bytes, task duration variance.
- Kafka: consumer lag per topic-partition.

**2. Data Quality Metrics:**
```python
# Great Expectations checkpoint
great_expectations.run_checkpoint(
    checkpoint_name="orders_quality_check",
    validations=[{
        "batch_request": {"datasource_name": "snowflake", "data_asset_name": "fct_orders"},
        "expectation_suite_name": "orders_suite"
    }]
)
# Expectations: not_null on order_id, amount > 0, status in allowed_values, 
# row count within 20% of yesterday's count
```

**3. Business KPI Monitoring:**
```python
# Anomaly detection on business metrics
def check_revenue_anomaly(today_revenue, historical_avg, std_dev):
    z_score = (today_revenue - historical_avg) / std_dev
    if abs(z_score) > 3:
        send_alert(f"Revenue anomaly detected: {today_revenue} vs expected {historical_avg}")
```

**Alerting hierarchy:**
- **P0 (PagerDuty):** Pipeline SLA breach, data quality failure on critical tables.
- **P1 (Slack #data-oncall):** Job failure after 2 retries, consumer lag > 30 minutes.
- **P2 (Slack #data-alerts):** Quality warnings, performance degradation.

**Dashboards (Grafana):**
- Pipeline health (success rate, duration trend per pipeline).
- Data freshness (when was each table last updated).
- Kafka lag per consumer group.
- dbt test results over time.

---

# QUICK REFERENCE — COMMON INTERVIEW SCENARIOS

---

## Scenario-Based Quick Answers

### "Your Spark job is stuck at 99%, what do you do?"
1. Check Spark UI → Active Stage → find the straggler task.
2. Check task locality, data size — likely **data skew** on one partition.
3. Check `bytes_spilled_to_disk` — memory pressure on that executor.
4. Identify the skewed key: `df.groupBy("join_key").count().orderBy(desc("count")).show(10)`.
5. Apply salting, AQE skew join, or broadcast if possible.

### "Your dbt run failed in production at 2 AM, what do you do?"
1. Check `dbt run` exit code and error message from logs.
2. Run `dbt test --select <failed_model>` to identify which test failed.
3. Check if it's a data quality issue (bad source data) or code issue.
4. If data quality: quarantine bad data, trigger downstream with last good run.
5. If code: revert the PR that deployed last, fix in a new PR.
6. Write a post-mortem and add test coverage for the failure case.

### "Airflow DAG is showing "zombied" tasks, what's wrong?"
- Zombie tasks = task was marked running but the process died.
- **Causes:** Worker crash, OOM, network partition from worker to metadata DB.
- **Fix:** Airflow Scheduler automatically cleans zombies (after `zombie_detection_interval`).
- Check worker logs for OOM or segfault.
- Check metadata DB connectivity from workers.
- Increase `scheduler_zombie_task_threshold` if workers are temporarily unreachable.

### "Snowflake query is scanning too many partitions, how do you fix it?"
1. Run `SYSTEM$CLUSTERING_INFORMATION('table_name', '(column1, column2)')` — check clustering depth.
2. Check if query is filtering on the clustering/partition key.
3. If column has a function applied (`TO_DATE(col)` instead of `col::DATE`) — rewrite to be prunable.
4. If natural data order doesn't match query pattern — add Automatic Clustering.
5. For highly selective point lookups — use Search Optimization Service.

---

## KEY NUMBERS TO KNOW

| Metric | Typical Value |
|--------|--------------|
| Kafka max throughput per partition | ~10 MB/s |
| Spark partition target size | 128-256 MB |
| Spark default shuffle partitions | 200 |
| BigQuery auto-broadcast threshold | Automatic |
| Snowflake micro-partition size | 50-500 MB |
| Cassandra max partition size (rule of thumb) | 100 MB |
| Airflow zombie task detection | 5 minutes |
| PostgreSQL autovacuum trigger | 20% dead tuples |
| Redis max memory (single instance) | 64 GB practical |
| HDFS default block size | 128 MB |
| Spark executor memory overhead default | 10% (min 384 MB) |
| Snowflake result cache TTL | 24 hours |
| dbt default thread count | 4 |
| Flink checkpointing interval (production) | 30-60 seconds |

---

*End of Interview Preparation Guide — Version 2026.1*
*Topics: SQL · NoSQL · Snowflake · Python · PySpark · Airflow · dbt · Azure · GCP · CI/CD · FastAPI · System Design*
# EXTENDED INTERVIEW GUIDE — PART 4
# Kafka Internals · Apache Iceberg · Delta Lake · Advanced SQL

---

# PART 13 — APACHE KAFKA DEEP DIVE

---

## Q61. Explain Kafka's internal log structure. How does partitioning affect throughput and ordering?

**Answer:**

A Kafka **topic** is divided into **partitions**. Each partition is an **append-only, immutable, ordered log** on disk:

```
Topic: orders (4 partitions)

Partition 0: [msg0] [msg1] [msg5] [msg9] ...  ← Ordered within partition
Partition 1: [msg2] [msg6] [msg10] ...
Partition 2: [msg3] [msg7] [msg11] ...
Partition 3: [msg4] [msg8] [msg12] ...
             ↑offset 0         ↑ Each message has a monotonically increasing offset
```

**Segment files on disk:**
```
/kafka/data/orders-0/
├── 00000000000000000000.log      ← Active segment (appended to)
├── 00000000000000000000.index    ← Sparse offset → file position index
├── 00000000000000000000.timeindex ← Timestamp → offset index
├── 00000000001073741824.log      ← Older closed segment
└── 00000000001073741824.index
```

Each segment is a contiguous log file (~1GB by default). When a segment rolls, it becomes immutable and eligible for compaction/deletion.

**Throughput implications:**
- **More partitions = more parallelism** (more consumers can read simultaneously).
- Writes are sequential I/O per segment → very fast (Kafka achieves high throughput via sequential writes + OS page cache).
- **Replication:** Each partition has a leader + N replicas. Writes go to leader, replicated to followers.

**Ordering guarantees:**
- **Strict ordering:** Only within a partition. If you need all orders for `customer_id=X` in order → use `customer_id` as the partition key.
- **No global ordering** across partitions.

```python
# Ensure related messages go to the same partition (ordering)
producer.send(
    topic='orders',
    key=customer_id.encode(),  # Same key → same partition (hash-based)
    value=order_json.encode()
)
```

**Partition count trade-offs:**
- More partitions → more parallelism, but more file handles, more memory for replication, longer leader election.
- Rule of thumb: Partitions = `max(target_throughput / per_partition_throughput, consumer_count)`.
- Per-partition throughput limit: ~10-100 MB/s depending on broker hardware.

---

## Q62. Explain Kafka's consumer group mechanics. How are offsets managed?

**Answer:**

A **consumer group** allows multiple consumers to read a topic in parallel, where each partition is assigned to exactly one consumer in the group.

```
Topic: events (6 partitions)
Consumer Group: analytics-consumers (3 consumers)

Consumer 1 → Partition 0, 1
Consumer 2 → Partition 2, 3
Consumer 3 → Partition 4, 5
```

**Key properties:**
- A partition is read by **exactly one consumer** per group at any time.
- Multiple consumer groups can read the same topic independently (each group maintains its own offset).
- If consumers < partitions → some consumers handle multiple partitions.
- If consumers > partitions → some consumers are idle.

**Offset management:**
Offsets are stored in the `__consumer_offsets` internal Kafka topic (not ZooKeeper).

```python
from confluent_kafka import Consumer

consumer = Consumer({
    'bootstrap.servers': 'broker:9092',
    'group.id': 'analytics-group',
    'auto.offset.reset': 'earliest',     # Start from beginning if no offset stored
    'enable.auto.commit': False           # Manual commit for exactly-once processing
})

consumer.subscribe(['events'])

while True:
    msg = consumer.poll(timeout=1.0)
    if msg is None:
        continue
    
    # Process message
    process_event(msg.value())
    
    # Commit AFTER processing (at-least-once)
    consumer.commit(message=msg)
```

**Auto-commit vs manual commit:**
- `enable.auto.commit=True` → Kafka commits offsets every 5s. Risk: message consumed but not processed if crash between auto-commit and processing.
- `enable.auto.commit=False` → Commit only after successful processing. Guarantees at-least-once.

**Consumer rebalancing:**
When a consumer joins or leaves the group, Kafka triggers a **rebalance** — partitions are reassigned. During rebalance, all consumers in the group stop consuming (stop-the-world).

Minimize rebalance impact:
```python
consumer = Consumer({
    'session.timeout.ms': 30000,         # Consumer marked dead after 30s
    'heartbeat.interval.ms': 10000,      # Heartbeat every 10s
    'max.poll.interval.ms': 300000,      # Max 5 min between polls before rebalance
    'partition.assignment.strategy': 'cooperative-sticky'  # Kafka 2.4+ — minimal reassignment
})
```

---

## Q63. Explain Kafka's delivery guarantees: at-most-once, at-least-once, exactly-once.

**Answer:**

### At-Most-Once
Producer sends, doesn't wait for acknowledgment. Consumer auto-commits before processing.
```python
producer = Producer({'acks': '0'})  # Fire and forget
consumer = Consumer({'enable.auto.commit': True, 'auto.commit.interval.ms': 100})
```
- **Risk:** Message lost on broker failure (producer) or crash before processing (consumer).
- **Use when:** Loss is acceptable — metrics, logging, low-value events.

### At-Least-Once
Producer waits for ack. Consumer commits after processing.
```python
producer = Producer({'acks': 'all', 'retries': 5, 'enable.idempotence': True})
consumer = Consumer({'enable.auto.commit': False})
# Commit after processing
```
- **Risk:** Duplicates on producer retry (producer sends twice due to network timeout, broker receives both).
- **Use when:** Processing is idempotent (upserts, deduplication downstream).

### Exactly-Once (EOS)
Eliminates duplicates on both producer and consumer sides.

**Producer side — Idempotent producer:**
```python
producer = Producer({
    'enable.idempotence': True,  # Each message gets a sequence number
    'acks': 'all',
    'max.in.flight.requests.per.connection': 5
})
# Broker deduplicates retried messages using producer_id + sequence_number
```

**Transactional producer (read-process-write in one atomic transaction):**
```python
producer = Producer({
    'transactional.id': 'etl-producer-1',  # Unique per producer instance
    'enable.idempotence': True
})
producer.init_transactions()

try:
    producer.begin_transaction()
    
    for msg in consumer_batch:
        processed = transform(msg.value())
        producer.produce('output-topic', value=processed)
    
    # Commit consumer offsets AND producer messages atomically
    producer.send_offsets_to_transaction(
        {TopicPartition('input-topic', 0): OffsetAndMetadata(offset + 1, '')},
        consumer_group_metadata
    )
    producer.commit_transaction()

except Exception:
    producer.abort_transaction()
```

**Consumer isolation:**
```python
consumer = Consumer({
    'isolation.level': 'read_committed'  # Only reads committed transactional messages
})
```

**Production guidance:**
- Truly exactly-once in Kafka is only guaranteed for **Kafka-to-Kafka** operations.
- For Kafka-to-database, achieve EOS via **idempotent writes** (upsert with natural key) or **conditional writes** (check-and-set).

---

## Q64. Explain Kafka's ISR (In-Sync Replicas) and how it relates to durability guarantees.

**Answer:**

**ISR** is the set of replicas that are "caught up" to the leader — their lag is within `replica.lag.time.max.ms` (default 30 seconds).

```
Partition 0:
  Leader (Broker 1): offset 100
  Replica (Broker 2): offset 100  ← In ISR
  Replica (Broker 3): offset 98   ← In ISR (within lag window)
  Replica (Broker 4): offset 50   ← NOT in ISR (too far behind)

ISR = {Broker1, Broker2, Broker3}
```

**Producer `acks` setting and ISR:**

| `acks` | Behavior | Durability | Throughput |
|--------|----------|-----------|-----------|
| `0` | No acknowledgment waited | None | Highest |
| `1` | Leader acknowledges | Leader only | High |
| `all` or `-1` | ALL ISR replicas acknowledge | Strongest | Lower latency |

**`min.insync.replicas` (crucial):**
```
min.insync.replicas = 2  # At least 2 ISR replicas must confirm write
```

With `acks=all` + `min.insync.replicas=2` + 3 replicas:
- If ISR = {leader, 2 followers} → writes succeed.
- If ISR = {leader only} (2 followers fell behind) → writes **fail** with `NotEnoughReplicasException`.
- This prevents data loss at the cost of availability.

**Unclean leader election:**
```
unclean.leader.election.enable = false  # Production default
```
- `false`: If all ISR replicas fail, partition is unavailable until an ISR replica recovers. **No data loss**.
- `true`: If all ISR replicas fail, a non-ISR replica becomes leader. **Potential data loss** — missing committed messages.

**Production configuration for financial data:**
```properties
acks=all
min.insync.replicas=2
replication.factor=3
unclean.leader.election.enable=false
enable.idempotence=true
```

---

## Q65. How does Kafka log compaction work? When do you use it over retention-based deletion?

**Answer:**

**Time/size-based retention** (default): Messages are deleted after `log.retention.hours` or `log.retention.bytes`. Used for event streams where you care about recent history.

**Log compaction**: Retains only the **latest message per key**, forever. Old values with the same key are removed during compaction.

```
Before compaction:
offset 0: key=user_1, value={"name":"Priya", "tier":"basic"}
offset 1: key=user_2, value={"name":"Raj", "tier":"basic"}
offset 2: key=user_1, value={"name":"Priya", "tier":"premium"}  ← Latest for user_1
offset 3: key=user_2, value={"name":"Raj", "tier":"gold"}       ← Latest for user_2
offset 4: key=user_1, value=null  ← Tombstone (DELETE)

After compaction:
offset 4: key=user_1, value=null  ← Tombstone kept briefly, then removed
offset 3: key=user_2, value={"name":"Raj", "tier":"gold"}
```

**Tombstone messages** (null value) signal deletion — compactor will remove them after `delete.retention.ms`.

**Use cases for log compaction:**
- **Change Data Capture (CDC)** — latest state of each database row.
- **Event sourcing** — current state of an entity.
- **Kafka as a source of truth** — a new consumer can replay from offset 0 and get the full current state.
- **Schema Registry** — compacted topic ensures schema for each subject ID is always available.

**Configuration:**
```properties
# Per-topic
cleanup.policy=compact          # Or compact,delete for both
min.cleanable.dirty.ratio=0.5  # Compact when 50% of log is "dirty" (has duplicates)
segment.ms=86400000             # Roll segments daily
delete.retention.ms=86400000    # Keep tombstones for 1 day
```

**Combined `compact,delete`**: Compaction preserves latest-per-key AND also expires messages older than retention period — best of both worlds for mutable entities with finite history.

---

## Q66. Explain Kafka Connect. How do you build a reliable source and sink connector pipeline?

**Answer:**

**Kafka Connect** is a framework for streaming data between Kafka and external systems (databases, S3, Elasticsearch, etc.) without writing producer/consumer code.

```
Source System (PostgreSQL)
    ↓ Source Connector (Debezium)
Kafka Topics
    ↓ Sink Connector (S3 SinkConnector)
Destination (S3 / Iceberg / Snowflake)
```

**Kafka Connect architecture:**
- **Workers:** Distributed or standalone JVM processes that host connectors.
- **Connector:** Configuration that defines what to connect and how.
- **Tasks:** Parallelizable units of work within a connector.
- **Converters:** Serialize/deserialize data (JSON, Avro, Protobuf).

**Source connector example — Debezium PostgreSQL CDC:**
```json
{
  "name": "postgres-orders-source",
  "config": {
    "connector.class": "io.debezium.connector.postgresql.PostgresConnector",
    "database.hostname": "postgres",
    "database.port": "5432",
    "database.user": "debezium",
    "database.password": "${file:/opt/kafka/secrets/creds.properties:db.password}",
    "database.dbname": "orders_db",
    "table.include.list": "public.orders,public.customers",
    "plugin.name": "pgoutput",
    "slot.name": "debezium_slot",
    "publication.name": "debezium_pub",
    "topic.prefix": "cdc",
    "key.converter": "io.confluent.kafka.serializers.KafkaAvroSerializer",
    "value.converter": "io.confluent.kafka.serializers.KafkaAvroSerializer",
    "key.converter.schema.registry.url": "http://schema-registry:8081",
    "value.converter.schema.registry.url": "http://schema-registry:8081",
    "transforms": "route,unwrap",
    "transforms.route.type": "org.apache.kafka.connect.transforms.ReplaceField$Value",
    "transforms.unwrap.type": "io.debezium.transforms.ExtractNewRecordState",
    "transforms.unwrap.drop.tombstones": "false"
  }
}
```

**Sink connector example — S3 Iceberg sink:**
```json
{
  "name": "iceberg-s3-sink",
  "config": {
    "connector.class": "org.apache.iceberg.connect.IcebergSinkConnector",
    "topics": "cdc.public.orders",
    "iceberg.catalog.type": "rest",
    "iceberg.catalog.uri": "http://catalog:8181",
    "iceberg.tables": "orders_db.orders",
    "iceberg.tables.upsert-mode-enabled": "true",
    "iceberg.tables.upsert-mode.identifier-fields": "id",
    "tasks.max": "4"
  }
}
```

**Reliability considerations:**
1. **Exactly-once for sources:** Debezium uses PostgreSQL replication slots — guaranteed ordered delivery.
2. **Connector failures:** Connect restarts failed tasks automatically. Monitor via REST API `/connectors/{name}/status`.
3. **Dead Letter Queue (DLQ):** Route failed sink records to a DLQ topic for inspection.
4. **Schema evolution:** Use Schema Registry with FULL compatibility — both source and sink handle evolution.
5. **Backpressure:** If sink is slow, Connect will slow down consuming — monitor `consumer_lag` on the connector's consumer group.

---

## Q67. Explain Kafka Streams vs Flink vs Spark Structured Streaming. When do you pick each?

**Answer:**

| Dimension | Kafka Streams | Apache Flink | Spark Structured Streaming |
|-----------|--------------|--------------|--------------------------|
| **Deployment** | Library (runs in your JVM app) | Standalone cluster | Spark cluster |
| **Latency** | Milliseconds | Sub-millisecond | Seconds (micro-batch) |
| **State management** | RocksDB (embedded) | RocksDB / heap | RocksDB (Spark 3.x) |
| **Exactly-once** | Yes (Kafka native) | Yes (Chandy-Lamport) | Yes (WAL + idempotent sinks) |
| **Source/Sink** | Kafka only | Any (Kafka, JDBC, S3, etc.) | Any (Kafka, files, JDBC) |
| **Language** | Java/Scala | Java/Scala/Python/SQL | Python/Scala/SQL |
| **Operational complexity** | Low (no cluster) | Medium (JobManager/TaskManager) | High (Spark cluster) |
| **Windowing** | Good | Excellent (event-time, session) | Good |
| **SQL support** | KSQL (external) | FlinkSQL (built-in) | Spark SQL |
| **Machine learning** | No | Limited | MLlib integration |

**Choose Kafka Streams when:**
- Pure Kafka ecosystem (input and output are Kafka).
- Team wants to embed stream processing in an existing JVM microservice.
- Low operational overhead is paramount.
- Simple stateful operations (join two Kafka topics, windowed counts).

**Choose Flink when:**
- Sub-second latency requirements (fraud, alerting, real-time scoring).
- Complex event time processing with out-of-order data.
- Large stateful operations requiring RocksDB incremental checkpointing.
- Multi-source inputs (Kafka + JDBC + files).
- Complex stateful joins (stream-to-stream temporal joins).

**Choose Spark Structured Streaming when:**
- Team already runs Spark for batch; unified platform preferred.
- Micro-batch latency (seconds) is acceptable.
- Need tight integration with Spark ML for feature computation.
- Delta Lake / Iceberg as the sink (native integration).
- Large analytical windows (hourly, daily rollups from a stream).

---

# PART 14 — APACHE ICEBERG & DELTA LAKE

---

## Q68. Explain Apache Iceberg's architecture. What problems does it solve that Hive-style partitioning doesn't?

**Answer:**

**Hive-style partitioning problems:**
1. **Partition discovery is slow:** Listing `s3://bucket/date=2024-06-15/hour=10/` requires multiple LIST API calls — O(partition count). On S3, LIST is expensive and slow.
2. **No ACID guarantees:** Two concurrent writers can overwrite each other's files.
3. **Schema evolution is unsafe:** Changing a column type can silently corrupt older data.
4. **No hidden partitioning:** Partition columns must be in the data and exposed to users (`WHERE date = '2024-06-15'` fails if column is `event_date`).
5. **No time travel:** Can't query "what did the table look like yesterday?"

### Iceberg Architecture:

```
Table metadata (JSON file — "current metadata pointer")
    ↓
Metadata file (snapshot list, schema history, partition specs)
    ↓
Snapshot (one per commit — the "table at a point in time")
    ↓
Manifest list (list of all manifest files for this snapshot)
    ↓
Manifest file(s) (list of data files + statistics per file)
    ├── data file 1: min/max per column, null counts, record count
    ├── data file 2: min/max per column, null counts
    └── ...
    ↓
Data files (Parquet/ORC/Avro)
```

**How Iceberg solves the problems:**

**1. Fast partition pruning via metadata, not directory listing:**
```python
# Iceberg reads manifest metadata to find relevant files WITHOUT listing S3
spark.sql("""
    SELECT * FROM orders
    WHERE order_date BETWEEN '2024-06-01' AND '2024-06-30'
""")
# → Reads manifest files → finds data files with min(order_date) ≤ date ≤ max(order_date)
# → Zero S3 LIST calls for data files
```

**2. Hidden partitioning:**
```python
# Users never see partition columns — Iceberg handles routing transparently
spark.sql("""
    CREATE TABLE orders (
        order_id BIGINT,
        order_date TIMESTAMP,
        amount DOUBLE
    ) USING ICEBERG
    PARTITIONED BY (months(order_date))  -- Hidden partition transform
""")

# Query uses order_date directly — no partition awareness needed
spark.sql("SELECT * FROM orders WHERE order_date > '2024-06-01'")
```

**3. ACID via optimistic concurrency control:**
Each writer creates a new snapshot atomically — the table's "current snapshot" pointer is updated atomically (via object store's conditional PUT). Concurrent writers don't block each other; conflicts are detected and retried.

**4. Time travel:**
```python
# Query as of a specific snapshot
spark.read.option("snapshot-id", 12345678).table("orders")

# Query as of a timestamp
spark.read.option("as-of-timestamp", "2024-06-15 00:00:00").table("orders")
```

**5. Schema evolution without data rewrite:**
```python
spark.sql("ALTER TABLE orders ADD COLUMN discount DOUBLE")
spark.sql("ALTER TABLE orders RENAME COLUMN old_name TO new_name")
# Old Parquet files read fine — Iceberg maps column IDs, not names
```

---

## Q69. Explain Iceberg table maintenance operations: compaction, expiring snapshots, and orphan file cleanup.

**Answer:**

Iceberg tables accumulate small files and old snapshots over time. Three maintenance operations keep tables healthy:

### 1. Compaction (Rewrite Data Files)
Streaming ingestion creates many small files → degrades read performance.

```python
from pyiceberg.catalog import load_catalog

# Using Spark with Iceberg
spark.sql("""
    CALL catalog.system.rewrite_data_files(
        table => 'database.orders',
        strategy => 'binpack',              -- Pack files to target size
        options => map(
            'target-file-size-bytes', '134217728',  -- 128MB target
            'min-file-size-bytes', '67108864',       -- Rewrite files < 64MB
            'max-file-size-bytes', '268435456'       -- Don't rewrite files > 256MB
        ),
        where => 'order_date >= current_date() - INTERVAL 7 DAYS'  -- Recent data only
    )
""")

# Sort-based compaction for better pruning:
spark.sql("""
    CALL catalog.system.rewrite_data_files(
        table => 'database.orders',
        strategy => 'sort',
        sort_order => 'zorder(customer_id, order_date)'  -- Z-ordering for 2D queries
    )
""")
```

### 2. Expiring Old Snapshots
Every commit creates a snapshot. Old snapshots accumulate indefinitely without cleanup.

```python
spark.sql("""
    CALL catalog.system.expire_snapshots(
        table => 'database.orders',
        older_than => TIMESTAMP '2024-01-01 00:00:00',  -- Expire before this date
        retain_last => 10                                -- Keep last 10 snapshots minimum
    )
""")
```

**Important:** Expiring snapshots doesn't delete data files — only the metadata pointers. Orphan cleanup handles data file deletion.

### 3. Orphan File Cleanup
Files on disk that aren't referenced by any active snapshot (leftover from failed writes, aborted transactions):

```python
spark.sql("""
    CALL catalog.system.remove_orphan_files(
        table => 'database.orders',
        older_than => TIMESTAMP '2024-06-01 00:00:00',  -- Only remove files older than this
        dry_run => true   -- Inspect before deleting
    )
""")
```

### 4. Rewrite Manifests (Optimize Metadata)
After many compactions, manifests become unbalanced:

```python
spark.sql("""
    CALL catalog.system.rewrite_manifests('database.orders')
""")
```

**Production maintenance schedule:**
```python
# Airflow DAG — run nightly after ingestion window closes
@task()
def run_iceberg_maintenance(table_name: str):
    spark.sql(f"CALL catalog.system.rewrite_data_files(table => '{table_name}', strategy => 'binpack')")
    spark.sql(f"CALL catalog.system.expire_snapshots(table => '{table_name}', older_than => TIMESTAMP '{(datetime.now() - timedelta(days=7)).isoformat()}')")
    spark.sql(f"CALL catalog.system.remove_orphan_files(table => '{table_name}', older_than => TIMESTAMP '{(datetime.now() - timedelta(days=3)).isoformat()}')")
```

---

## Q70. How does Delta Lake differ from Apache Iceberg? When would you choose each?

**Answer:**

Both Delta Lake and Iceberg are open table formats bringing ACID to data lakes. Their differences are mainly in ecosystem integration, governance, and design philosophy:

| Feature | Delta Lake | Apache Iceberg |
|---------|-----------|---------------|
| **Creator** | Databricks (open-sourced) | Netflix (open-sourced) |
| **Transaction log** | `_delta_log/` JSON files | Metadata JSON + manifest files |
| **Native platform** | Databricks (best experience) | Multi-engine (Spark, Flink, Trino, Dremio) |
| **Flink support** | Via Delta connector (limited) | Native first-class support |
| **Python API** | `delta-rs` (Rust, excellent) | `pyiceberg` (pure Python) |
| **Z-ordering** | Built-in `OPTIMIZE ZORDER BY` | Via `rewrite_data_files` sort |
| **Liquid clustering** | Yes (Databricks 3.x) | Partition evolution approach |
| **Change data feed** | Built-in (CDF) | Via Flink CDC |
| **Catalog** | Requires Unity Catalog or HMS | REST catalog, Nessie, AWS Glue, Hive |
| **Cloud-agnostic** | Less so (Databricks-centric) | Truly engine-agnostic |

**Delta Lake — practical operations:**
```python
from delta.tables import DeltaTable

# MERGE (upsert)
delta_table = DeltaTable.forPath(spark, "s3://bucket/orders/")
delta_table.alias("target").merge(
    updates.alias("source"),
    "target.order_id = source.order_id"
).whenMatchedUpdateAll() \
 .whenNotMatchedInsertAll() \
 .execute()

# Time travel
spark.read.format("delta").option("versionAsOf", 10).load("s3://bucket/orders/")
spark.read.format("delta").option("timestampAsOf", "2024-06-01").load("s3://bucket/orders/")

# Optimize + Z-order
spark.sql("""
    OPTIMIZE orders ZORDER BY (customer_id, order_date)
""")

# Vacuum old files
spark.sql("VACUUM orders RETAIN 168 HOURS")
```

**Change Data Feed (Delta-specific):**
```python
# Enable CDF on table
spark.sql("ALTER TABLE orders SET TBLPROPERTIES (delta.enableChangeDataFeed = true)")

# Read only changes since version X
changes = spark.read.format("delta") \
    .option("readChangeFeed", "true") \
    .option("startingVersion", 5) \
    .table("orders")
# Includes _change_type: insert, update_preimage, update_postimage, delete
```

**When to choose:**
- **Delta Lake:** Databricks shop, need Liquid Clustering / CDF, strong Python ecosystem via `delta-rs`.
- **Iceberg:** Multi-engine (Flink + Trino + Spark), cloud-agnostic catalog (Nessie/REST), avoiding Databricks lock-in.
- **Both exist in your stack:** Use Iceberg for the lakehouse layer (accessed by Flink/Trino/Spark), Delta for Databricks-specific ML feature store / gold layer.

---

# PART 15 — ADVANCED SQL DEEP DIVE

---

## Q71. Explain Materialized Views. How do they differ in PostgreSQL vs Snowflake vs BigQuery?

**Answer:**

A **materialized view** is a precomputed result set stored physically, unlike a regular view which re-executes on every query.

### PostgreSQL Materialized Views
```sql
CREATE MATERIALIZED VIEW mv_daily_sales AS
SELECT 
    DATE(created_at) AS sale_date,
    region,
    SUM(amount) AS total_revenue,
    COUNT(*) AS order_count
FROM orders
WHERE status = 'completed'
GROUP BY 1, 2;

-- Must REFRESH manually (no auto-refresh)
REFRESH MATERIALIZED VIEW CONCURRENTLY mv_daily_sales;
-- CONCURRENTLY allows reads during refresh (requires unique index)

CREATE UNIQUE INDEX ON mv_daily_sales(sale_date, region);
```

**PostgreSQL limitation:** No automatic refresh. Requires `pg_cron` or Airflow to schedule refreshes.

### Snowflake Dynamic Tables (successor to MVs)
```sql
CREATE DYNAMIC TABLE dt_daily_sales
    TARGET_LAG = '15 minutes'  -- Auto-refresh when base table data is 15 min old
    WAREHOUSE = 'TRANSFORM_WH'
AS
SELECT 
    DATE(created_at) AS sale_date,
    region,
    SUM(amount) AS total_revenue
FROM raw_orders
WHERE status = 'completed'
GROUP BY 1, 2;
```

Snowflake's Dynamic Tables automatically compute the **minimal incremental update** — much more efficient than full refresh for append-only sources.

### BigQuery Materialized Views
```sql
CREATE MATERIALIZED VIEW analytics.mv_daily_sales
OPTIONS (enable_refresh = true, refresh_interval_minutes = 60)
AS
SELECT 
    DATE(created_at) AS sale_date,
    region,
    SUM(amount) AS total_revenue
FROM analytics.orders
WHERE status = 'completed'
GROUP BY 1, 2;
```

BigQuery MVs are **automatically used by the optimizer** for matching queries — even if you query the base table, BigQuery may rewrite to use the MV (Smart Tuning). Also supports **incremental refresh** for aggregate MVs on partitioned base tables.

**When to use materialized views:**
- Dashboards / BI tools querying the same aggregate repeatedly.
- Complex aggregations that take seconds to compute.
- When latency tolerance allows for refresh lag (not real-time).
- As a substitute for pre-aggregation pipelines.

---

## Q72. Explain database sharding. What are the main sharding strategies and their trade-offs?

**Answer:**

**Sharding** is horizontal partitioning of data across multiple database instances (shards). Unlike partitioning (within one database), sharding distributes across separate servers.

### Sharding Strategies:

**1. Range Sharding**
```
Shard 1: user_id 1 - 1,000,000
Shard 2: user_id 1,000,001 - 2,000,000
Shard 3: user_id 2,000,001 - 3,000,000
```
- ✅ Range queries efficient (all users in a range on one shard).
- ❌ **Hotspot risk:** New users always go to the last shard (uneven write load).

**2. Hash Sharding**
```
shard_id = hash(user_id) % num_shards
```
- ✅ Even distribution.
- ❌ Range queries require scatter-gather (hit all shards).
- ❌ **Resharding pain:** Adding a shard requires remapping ~50% of data.

**3. Consistent Hashing (Cassandra, DynamoDB)**
```
Nodes arranged on a hash ring. Each node owns a hash range.
user_id hash → maps to closest node clockwise on ring.
Adding a node: Only neighboring ranges need data movement.
```
- ✅ Minimal data movement when adding/removing shards.
- ✅ Used by Cassandra, Amazon DynamoDB, Redis Cluster.

**4. Directory-Based Sharding**
```
Lookup table: user_id → shard_id
```
- ✅ Flexible — can assign any user to any shard.
- ❌ Lookup table becomes a bottleneck and single point of failure.

**Cross-shard query problem:**
```sql
-- Single shard (efficient)
SELECT * FROM orders WHERE user_id = 12345;  -- Hash → Shard 2

-- Cross-shard (requires scatter-gather — expensive)
SELECT COUNT(*) FROM orders WHERE created_at > '2024-06-01';
-- Must query ALL shards and aggregate results
```

**Production considerations:**
1. **Hot keys:** A celebrity user (10M followers) causes one shard to receive 10x traffic — use sub-sharding or celebrity exception handling.
2. **Cross-shard transactions:** Require distributed transactions (2PC) — extremely complex. Design schemas to avoid them.
3. **Global secondary indexes:** Require scatter-gather or a separate index shard.
4. **Schema changes:** Must be applied to all shards consistently (use online schema change tools like `gh-ost`).

---

## Q73. Explain database connection pooling. What are PgBouncer modes and when does each cause issues?

**Answer:**

Every database connection consumes server-side resources (memory, CPU for SSL, background processes). PostgreSQL supports ~100-500 connections before performance degrades. With hundreds of application instances each wanting 10 connections → 1,000 direct connections → PostgreSQL melts.

**PgBouncer** is a lightweight connection pooler that sits between applications and PostgreSQL.

### PgBouncer Pooling Modes:

**1. Session Mode**
- Client gets a server connection for the **entire client session** (until disconnect).
- Behavior: Identical to direct PostgreSQL connections.
- ✅ Safe for all PostgreSQL features (prepared statements, advisory locks, LISTEN/NOTIFY, SET parameters).
- ❌ Not much multiplexing benefit — still need one server connection per connected client.

**2. Transaction Mode** (most common for web applications)
- Client holds a server connection only for the **duration of a transaction**.
- After `COMMIT`/`ROLLBACK`, connection returned to pool for another client.
- ✅ High multiplexing — 100 server connections can serve 1,000 active clients.
- ❌ **Breaks:** Prepared statements, `SET` session parameters, advisory locks, `LISTEN`, cursors.
- ❌ Application must not use `SET LOCAL` or assume session state persists.

**3. Statement Mode**
- Connection released back to pool after **each SQL statement**.
- ✅ Maximum multiplexing.
- ❌ **Breaks multi-statement transactions** — each statement may execute on a different server connection.
- Rarely used — most ORMs use transactions implicitly.

```ini
# PgBouncer configuration
[databases]
mydb = host=postgres port=5432 dbname=production

[pgbouncer]
pool_mode = transaction
max_client_conn = 2000    # Max incoming client connections
default_pool_size = 50    # Server connections per database+user pair
min_pool_size = 5
reserve_pool_size = 10
server_idle_timeout = 600
```

**Connection pooling with SQLAlchemy (application-side pooling too):**
```python
engine = create_engine(
    DATABASE_URL,
    pool_size=5,               # Per-process server connections
    max_overflow=10,           # Burst capacity
    pool_pre_ping=True,        # Test connection health before use
    pool_recycle=3600,         # Recycle connections hourly (avoid stale connections)
    pool_timeout=30            # Wait up to 30s for a connection from pool
)
```

**Transaction mode gotchas:**
```python
# Wrong — will fail in transaction mode
conn.execute("SET work_mem = '256MB'")  # Session parameter lost after transaction

# Correct — set per-transaction
with conn.begin():
    conn.execute("SET LOCAL work_mem = '256MB'")  # Only within this transaction
    conn.execute("SELECT ...")  # Uses increased work_mem
    # After commit: work_mem resets
```

---

## Q74. Explain PostgreSQL JSONB. How do you index and query semi-structured data efficiently?

**Answer:**

PostgreSQL's `JSONB` stores JSON in a **decomposed binary format** — parsed at insert time, stored in a normalized internal representation. This enables:
- Efficient binary search within the document.
- Indexing of arbitrary JSON paths.
- JSON operators and functions.

### Basic JSONB Operations:
```sql
-- Sample table
CREATE TABLE events (
    id BIGSERIAL PRIMARY KEY,
    data JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO events (data) VALUES 
    ('{"user_id": 123, "action": "purchase", "items": [{"sku": "A1", "qty": 2}], "metadata": {"source": "mobile"}}');

-- Operators
SELECT data -> 'user_id' AS user_id;           -- Returns JSON (integer as "123")
SELECT data ->> 'user_id' AS user_id;          -- Returns text (123)
SELECT data -> 'items' -> 0 ->> 'sku' AS sku;  -- Array element access
SELECT data #>> '{metadata,source}' AS source;  -- Path operator

-- Filtering
SELECT * FROM events WHERE data @> '{"action": "purchase"}';  -- Contains
SELECT * FROM events WHERE data ? 'user_id';                   -- Key exists
SELECT * FROM events WHERE data ->> 'action' = 'purchase';     -- Text comparison
SELECT * FROM events WHERE (data ->> 'user_id')::INT = 123;    -- Cast to INT
```

### Indexing JSONB:

**GIN index (best for containment and key-existence queries):**
```sql
-- Full GIN index — enables @>, ?, ?&, ?| operators
CREATE INDEX idx_events_data_gin ON events USING GIN(data);

-- Targeted GIN on specific path (smaller, faster)
CREATE INDEX idx_events_action ON events USING GIN((data -> 'action'));
```

**Partial index (on a cast value for equality queries):**
```sql
-- B-tree index on a specific JSON field
CREATE INDEX idx_events_user_id ON events ((data ->> 'user_id'));

-- Partial index with expression
CREATE INDEX idx_purchase_user ON events ((data ->> 'user_id'))
WHERE data ->> 'action' = 'purchase';
```

**JSONB path queries (PostgreSQL 12+):**
```sql
-- JSONPath — SQL/JSON standard
SELECT * FROM events
WHERE jsonb_path_exists(data, '$.items[*].qty ? (@ > 1)');
-- Returns events with any item having qty > 1
```

**Performance gotcha:** Avoid `data ->> 'field' = 'value'` on large tables without an index — it deserializes the entire JSONB for every row. Either add a targeted index or normalize frequently-queried fields into proper columns.

---

## Q75. How do you handle database migrations safely in a high-availability production system?

**Answer:**

Database migrations in production must maintain **zero downtime** and be backward-compatible with currently running application versions.

### The Online Schema Change Problem:

When you deploy code and database changes simultaneously, there's a window where:
- Old application code runs against new schema (during rollout).
- New application code runs against old schema (before migration completes).

**Solution: Expand-Contract pattern (a.k.a. Blue-Green migration):**

**Phase 1 — Expand (backward-compatible schema change):**
```sql
-- Add new column with a default (non-blocking in PostgreSQL 11+)
ALTER TABLE orders ADD COLUMN payment_method VARCHAR(50) DEFAULT 'card';
-- This doesn't lock the table in PostgreSQL 11+ (uses default value metadata)

-- Add new nullable column (always non-blocking)
ALTER TABLE orders ADD COLUMN new_field TEXT;
```

**Phase 2 — Deploy new code** (writes to both old and new columns).

**Phase 3 — Backfill** (populate new column for existing rows):
```python
# Batch backfill — never update millions of rows at once (table lock!)
def backfill_payment_method(batch_size: int = 10000):
    last_id = 0
    while True:
        with db.begin():
            updated = db.execute("""
                UPDATE orders 
                SET payment_method = 'card'
                WHERE id > :last_id AND id <= :last_id + :batch_size
                  AND payment_method IS NULL
            """, last_id=last_id, batch_size=batch_size).rowcount
        
        if updated == 0:
            break
        last_id += batch_size
        time.sleep(0.1)  # Throttle to avoid replication lag buildup
```

**Phase 4 — Contract** (remove old column after all code uses new one):
```sql
ALTER TABLE orders DROP COLUMN old_field;
```

### Tools:
```bash
# Alembic (Python) — migration versioning
alembic revision --autogenerate -m "add_payment_method"
alembic upgrade head

# gh-ost (MySQL online schema change — no locking)
gh-ost --host=mysql --database=orders --table=orders \
       --alter="ADD COLUMN payment_method VARCHAR(50)" \
       --execute

# pg_repack (PostgreSQL — removes bloat without lock)
pg_repack --table orders database_name
```

**Migration CI/CD checklist:**
1. ✅ Migration script is idempotent (`IF NOT EXISTS`, `IF EXISTS`).
2. ✅ Migration tested on a production-size data snapshot.
3. ✅ Rollback migration tested.
4. ✅ No `NOT NULL` without `DEFAULT` on large tables (PostgreSQL rewrites entire table).
5. ✅ Index creation uses `CONCURRENTLY` (non-blocking).
6. ✅ `LOCK TABLE` statements → rejected in PR review.

---

## Q76. Explain advanced indexing: partial indexes, functional indexes, and composite index column ordering.

**Answer:**

### Partial Indexes (Filter-Based)
Index only a subset of rows that match a `WHERE` condition:

```sql
-- Only index active users (90% of queries filter on active users)
CREATE INDEX idx_users_active_email ON users(email)
WHERE status = 'active';

-- Only index unfulfilled orders (tiny fraction of total)
CREATE INDEX idx_orders_pending ON orders(created_at, customer_id)
WHERE status IN ('pending', 'processing');

-- Query uses partial index automatically
SELECT * FROM orders 
WHERE status = 'pending' AND created_at > NOW() - INTERVAL '1 hour';
```

**Benefits:** Smaller index (less storage, faster maintenance, better cache utilization). Highly effective for tables where most queries have a common filter condition.

### Functional Indexes (Expression-Based)
Index the result of an expression rather than a raw column value:

```sql
-- Case-insensitive email lookup
CREATE INDEX idx_users_email_lower ON users(LOWER(email));

-- Query must use the same expression
SELECT * FROM users WHERE LOWER(email) = 'priya@example.com';

-- Partial date range
CREATE INDEX idx_orders_year ON orders(EXTRACT(YEAR FROM created_at));

-- JSON field
CREATE INDEX idx_events_action ON events((data->>'action'));
```

### Composite Index Column Ordering (Critical)

**Rule: The leftmost prefix of the index must be present in the WHERE clause.**

```sql
CREATE INDEX idx_orders_composite ON orders(status, region, created_at);

-- ✅ Uses index (leftmost prefix: status)
SELECT * FROM orders WHERE status = 'active';

-- ✅ Uses index (leftmost prefix: status, region)
SELECT * FROM orders WHERE status = 'active' AND region = 'APAC';

-- ✅ Uses index (all three columns)
SELECT * FROM orders WHERE status = 'active' AND region = 'APAC' AND created_at > '2024-06-01';

-- ❌ Does NOT use index (skips leftmost column: status)
SELECT * FROM orders WHERE region = 'APAC';

-- ❌ Does NOT use index (skips: status and region)
SELECT * FROM orders WHERE created_at > '2024-06-01';
```

**Selectivity ordering:** Put the most selective column first if used for equality:
```sql
-- If status has 2 values but customer_id has 1M values:
-- For queries: WHERE customer_id = X → Put customer_id first
CREATE INDEX idx_orders ON orders(customer_id, status);  -- Better for point lookups
-- For queries: WHERE status = X → Put status first (if low cardinality and highly filtered)
```

**Covering index column order:**
```sql
-- Query: SELECT email, created_at FROM users WHERE status = 'active' ORDER BY created_at
-- Perfect covering index:
CREATE INDEX idx_users_covering ON users(status, created_at) INCLUDE (email);
-- status → filter, created_at → sort (already indexed in order), email → INCLUDE (no heap lookup)
```

---
# EXTENDED INTERVIEW GUIDE — PART 5
# Databricks · Advanced PySpark · Advanced Airflow · Advanced dbt · Python Testing

---

# PART 16 — DATABRICKS PLATFORM

---

## Q77. Explain Databricks Unity Catalog. How does it provide fine-grained governance across a multi-workspace environment?

**Answer:**

**Unity Catalog (UC)** is Databricks' unified data governance layer that provides centralized access control, auditing, lineage, and discovery across multiple Databricks workspaces.

### Architecture:

```
Unity Catalog (account-level — shared across all workspaces)
├── Metastore (one per cloud region — or one global with multi-region replication)
│   ├── Catalog (top-level namespace — maps to a data domain)
│   │   ├── Schema (database)
│   │   │   ├── Table (Delta / Iceberg / external)
│   │   │   ├── View
│   │   │   ├── Volume (files/unstructured data)
│   │   │   └── Function
│   │   └── Schema: ml_features
│   ├── Catalog: raw (bronze)
│   └── Catalog: analytics (gold)
└── Workspace 1 ←→ Workspace 2 ←→ Workspace 3
    (attached to same metastore)
```

### Key Governance Features:

**1. Three-level namespace:**
```sql
-- catalog.schema.table
SELECT * FROM analytics.mart.fct_orders;
USE CATALOG analytics;
USE SCHEMA mart;
SELECT * FROM fct_orders;
```

**2. Fine-grained permissions:**
```sql
-- Grant at any level
GRANT USE CATALOG ON CATALOG analytics TO `analysts@company.com`;
GRANT USE SCHEMA ON SCHEMA analytics.mart TO `analysts@company.com`;
GRANT SELECT ON TABLE analytics.mart.fct_orders TO `analysts@company.com`;

-- Row-level security via row filters
CREATE FUNCTION analytics.mart.region_filter(region STRING)
RETURN IS_ACCOUNT_GROUP_MEMBER('apac-team') = (region = 'APAC')
   OR IS_ACCOUNT_GROUP_MEMBER('global-team');

ALTER TABLE analytics.mart.fct_orders 
SET ROW FILTER analytics.mart.region_filter ON (region);

-- Column masking
CREATE FUNCTION mask_email(email STRING)
RETURN CASE WHEN IS_ACCOUNT_GROUP_MEMBER('pii-admin') THEN email
            ELSE CONCAT(LEFT(email, 2), '***@***.com') END;

ALTER TABLE analytics.mart.dim_customers
ALTER COLUMN email SET MASK mask_email;
```

**3. Data lineage (automatic, column-level):**
```python
# UC automatically captures lineage from Spark, SQL, notebooks
# No instrumentation required
# View in Catalog Explorer → lineage graph
```

**4. Audit logs:**
```sql
-- All data access events logged to system tables
SELECT user_identity, action_name, request_params, timestamp
FROM system.access.audit
WHERE action_name = 'commandSubmit'
  AND timestamp > DATEADD(day, -7, CURRENT_TIMESTAMP())
ORDER BY timestamp DESC;
```

**5. Delta Sharing — cross-organization data sharing:**
```python
# Share data externally without copying
spark.sql("""
    CREATE SHARE partner_data_share;
    ADD TABLE analytics.mart.fct_aggregated TO SHARE partner_data_share;
    CREATE RECIPIENT external_partner USING ID 'recipient-id';
    GRANT SELECT ON SHARE partner_data_share TO RECIPIENT external_partner;
""")
# Partner accesses via open Delta Sharing protocol — no Databricks required
```

---

## Q78. Explain Databricks Photon engine. How does it accelerate SQL and DataFrame workloads?

**Answer:**

**Photon** is Databricks' native vectorized query engine written in C++ that replaces the JVM-based Spark SQL execution engine for compatible operations.

### How Photon Differs from Standard Spark:

**Standard Spark execution (Tungsten):**
- JVM-based byte code generation.
- Processes one row at a time in generated code.
- JVM garbage collection pauses cause latency spikes.
- Limited SIMD utilization.

**Photon execution:**
- Written in C++ — no JVM overhead, no GC pauses.
- **Vectorized execution:** Processes columns in batches (vectors of 1,000-4,096 values) using **SIMD (AVX-512) CPU instructions**.
- Operates directly on columnar Parquet/Delta data — no row format conversion.
- **Arrow-based memory format** — zero-copy between Photon and Python (PySpark).

**Performance characteristics:**
- 10-50x faster for SQL aggregations, joins, sorting vs standard Spark.
- Particularly impactful for BI/SQL workloads (Databricks SQL).
- Falls back to JVM Spark for unsupported operations (Python UDFs, complex ML operations).

**Enabling Photon:**
```python
# Automatic on Databricks Runtime 9.1+ clusters with Photon
# Or DBR ML clusters — use SQL/DataFrame API
spark.conf.get("spark.databricks.photon.enabled")  # True on Photon clusters

# Check if Photon was used (query profile shows "PhotonResultStage")
```

**What Photon DOESN'T accelerate:**
```python
# Python UDFs — must run in JVM Python UDF bridge
@udf(returnType=StringType())
def custom_udf(value):
    return value.upper()  # Photon falls back to JVM for this

# Solution: Use pandas UDF (vectorized) instead
@pandas_udf(StringType())
def fast_udf(series: pd.Series) -> pd.Series:
    return series.str.upper()  # Works with Photon's vectorized pipeline
```

---

## Q79. Explain the Databricks Medallion Architecture. How do you implement Bronze-Silver-Gold layers?

**Answer:**

The **Medallion Architecture** is a multi-layer data organization pattern within a Databricks Lakehouse:

```
External Systems → Bronze → Silver → Gold → Consumption
```

### Bronze Layer (Raw Landing)
```python
# Bronze: exact copy of source data, append-only, immutable history
# Never transform, never delete

# Auto Loader for continuous ingestion from S3/ADLS/GCS
bronze_df = (
    spark.readStream
         .format("cloudFiles")
         .option("cloudFiles.format", "json")
         .option("cloudFiles.schemaLocation", "dbfs:/checkpoints/orders/schema")
         .option("cloudFiles.inferColumnTypes", "true")
         .load("s3://raw-ingestion/orders/")
         .withColumn("_ingested_at", current_timestamp())
         .withColumn("_source_file", input_file_name())
         .withColumn("_batch_id", spark_partition_id())
)

(bronze_df.writeStream
          .format("delta")
          .option("checkpointLocation", "dbfs:/checkpoints/orders/bronze")
          .option("mergeSchema", "true")          # Handle schema evolution
          .partitionBy("_ingested_date")
          .toTable("raw.bronze.orders"))
```

### Silver Layer (Cleaned & Conformed)
```python
# Silver: deduplicated, typed, validated, PII-handled
# Apply once from Bronze → Silver using MERGE for idempotency

def process_silver_orders():
    bronze_changes = (
        spark.readStream
             .format("delta")
             .table("raw.bronze.orders")
    )
    
    def upsert_to_silver(microBatch_df, batchId):
        # Deduplicate within batch
        deduped = microBatch_df.dropDuplicates(["order_id"]) \
                               .filter(col("order_id").isNotNull())
        
        # Type casting, validation
        clean = deduped \
            .withColumn("amount", col("amount").cast("decimal(10,2)")) \
            .withColumn("order_date", to_date(col("order_timestamp"))) \
            .withColumn("email_token", sha2(lower(col("email")), 256)) \
            .drop("email", "phone")  # Remove PII
        
        # MERGE — idempotent
        DeltaTable.forName(spark, "analytics.silver.orders") \
            .alias("target") \
            .merge(clean.alias("source"), "target.order_id = source.order_id") \
            .whenMatchedUpdateAll() \
            .whenNotMatchedInsertAll() \
            .execute()
    
    bronze_changes.writeStream \
        .foreachBatch(upsert_to_silver) \
        .option("checkpointLocation", "dbfs:/checkpoints/orders/silver") \
        .trigger(availableNow=True) \  # Process all available, then stop (batch semantics)
        .start()
```

### Gold Layer (Business-Ready)
```python
# Gold: Aggregated, business-logic-applied, analytics-ready
# Typically scheduled, lower frequency than Silver

spark.sql("""
    CREATE OR REPLACE TABLE analytics.gold.fct_daily_revenue
    USING DELTA
    PARTITIONED BY (sale_date)
    CLUSTER BY (region, product_category)
    AS
    SELECT
        DATE(o.order_date) AS sale_date,
        o.region,
        p.category AS product_category,
        COUNT(DISTINCT o.order_id) AS order_count,
        SUM(o.amount) AS gross_revenue,
        SUM(o.amount * (1 - o.discount_rate)) AS net_revenue
    FROM analytics.silver.orders o
    JOIN analytics.silver.dim_products p ON o.product_id = p.product_id
    WHERE o.status = 'completed'
    GROUP BY 1, 2, 3
""")
```

**Layer contracts:**
| Layer | Latency | Guarantees | Schema Changes |
|-------|---------|------------|---------------|
| Bronze | Near real-time | Raw fidelity, full history | `mergeSchema=true` (permissive) |
| Silver | Minutes | Deduped, typed, validated | Controlled evolution |
| Gold | Hours | Business logic applied | Versioned, tested |

---

# PART 17 — ADVANCED PYSPARK

---

## Q80. Explain PySpark UDFs vs pandas UDFs vs built-in functions. When does each cause performance problems?

**Answer:**

### Regular Python UDF (the slow path)
```python
from pyspark.sql.functions import udf
from pyspark.sql.types import StringType

@udf(returnType=StringType())
def parse_user_agent(ua_string: str) -> str:
    # Each row: Python interpreter ↔ JVM serialization overhead
    return user_agent_parser.parse(ua_string)['browser']

df.withColumn("browser", parse_user_agent(col("user_agent")))
```

**Performance problem:** For each row:
1. JVM serializes the value to Python via pickle.
2. Python function executes.
3. Python serializes result back to JVM.

For 100M rows → 200M serialization operations → **5-50x slower than built-in functions**.

### Pandas UDF / Vectorized UDF (vectorized Python execution)
```python
from pyspark.sql.functions import pandas_udf
import pandas as pd

@pandas_udf(StringType())
def parse_user_agent_vectorized(ua_series: pd.Series) -> pd.Series:
    # Entire column (batch) passed as a Pandas Series
    # Arrow serialization — much faster than row-by-row pickle
    return ua_series.apply(user_agent_parser.parse_browser)

df.withColumn("browser", parse_user_agent_vectorized(col("user_agent")))
```

**How it works:** Apache Arrow transfers entire column batches between JVM and Python — orders of magnitude less serialization overhead vs row-by-row pickle.

**Types:**
- `pandas_udf(return_type)` — single Series → Series (row-by-row vectorized).
- `@pandas_udf(returnType, PandasUDFType.GROUPED_MAP)` — apply function to each group.

### Built-in Spark Functions (always fastest)
```python
from pyspark.sql.functions import regexp_extract, split, upper, when

# These run in JVM/Photon — NO Python deserialization at all
df.withColumn("browser", 
    when(col("user_agent").contains("Chrome"), "Chrome")
    .when(col("user_agent").contains("Firefox"), "Firefox")
    .otherwise("Other")
)
```

**Performance hierarchy:**
```
Built-in functions (JVM/Photon)
    10-50x faster ↑
Pandas UDF (Arrow-based batch)
    5-20x faster ↑
Regular Python UDF (row-by-row pickle)
```

**Rule:** Always prefer built-in functions → pandas UDF → Python UDF (last resort, only for complex logic that can't be expressed otherwise).

```python
# Converting a Python UDF to built-in functions:
# Bad: Python UDF for string cleaning
@udf(StringType())
def clean_phone(phone: str) -> str:
    return re.sub(r'[^\d]', '', phone) if phone else None

# Good: Built-in regexp_replace
df.withColumn("clean_phone", regexp_replace(col("phone"), r'[^\d]', ''))
```

---

## Q81. Explain Delta Live Tables (DLT). How does it simplify streaming pipelines?

**Answer:**

**Delta Live Tables (DLT)** is a Databricks framework that declaratively defines data pipelines — you define what you want (tables + quality constraints), DLT handles orchestration, error handling, restarts, and monitoring.

```python
import dlt
from pyspark.sql.functions import col, current_timestamp

# Bronze: Raw ingestion
@dlt.table(
    comment="Raw order events from Kafka",
    table_properties={"quality": "bronze"}
)
def raw_orders():
    return (
        spark.readStream
             .format("kafka")
             .option("kafka.bootstrap.servers", "broker:9092")
             .option("subscribe", "orders")
             .load()
             .select(from_json(col("value").cast("string"), order_schema).alias("data"))
             .select("data.*")
    )

# Silver: Cleaned with quality expectations
@dlt.table(
    comment="Cleaned, validated orders",
    table_properties={"quality": "silver"}
)
@dlt.expect("valid_order_id", "order_id IS NOT NULL")
@dlt.expect("positive_amount", "amount > 0")
@dlt.expect_or_drop("valid_status", "status IN ('pending','completed','cancelled')")
def clean_orders():
    return (
        dlt.read_stream("raw_orders")  # Reference upstream DLT table
           .withColumn("processed_at", current_timestamp())
           .dropDuplicates(["order_id"])
    )

# Gold: Business aggregate
@dlt.table(
    comment="Daily revenue by region",
    table_properties={"quality": "gold"},
    partition_cols=["sale_date"]
)
def daily_revenue():
    return (
        dlt.read("clean_orders")  # Batch read of Silver
           .groupBy(col("order_date").alias("sale_date"), "region")
           .agg({"amount": "sum", "order_id": "count"})
    )
```

**DLT quality expectations:**
```python
@dlt.expect("valid_amount", "amount > 0")         # Warn but pass through invalid rows
@dlt.expect_or_drop("valid_id", "id IS NOT NULL")  # Drop invalid rows, continue pipeline
@dlt.expect_or_fail("critical_constraint", "...")  # Fail entire pipeline on violation
```

**DLT advantages over manual streaming:**
1. **Automatic dependency management** — DLT determines execution order.
2. **End-to-end lineage** — visible in Unity Catalog.
3. **Data quality metrics** — expectation pass/fail rates tracked and alertable.
4. **Auto-restart on failure** — DLT resumes from checkpoint automatically.
5. **Change detection** — only runs downstream tables when upstream changes.
6. **No checkpoint management** — DLT manages its own state.

---

## Q82. Explain Spark's Adaptive Query Execution (AQE) in detail. What are its three optimizations?

**Answer:**

**AQE** (Spark 3.0+) enables the optimizer to **re-optimize query plans at runtime** based on actual data statistics, rather than relying solely on pre-execution estimates.

```python
spark.conf.set("spark.sql.adaptive.enabled", "true")  # Default true in Spark 3.2+
```

### Optimization 1: Dynamic Coalescing of Shuffle Partitions

**Problem:** `spark.sql.shuffle.partitions=200` is a static setting. 200 partitions on 1GB of data = 5MB each (wasted parallelism overhead). 200 partitions on 2TB of data = 10GB each (OOM).

**AQE fix:** After reading shuffle stage statistics, AQE merges small adjacent partitions:
```
Before AQE: 200 shuffle partitions, most < 1MB
After AQE:  Dynamically coalesced to 20 partitions, each ~50MB
```

```python
spark.conf.set("spark.sql.adaptive.coalescePartitions.enabled", "true")
spark.conf.set("spark.sql.adaptive.advisoryPartitionSizeInBytes", "64MB")  # Target size
spark.conf.set("spark.sql.adaptive.coalescePartitions.minPartitionNum", "1")
```

### Optimization 2: Dynamic Skew Join Splitting

**Problem:** 10% of data has `customer_id=NULL` → all null-key rows go to one partition → straggler task.

**AQE fix:** Detects skewed partitions at runtime and splits them into smaller sub-tasks, broadcasting the corresponding build-side partition to join against each sub-task.

```python
spark.conf.set("spark.sql.adaptive.skewJoin.enabled", "true")
spark.conf.set("spark.sql.adaptive.skewJoin.skewedPartitionFactor", "5")
# A partition is "skewed" if it's 5x the median partition size
spark.conf.set("spark.sql.adaptive.skewJoin.skewedPartitionThresholdInBytes", "256MB")
```

### Optimization 3: Dynamic Join Strategy Switching

**Problem:** Optimizer estimates table A has 100K rows → chooses Broadcast Hash Join. Actually, after applying predicates, table A has 500M rows → BHJ OOM.

**AQE fix:** After first stage completes and actual row counts are known, AQE can switch from BHJ to Sort Merge Join (or vice versa):
```python
spark.conf.set("spark.sql.adaptive.localShuffleReader.enabled", "true")
# Optimizer can switch BHJ → SMJ if broadcast threshold exceeded at runtime
```

**Checking AQE in action:**
```python
# AQE decisions visible in query plan
df.explain(extended=True)
# Look for: AdaptiveSparkPlan, CustomShuffleReader (coalescing), SortMergeJoin (switched from BHJ)
```

**AQE + Photon in Databricks:** Both work together — AQE handles plan reoptimization, Photon handles vectorized execution.

---

# PART 18 — ADVANCED AIRFLOW

---

## Q83. Explain Airflow's Dynamic Task Mapping. How does it replace SubDAGs?

**Answer:**

**Dynamic Task Mapping** (Airflow 2.3+) creates tasks dynamically at runtime based on the output of a previous task — replacing the complex and deprecated SubDAG pattern.

**Old approach — SubDAGs (deprecated):**
```python
# SubDAGs had major issues: deadlocks, separate DAG run state, complexity
def create_subdag(parent_dag_id, child_dag_id, date):
    with DAG(f"{parent_dag_id}.{child_dag_id}", ...) as subdag:
        # ... tasks
    return subdag

SubDagOperator(task_id='subdagname', subdag=create_subdag(...))  # AVOID
```

**New approach — Dynamic Task Mapping:**
```python
from airflow.decorators import dag, task

@dag(schedule_interval='@daily', start_date=datetime(2024, 1, 1))
def etl_pipeline():
    
    @task()
    def get_tables_to_process() -> list[str]:
        """Returns list of tables that need processing today"""
        return ['orders', 'customers', 'products', 'events']
    
    @task()
    def process_table(table_name: str) -> dict:
        """Process one table — runs as separate task for each table"""
        rows = run_etl(table_name)
        return {"table": table_name, "rows_processed": rows}
    
    @task()
    def validate_results(results: list[dict]) -> None:
        """Receives list of all results — runs once after all process_table tasks"""
        failed = [r for r in results if r['rows_processed'] == 0]
        if failed:
            raise ValueError(f"Tables with 0 rows: {failed}")
    
    tables = get_tables_to_process()
    
    # .expand() creates one task per element in 'tables'
    results = process_table.expand(table_name=tables)
    
    # validate_results receives ALL results as a list
    validate_results(results)

dag = etl_pipeline()
```

**What this creates in the UI:**
```
get_tables_to_process
    ↓
process_table[orders]    process_table[customers]    process_table[products]    process_table[events]
    ↓                           ↓                           ↓                          ↓
                            validate_results
```

**Cross-product mapping (expand_kwargs):**
```python
@task()
def process_region_table(table: str, region: str) -> None:
    run_regional_etl(table, region)

# Creates 4 × 3 = 12 tasks
process_region_table.expand_kwargs([
    {"table": t, "region": r}
    for t in ['orders', 'customers', 'products', 'events']
    for r in ['APAC', 'EMEA', 'AMER']
])
```

---

## Q84. How do you test Airflow DAGs? What's a complete testing strategy?

**Answer:**

### 1. DAG Integrity Tests (No External Dependencies)
```python
# tests/test_dag_integrity.py
import pytest
from airflow.models import DagBag

@pytest.fixture(scope="session")
def dagbag():
    return DagBag(dag_folder="dags/", include_examples=False)

def test_no_import_errors(dagbag):
    """All DAGs load without Python import errors"""
    assert len(dagbag.import_errors) == 0, \
        f"DAG import errors: {dagbag.import_errors}"

def test_all_dags_have_retries(dagbag):
    """All tasks have retry configuration"""
    for dag_id, dag in dagbag.dags.items():
        for task in dag.tasks:
            assert task.retries >= 1, \
                f"Task {dag_id}.{task.task_id} has no retries"

def test_all_dags_have_owner(dagbag):
    for dag_id, dag in dagbag.dags.items():
        assert dag.default_args.get('owner') != 'airflow', \
            f"DAG {dag_id} uses default 'airflow' owner"

def test_dag_schedule_valid(dagbag):
    """Check DAG has a valid schedule"""
    for dag_id, dag in dagbag.dags.items():
        assert dag.schedule_interval is not None, \
            f"DAG {dag_id} has no schedule_interval"
```

### 2. Task Unit Tests
```python
# tests/test_tasks.py
from unittest.mock import patch, MagicMock
from dags.orders_etl import extract_orders, transform_orders, load_orders

def test_transform_orders_handles_nulls():
    raw_data = [
        {"order_id": "1", "amount": 100, "status": "ACTIVE"},
        {"order_id": None, "amount": 50, "status": "ACTIVE"},  # Null ID
        {"order_id": "3", "amount": None, "status": "ACTIVE"},  # Null amount
    ]
    result = transform_orders(raw_data)
    
    assert len(result) == 1  # Only valid rows pass
    assert result[0]["order_id"] == "1"
    assert result[0]["status"] == "active"  # Lowercased

def test_extract_orders_retries_on_timeout():
    with patch("dags.orders_etl.requests.get") as mock_get:
        mock_get.side_effect = [
            TimeoutError("Connection timeout"),
            TimeoutError("Connection timeout"),
            MagicMock(json=lambda: [{"order_id": "1"}], status_code=200)
        ]
        result = extract_orders(max_retries=3)
        assert mock_get.call_count == 3
        assert len(result) == 1
```

### 3. Integration Tests with TestBackend
```python
# tests/test_dag_integration.py
import pendulum
from airflow.utils.state import State
from airflow.models import DagRun, TaskInstance

def test_orders_etl_full_run(test_db):
    """Test complete DAG run against test database"""
    dag = DagBag().get_dag("orders_etl")
    
    # Create a DagRun
    dag_run = dag.create_dagrun(
        run_id="test_run",
        state=State.RUNNING,
        execution_date=pendulum.datetime(2024, 6, 15)
    )
    
    # Run each task
    for task in dag.topological_sort():
        ti = TaskInstance(task=task, run_id="test_run")
        ti.run(ignore_all_deps=True, test_mode=True)
        assert ti.state == State.SUCCESS, f"Task {task.task_id} failed: {ti.xcom_pull()}"
    
    # Assert data was loaded
    row_count = test_db.execute("SELECT COUNT(*) FROM orders WHERE sale_date = '2024-06-15'")
    assert row_count > 0
```

### 4. Linting DAGs in CI
```yaml
# .github/workflows/airflow_ci.yml
- name: Import all DAGs
  run: |
    pip install apache-airflow==2.8.0 --constraint constraints.txt
    python -c "
    import sys
    from airflow.models import DagBag
    db = DagBag('dags/', include_examples=False)
    if db.import_errors:
        print('DAG IMPORT ERRORS:', db.import_errors)
        sys.exit(1)
    print(f'✅ {len(db.dags)} DAGs loaded successfully')
    "
```

---

# PART 19 — ADVANCED dbt

---

## Q85. Explain dbt's meta-testing framework. How do you write custom generic tests?

**Answer:**

dbt has two test types: **generic tests** (reusable, parametrized) and **singular tests** (one-off SQL assertions).

### Built-in Generic Tests:
```yaml
models:
  - name: fct_orders
    columns:
      - name: order_id
        tests:
          - unique
          - not_null
      - name: status
        tests:
          - accepted_values:
              values: ['pending', 'completed', 'cancelled']
      - name: customer_id
        tests:
          - relationships:
              to: ref('dim_customers')
              field: customer_id
              severity: warn  # Warning instead of failure
```

### Custom Generic Tests (the power feature):
```sql
-- tests/generic/test_positive_value.sql
{% test positive_value(model, column_name) %}

SELECT {{ column_name }}
FROM {{ model }}
WHERE {{ column_name }} <= 0

{% endtest %}
```

```sql
-- tests/generic/test_row_count_within_range.sql
{% test row_count_within_range(model, min_rows, max_rows) %}

WITH actual AS (
    SELECT COUNT(*) AS cnt FROM {{ model }}
)
SELECT cnt
FROM actual
WHERE cnt < {{ min_rows }} OR cnt > {{ max_rows }}

-- Returns rows = test fails; empty = test passes

{% endtest %}
```

```sql
-- tests/generic/test_no_future_dates.sql
{% test no_future_dates(model, column_name) %}

SELECT {{ column_name }}
FROM {{ model }}
WHERE {{ column_name }} > CURRENT_DATE()

{% endtest %}
```

**Using custom tests:**
```yaml
models:
  - name: fct_orders
    tests:
      - row_count_within_range:
          min_rows: 1000000   # At least 1M rows (catch truncation)
          max_rows: 50000000  # At most 50M (catch duplication)
    columns:
      - name: amount
        tests:
          - positive_value
      - name: order_date
        tests:
          - no_future_dates
```

### Singular Tests (specific one-off assertions):
```sql
-- tests/assert_revenue_matches_source.sql
-- Compares dbt model total to source system total

WITH dbt_total AS (
    SELECT SUM(amount) AS total FROM {{ ref('fct_orders') }}
    WHERE order_date = DATEADD(day, -1, CURRENT_DATE)
),
source_total AS (
    SELECT SUM(amount) AS total FROM {{ source('raw', 'orders') }}
    WHERE DATE(created_at) = DATEADD(day, -1, CURRENT_DATE)
      AND status = 'completed'
),
comparison AS (
    SELECT 
        ABS(d.total - s.total) / NULLIF(s.total, 0) AS discrepancy_pct
    FROM dbt_total d, source_total s
)
SELECT *
FROM comparison
WHERE discrepancy_pct > 0.001  -- Fail if > 0.1% discrepancy
```

### dbt Store Failures (for investigation):
```yaml
tests:
  - unique:
      severity: error
      store_failures: true    # Write failing rows to a table for investigation
      error_if: ">10"         # Fail only if > 10 rows fail
      warn_if: ">0"           # Warn if any rows fail
```

---

## Q86. Explain dbt macros and Jinja templating. What are the most powerful patterns?

**Answer:**

dbt uses **Jinja2** templating to make SQL dynamic. Macros are reusable Jinja functions:

### Date Spine Macro (extremely common):
```sql
-- macros/date_spine.sql
{% macro generate_date_spine(start_date, end_date) %}

WITH date_spine AS (
    {{ dbt_utils.date_spine(
        datepart="day",
        start_date="cast('" ~ start_date ~ "' as date)",
        end_date="cast('" ~ end_date ~ "' as date)"
    ) }}
)
SELECT date_day FROM date_spine

{% endmacro %}
```

### Dynamic Column Selection Macro:
```sql
-- macros/star_except.sql
{% macro star_except(relation, exclude_cols=[]) %}
    {% set cols = adapter.get_columns_in_relation(relation) %}
    {% set kept = [] %}
    {% for col in cols %}
        {% if col.name not in exclude_cols %}
            {{ col.quoted }},
        {% endif %}
    {% endfor %}
{% endmacro %}

-- Usage:
SELECT {{ star_except(ref('stg_orders'), exclude_cols=['_raw_json', '_loaded_at']) }}
FROM {{ ref('stg_orders') }}
```

### SCD Type 2 Macro:
```sql
-- macros/generate_scd2.sql
{% macro generate_scd2(source_model, unique_key, update_columns) %}

MERGE INTO {{ this }} AS target
USING (
    SELECT 
        {{ unique_key }},
        {{ update_columns | join(', ') }},
        {{ dbt.current_timestamp() }} AS _valid_from,
        NULL::TIMESTAMP AS _valid_to,
        TRUE AS _is_current
    FROM {{ ref(source_model) }}
) AS source
ON target.{{ unique_key }} = source.{{ unique_key }} AND target._is_current = TRUE
WHEN MATCHED AND (
    {% for col in update_columns %}
    target.{{ col }} != source.{{ col }} {% if not loop.last %} OR {% endif %}
    {% endfor %}
) THEN
    UPDATE SET _valid_to = source._valid_from, _is_current = FALSE
WHEN NOT MATCHED THEN
    INSERT ({{ unique_key }}, {{ update_columns | join(', ') }}, _valid_from, _valid_to, _is_current)
    VALUES (source.{{ unique_key }}, {% for col in update_columns %}source.{{ col }}, {% endfor %}source._valid_from, NULL, TRUE)

{% endmacro %}
```

### Environment-Aware Macros:
```sql
-- macros/limit_in_dev.sql
{% macro limit_in_dev(n=1000) %}
    {% if target.name == 'dev' %}
        LIMIT {{ n }}
    {% endif %}
{% endmacro %}

-- Usage in model:
SELECT * FROM {{ ref('huge_table') }}
{{ limit_in_dev(1000) }}
```

### Dispatching for Cross-DB Compatibility:
```sql
-- macros/safe_divide.sql (different syntax per database)
{% macro safe_divide(numerator, denominator) %}
    {{ return(adapter.dispatch('safe_divide', 'my_project')(numerator, denominator)) }}
{% endmacro %}

{% macro snowflake__safe_divide(numerator, denominator) %}
    DIV0({{ numerator }}, {{ denominator }})
{% endmacro %}

{% macro bigquery__safe_divide(numerator, denominator) %}
    IEEE_DIVIDE({{ numerator }}, {{ denominator }})
{% endmacro %}

{% macro default__safe_divide(numerator, denominator) %}
    CASE WHEN {{ denominator }} = 0 THEN NULL ELSE {{ numerator }} / {{ denominator }} END
{% endmacro %}
```

---

# PART 20 — PYTHON TESTING & BEST PRACTICES

---

## Q87. Explain pytest fixtures, parametrize, and mocking for data engineering tests.

**Answer:**

### Fixtures — Shared Test Setup/Teardown:
```python
# conftest.py — auto-discovered by pytest across all test files
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from unittest.mock import MagicMock

@pytest.fixture(scope="session")
def test_engine():
    """Create test database once per test session"""
    engine = create_engine("postgresql://test:test@localhost/testdb")
    yield engine
    engine.dispose()

@pytest.fixture(scope="function")  # Default — new for each test
def db_session(test_engine):
    """Provide a rolled-back DB session (test isolation)"""
    connection = test_engine.connect()
    transaction = connection.begin()
    session = Session(bind=connection)
    
    yield session
    
    session.close()
    transaction.rollback()  # Roll back ALL changes from this test
    connection.close()

@pytest.fixture
def sample_orders():
    """Reusable test data"""
    return [
        {"order_id": "1", "customer_id": "c1", "amount": 100.0, "status": "completed"},
        {"order_id": "2", "customer_id": "c1", "amount": 50.0, "status": "pending"},
        {"order_id": "3", "customer_id": "c2", "amount": 200.0, "status": "completed"},
    ]

@pytest.fixture
def mock_s3():
    """Mock S3 client"""
    with patch("boto3.client") as mock_client:
        mock_s3 = MagicMock()
        mock_client.return_value = mock_s3
        yield mock_s3
```

### Parametrize — Test Multiple Scenarios:
```python
import pytest
from src.transforms import calculate_tax

@pytest.mark.parametrize("amount,country,expected_tax", [
    (100.0, "IN", 18.0),   # 18% GST
    (100.0, "US", 8.5),    # 8.5% sales tax
    (100.0, "UK", 20.0),   # 20% VAT
    (0.0, "IN", 0.0),      # Zero amount
    (-10.0, "IN", None),   # Invalid negative amount
    (None, "IN", None),    # None input
])
def test_calculate_tax(amount, country, expected_tax):
    if expected_tax is None:
        with pytest.raises((ValueError, TypeError)):
            calculate_tax(amount, country)
    else:
        assert calculate_tax(amount, country) == pytest.approx(expected_tax, rel=1e-3)
```

### Mocking External Dependencies:
```python
from unittest.mock import patch, MagicMock, call
import pytest

def test_load_orders_calls_s3_correctly(mock_s3):
    """Verify S3 interactions without actually hitting AWS"""
    from src.loaders import load_orders_to_s3
    
    orders = [{"order_id": "1", "amount": 100}]
    load_orders_to_s3(orders, bucket="test-bucket", prefix="orders/2024/06/15/")
    
    # Assert S3 put_object was called correctly
    mock_s3.put_object.assert_called_once()
    call_kwargs = mock_s3.put_object.call_args.kwargs
    assert call_kwargs["Bucket"] == "test-bucket"
    assert "orders/2024/06/15/" in call_kwargs["Key"]
    assert json.loads(call_kwargs["Body"]) == orders

def test_api_fetch_handles_rate_limit():
    """Test retry behavior on 429 response"""
    with patch("src.api_client.requests.get") as mock_get:
        mock_get.side_effect = [
            MagicMock(status_code=429, headers={"Retry-After": "1"}),
            MagicMock(status_code=429, headers={"Retry-After": "1"}),
            MagicMock(status_code=200, json=lambda: {"data": [1, 2, 3]}),
        ]
        
        result = fetch_with_retry("https://api.example.com/orders")
        
        assert mock_get.call_count == 3
        assert result == {"data": [1, 2, 3]}
```

### PySpark Tests with pytest:
```python
# conftest.py
import pytest
from pyspark.sql import SparkSession

@pytest.fixture(scope="session")
def spark():
    """Shared SparkSession for all Spark tests"""
    spark = (
        SparkSession.builder
        .master("local[2]")
        .appName("pytest")
        .config("spark.sql.shuffle.partitions", "2")  # Small for test speed
        .config("spark.sql.adaptive.enabled", "false")
        .getOrCreate()
    )
    spark.sparkContext.setLogLevel("ERROR")  # Suppress verbose logs
    yield spark
    spark.stop()

def test_transform_orders(spark):
    from src.transforms.orders import transform_orders
    
    raw_df = spark.createDataFrame([
        ("1", "ACTIVE", 100.0, "2024-06-15"),
        ("2", None, 50.0, "2024-06-15"),    # Null status
        ("3", "INACTIVE", -10.0, "2024-06-15"),  # Negative amount
    ], ["order_id", "status", "amount", "order_date"])
    
    result = transform_orders(raw_df)
    
    assert result.count() == 1  # Only valid row passes
    assert result.first()["status"] == "active"  # Lowercased
    
    # Schema assertion
    assert "processed_at" in result.columns
    assert result.schema["amount"].dataType == DecimalType(10, 2)
```

---

## Q88. Explain Python design patterns used in data engineering codebases.

**Answer:**

### Strategy Pattern — Swappable Processing Logic:
```python
from abc import ABC, abstractmethod

class ExtractionStrategy(ABC):
    @abstractmethod
    def extract(self, config: dict) -> list[dict]:
        ...

class APIExtractionStrategy(ExtractionStrategy):
    def extract(self, config: dict) -> list[dict]:
        return requests.get(config['url']).json()

class DatabaseExtractionStrategy(ExtractionStrategy):
    def extract(self, config: dict) -> list[dict]:
        return db.execute(config['query']).fetchall()

class S3ExtractionStrategy(ExtractionStrategy):
    def extract(self, config: dict) -> list[dict]:
        return pd.read_parquet(config['s3_path']).to_dict('records')

class ETLPipeline:
    def __init__(self, extractor: ExtractionStrategy):
        self.extractor = extractor  # Injected — easy to swap/test
    
    def run(self, config: dict):
        data = self.extractor.extract(config)
        return self.transform(data)

# Usage
pipeline = ETLPipeline(extractor=APIExtractionStrategy())
# Or in tests:
pipeline = ETLPipeline(extractor=MockExtractionStrategy())
```

### Factory Pattern — Dynamic Object Creation:
```python
class ConnectorFactory:
    _registry = {}
    
    @classmethod
    def register(cls, connector_type: str):
        def decorator(connector_class):
            cls._registry[connector_type] = connector_class
            return connector_class
        return decorator
    
    @classmethod
    def create(cls, connector_type: str, **config) -> 'BaseConnector':
        if connector_type not in cls._registry:
            raise ValueError(f"Unknown connector: {connector_type}")
        return cls._registry[connector_type](**config)

@ConnectorFactory.register("snowflake")
class SnowflakeConnector(BaseConnector):
    ...

@ConnectorFactory.register("bigquery")
class BigQueryConnector(BaseConnector):
    ...

# Dynamic creation from config
connector = ConnectorFactory.create(
    config['type'],  # 'snowflake' or 'bigquery'
    **config['connection']
)
```

### Observer Pattern — Event-Driven Pipeline Monitoring:
```python
from dataclasses import dataclass
from typing import Callable
from enum import Enum

class PipelineEvent(Enum):
    STARTED = "started"
    COMPLETED = "completed"
    FAILED = "failed"
    RECORD_PROCESSED = "record_processed"

@dataclass
class EventPayload:
    event_type: PipelineEvent
    pipeline_name: str
    records_count: int = 0
    error: Exception = None

class PipelineObservable:
    def __init__(self):
        self._handlers: dict[PipelineEvent, list[Callable]] = {}
    
    def on(self, event: PipelineEvent, handler: Callable):
        self._handlers.setdefault(event, []).append(handler)
        return self  # Chainable
    
    def emit(self, payload: EventPayload):
        for handler in self._handlers.get(payload.event_type, []):
            handler(payload)

# Usage
pipeline = ETLPipeline("orders_etl")
pipeline \
    .on(PipelineEvent.COMPLETED, lambda e: metrics.increment('pipeline.success', tags={'name': e.pipeline_name})) \
    .on(PipelineEvent.FAILED, lambda e: alerting.send_pagerduty(str(e.error))) \
    .on(PipelineEvent.RECORD_PROCESSED, lambda e: metrics.gauge('records.processed', e.records_count))
```

---

## Q89. What is Great Expectations? How do you integrate it into a data pipeline?

**Answer:**

**Great Expectations (GX)** is an open-source data quality framework. You define **Expectations** (assertions about data), run **Validation**, and generate **Data Docs** (quality reports).

### Core Concepts:
```python
import great_expectations as gx

context = gx.get_context()

# Define expectations (the "contract")
suite = context.add_expectation_suite("orders_suite")

batch = context.get_validator(
    datasource_name="snowflake_datasource",
    data_connector_name="default_inferred_data_connector_name",
    data_asset_name="orders",
)

# Volume checks
batch.expect_table_row_count_to_be_between(min_value=100000, max_value=10000000)

# Column completeness
batch.expect_column_values_to_not_be_null("order_id")
batch.expect_column_values_to_not_be_null("customer_id")

# Type checks
batch.expect_column_values_to_be_of_type("amount", "FLOAT")

# Range checks
batch.expect_column_values_to_be_between("amount", min_value=0, max_value=100000)

# Categorical checks
batch.expect_column_values_to_be_in_set(
    "status", 
    value_set=["pending", "processing", "completed", "cancelled"]
)

# Uniqueness
batch.expect_column_values_to_be_unique("order_id")

# Distribution check (anomaly detection)
batch.expect_column_mean_to_be_between("amount", min_value=45.0, max_value=95.0)

# Referential integrity
batch.expect_column_values_to_not_match_regex("email", r'^$')

batch.save_expectation_suite()
```

### Airflow Integration:
```python
from airflow.decorators import task
from great_expectations.checkpoint import SimpleCheckpoint

@task()
def validate_orders_quality(execution_date: str) -> bool:
    context = gx.get_context()
    
    result = context.run_checkpoint(
        checkpoint_name="orders_checkpoint",
        run_name=f"orders_{execution_date}"
    )
    
    if not result.success:
        # Parse failures
        failed_expectations = [
            exp for r in result.run_results.values()
            for exp in r.results
            if not exp.success
        ]
        
        # Format failure summary
        summary = "\n".join([
            f"  ❌ {e.expectation_config.expectation_type}: {e.result}"
            for e in failed_expectations[:10]
        ])
        
        raise ValueError(f"Data quality check FAILED:\n{summary}")
    
    return True

@task()
def run_transformation():
    # Only runs if validation passed (Airflow dependency)
    ...

with DAG("orders_etl"):
    validate = validate_orders_quality()
    transform = run_transformation()
    validate >> transform  # Dependency enforces quality gate
```

---

## Q90. Explain data contracts. How do you implement and enforce them across teams?

**Answer:**

A **data contract** is a formal, versioned agreement between a data producer and its consumers specifying the schema, semantics, SLAs, and quality guarantees.

### Data Contract Structure:
```yaml
# contracts/orders_v2.yml
apiVersion: datacontract.com/v0.9.2
id: orders-contract
info:
  title: Orders Data Contract
  version: 2.1.0
  owner: orders-team@company.com
  status: active
  
servers:
  production:
    type: snowflake
    account: xyz.snowflakecomputing.com
    database: ANALYTICS
    schema: MART
    table: FCT_ORDERS

models:
  FCT_ORDERS:
    description: "One row per completed order"
    fields:
      order_id:
        type: string
        required: true
        unique: true
        description: "UUID v4 format"
        pattern: "^[0-9a-f-]{36}$"
      order_date:
        type: date
        required: true
      customer_id:
        type: string
        required: true
        references: "DIM_CUSTOMERS.customer_id"
      amount:
        type: decimal
        precision: 10
        scale: 2
        minimum: 0.01
      status:
        type: string
        enum: [pending, processing, completed, cancelled]

quality:
  type: great_expectations
  specification:
    row_count:
      gte: 100000
    freshness:
      max_age_hours: 4
    completeness:
      order_id: 1.0      # 100% not null
      customer_id: 1.0   # 100% not null
      amount: 0.99       # 99% not null

sla:
  freshness:
    max_lag_hours: 4
  availability: 99.5%
  
terms:
  usage: internal
  billing_contact: platform-team@company.com
  notice_period_days: 30  # Breaking change notice
```

### Enforcement in CI/CD:
```python
# ci/validate_contract.py
from datacontract.cli import app as datacontract_cli

def validate_contract_against_actual(contract_path: str, env: str = "production"):
    """CI step: Check actual table matches contract"""
    result = datacontract_cli.test(contract_path, server=env)
    
    if result.exit_code != 0:
        # Parse and report violations
        violations = result.model.test_results
        raise ContractViolationError(
            f"Contract validation failed: {violations}"
        )

# In GitHub Actions
validate_contract_against_actual("contracts/orders_v2.yml")
```

### Breaking vs Non-Breaking Changes:
```yaml
# Non-breaking (safe to deploy any time):
# - Adding a new nullable column
# - Increasing string length
# - Adding a new enum value

# Breaking (requires consumer sign-off + migration period):
# - Removing a column
# - Changing a column type
# - Renaming a column
# - Adding a NOT NULL constraint to existing column
# - Removing an enum value
```

---

*Continued in Part 6...*
# EXTENDED INTERVIEW GUIDE — PART 6
# Azure Deep Dive · GCP Deep Dive · Security · Observability · System Design · HR Questions

---

# PART 21 — AZURE DEEP DIVE

---

## Q91. Explain Azure Event Hubs. How does it compare to Kafka and when do you use each?

**Answer:**

**Azure Event Hubs** is a fully managed event streaming service with a Kafka-compatible surface (Event Hubs for Apache Kafka). It can serve as a drop-in Kafka replacement for many use cases.

### Architecture:
```
Producer → Event Hub Namespace → Event Hub (Topic) → Consumer Group → Consumer

Event Hub Namespace:
├── Event Hub: orders (32 partitions, 7-day retention)
├── Event Hub: clickstream (64 partitions)
└── Event Hub: iot-telemetry (128 partitions)
```

### Native Event Hubs SDK:
```python
from azure.eventhub import EventHubProducerClient, EventData, EventHubConsumerClient

# Producer
async def produce_events():
    async with EventHubProducerClient.from_connection_string(
        conn_str=CONNECTION_STR, eventhub_name="orders"
    ) as producer:
        batch = await producer.create_batch()
        batch.add(EventData(json.dumps({"order_id": "1", "amount": 100}).encode()))
        await producer.send_batch(batch)

# Consumer
async def consume_events():
    async with EventHubConsumerClient.from_connection_string(
        conn_str=CONNECTION_STR,
        consumer_group="$Default",
        eventhub_name="orders",
        checkpoint_store=BlobCheckpointStore(blob_conn_str, container_name="checkpoints")
    ) as consumer:
        await consumer.receive(on_event=process_event, starting_position="-1")
```

### Kafka-Compatible Mode:
```python
# Existing Kafka code works with ZERO changes
from confluent_kafka import Producer

producer = Producer({
    'bootstrap.servers': 'YOUR_NAMESPACE.servicebus.windows.net:9093',
    'security.protocol': 'SASL_SSL',
    'sasl.mechanism': 'PLAIN',
    'sasl.username': '$ConnectionString',
    'sasl.password': CONNECTION_STRING,
})
producer.produce('orders', value=json.dumps(event).encode())
```

### Event Hubs vs Kafka:

| Feature | Azure Event Hubs | Apache Kafka |
|---------|-----------------|--------------|
| Management | Fully managed, zero ops | Self-managed or Confluent (paid) |
| Auto-scaling (TUs) | Yes (Standard/Premium tiers) | Manual partition scaling |
| Max retention | 90 days (Premium) | Unlimited with log compaction |
| Capture to ADLS | Built-in Event Capture | Custom sink connector |
| Schema Registry | Yes (via Azure SR) | Confluent Schema Registry |
| Kafka compatibility | Yes (surface-level) | Native |
| Kafka Connect | Limited | Rich ecosystem |
| Price | Per TU/partition | Per broker/storage |
| Latency | ~10-100ms | ~1-10ms |

**Choose Event Hubs when:**
- Pure Azure workload, want zero operational burden.
- Existing Kafka workloads migrating to Azure (compatible protocol).
- Need built-in ADLS Gen2 capture (automatic archive without Kafka Connect).
- Cost-sensitive: Event Hubs is cheaper than Confluent Cloud at similar scale.

**Choose Kafka when:**
- Multi-cloud or on-premise requirements.
- Complex Kafka Streams or ksqlDB processing.
- Need Kafka's full feature set (log compaction, schema registry ecosystem, exactly-once).

---

## Q92. Explain Azure Data Factory vs Databricks ADF Pipelines. When does each fit?

**Answer:**

**Azure Data Factory (ADF)** is Azure's cloud ETL/orchestration service — a visual, GUI-driven pipeline builder with 90+ native connectors.

### ADF Strengths:
```json
// ADF Pipeline (JSON behind the scenes)
{
  "activities": [
    {
      "name": "CopyFromSalesforceToADLS",
      "type": "Copy",
      "inputs": [{ "referenceName": "SalesforceDataset" }],
      "outputs": [{ "referenceName": "ADLSParquetDataset" }],
      "typeProperties": {
        "source": { "type": "SalesforceSource", "query": "SELECT Id, Name FROM Account" },
        "sink": { "type": "ParquetSink" },
        "parallelCopies": 8,
        "enableStaging": true
      }
    }
  ]
}
```

**Use ADF for:**
- Data movement (copy data between 90+ sources/sinks) — its core strength.
- Orchestrating Databricks notebooks, Spark jobs, SQL Stored Procedures.
- Business users / low-code ETL requirements.
- SAP, Salesforce, Oracle — connectors not easily available in Spark.
- Simple transformations that don't require code.

**ADF Limitations:**
- No native Python/Spark execution environment.
- Wrangling Data Flow (visual transforms) is limited and slow vs Spark.
- Testing and version control requires ARM template management — painful.
- Debugging complex pipelines in GUI is challenging.

### ADF + Databricks Integration (recommended pattern):
```python
# ADF triggers Databricks notebook/job for heavy transforms
# ADF handles orchestration + scheduling + monitoring dashboard

# In ADF pipeline: DatabricksNotebook activity
{
  "name": "RunSparkTransform",
  "type": "DatabricksNotebook",
  "typeProperties": {
    "notebookPath": "/Repos/transforms/orders_silver",
    "baseParameters": {
      "execution_date": "@pipeline().parameters.execution_date"
    }
  },
  "linkedServiceName": { "referenceName": "AzureDatabricksLinkedService" }
}
```

**When to use Databricks directly (without ADF):**
- Complex Python/Spark transforms.
- ML pipeline orchestration (prefer MLflow or Databricks Workflows).
- Delta Live Tables (built-in orchestration).
- When team is Databricks-centric (Databricks Workflows = Airflow equivalent built-in).

**Architecture recommendation:**
- **Simple copy + orchestrate third-party tools → ADF**.
- **Heavy transform + ML + modern lakehouse → Databricks Workflows (or Airflow on Databricks)**.
- **Hybrid → ADF for ingestion/orchestration, Databricks for transforms**.

---

## Q93. Explain Azure Key Vault integration patterns for data platforms.

**Answer:**

**Azure Key Vault** stores secrets, keys, and certificates securely. Data platforms use it to avoid hardcoded credentials.

### Integration Patterns:

**1. Databricks Secret Scope backed by Key Vault:**
```python
# In Databricks notebooks — never hardcode credentials
# Set up secret scope linked to Key Vault (one-time admin task)

# Access secrets in notebook
snowflake_password = dbutils.secrets.get(scope="prod-keyvault", key="snowflake-password")
storage_key = dbutils.secrets.get(scope="prod-keyvault", key="adls-storage-key")

# Use in connection config
spark.conf.set(
    f"fs.azure.account.key.{storage_account}.dfs.core.windows.net",
    storage_key
)
```

**2. Managed Identity (best practice — no secret at all):**
```python
# When Databricks cluster uses Managed Identity → no Key Vault needed
# Azure RBAC controls access directly

from azure.identity import DefaultAzureCredential
from azure.storage.filedatalake import DataLakeServiceClient

# DefaultAzureCredential automatically uses Managed Identity in Azure
credential = DefaultAzureCredential()
service_client = DataLakeServiceClient(
    account_url=f"https://{account_name}.dfs.core.windows.net",
    credential=credential
)
```

**3. Key Vault in Airflow connections:**
```python
# Use Azure Key Vault as Airflow secrets backend
# airflow.cfg
[secrets]
backend = airflow.providers.microsoft.azure.secrets.key_vault.AzureKeyVaultBackend
backend_kwargs = {"connections_prefix": "airflow-connections", "variables_prefix": "airflow-variables", "vault_url": "https://keyvault.vault.azure.net/"}

# Access in DAG — transparently fetched from Key Vault
conn = BaseHook.get_connection("snowflake_prod")  # Reads from Key Vault
```

**4. Key Vault in ADF via Linked Service:**
```json
{
  "name": "AzureKeyVaultLinkedService",
  "properties": {
    "type": "AzureKeyVault",
    "typeProperties": {
      "baseUrl": "https://mykeyvault.vault.azure.net"
    }
  }
}

// In dataset connection string reference:
{
  "password": {
    "type": "AzureKeyVaultSecret",
    "store": { "referenceName": "AzureKeyVaultLinkedService" },
    "secretName": "snowflake-password"
  }
}
```

**Secret rotation strategy:**
```python
# Key Vault versioning allows rotation without pipeline changes
# ADF and Databricks always fetch "latest" version
# Rotate: Create new secret version → Old version stays until explicitly disabled

# Alert on expiry
from azure.keyvault.secrets import SecretClient
client = SecretClient(vault_url="...", credential=DefaultAzureCredential())

secrets = client.list_properties_of_secrets()
for secret in secrets:
    if secret.expires_on < datetime.now(UTC) + timedelta(days=30):
        send_rotation_alert(secret.name, secret.expires_on)
```

---

# PART 22 — GCP DEEP DIVE

---

## Q94. Explain Vertex AI and its role in data engineering pipelines.

**Answer:**

**Vertex AI** is GCP's unified ML platform. For data engineers, the key components are:

### Vertex AI Pipelines (Kubeflow Pipelines on managed infrastructure)
```python
from kfp import dsl
from kfp.v2 import compiler
from google.cloud import aiplatform

@dsl.component(base_image="python:3.10", packages_to_install=["scikit-learn", "pandas", "google-cloud-bigquery"])
def prepare_training_data(
    bq_table: str,
    output_path: dsl.Output[dsl.Dataset]
):
    from google.cloud import bigquery
    import pandas as pd
    
    client = bigquery.Client()
    df = client.query(f"SELECT * FROM {bq_table}").to_dataframe()
    df.to_parquet(output_path.path)

@dsl.component(base_image="python:3.10", packages_to_install=["scikit-learn", "joblib"])
def train_model(
    training_data: dsl.Input[dsl.Dataset],
    model_output: dsl.Output[dsl.Model]
):
    import pandas as pd
    from sklearn.ensemble import GradientBoostingClassifier
    import joblib
    
    df = pd.read_parquet(training_data.path)
    X, y = df.drop("label", axis=1), df["label"]
    model = GradientBoostingClassifier().fit(X, y)
    joblib.dump(model, model_output.path + "/model.joblib")

@dsl.pipeline(name="fraud-detection-pipeline")
def fraud_pipeline(bq_table: str = "analytics.mart.fct_transactions"):
    data_step = prepare_training_data(bq_table=bq_table)
    train_step = train_model(training_data=data_step.outputs["output_path"])

# Compile and run
compiler.Compiler().compile(fraud_pipeline, "fraud_pipeline.json")

aiplatform.init(project="my-project", location="us-central1")
job = aiplatform.PipelineJob(
    display_name="fraud-training-run",
    template_path="fraud_pipeline.json",
    parameter_values={"bq_table": "analytics.mart.fct_transactions"}
)
job.run()
```

### Vertex AI Feature Store:
```python
from google.cloud.aiplatform import featurestore

# Create feature store (online + offline)
fs = featurestore.Featurestore.create(
    featurestore_id="customer_features",
    online_store_fixed_node_count=1  # Online serving nodes
)

# Create entity (like a table in the feature store)
entity = fs.create_entity_type(entity_type_id="customer")

# Create features
entity.create_feature(feature_id="lifetime_value", value_type="DOUBLE")
entity.create_feature(feature_id="churn_risk_score", value_type="DOUBLE")
entity.create_feature(feature_id="preferred_category", value_type="STRING")

# Batch ingest features from BigQuery
entity.batch_create_features(
    entity_id_field="customer_id",
    feature_time_field="feature_timestamp",
    bq_source_uri=f"bq://project.dataset.customer_features"
)

# Online serving (low-latency reads for model inference)
features = entity.read(entity_ids=["cust_123", "cust_456"],
                       feature_ids=["lifetime_value", "churn_risk_score"])
```

**Data Engineer's role in Vertex AI:**
1. Build and maintain **feature pipelines** that compute features from raw data → Feature Store.
2. Ensure **training/serving skew** doesn't exist (same features in training as in production).
3. Manage **data versioning** — which version of data produced which model.
4. Set up **pipeline scheduling** and monitoring via Vertex AI Pipelines.

---

## Q95. Explain Google Cloud Composer (managed Airflow) vs Cloud Workflows vs Dataflow vs Vertex AI Pipelines. When do you pick each for orchestration?

**Answer:**

GCP has multiple orchestration services — choosing correctly requires understanding their purpose:

### Cloud Composer (managed Airflow)
- **Use for:** General-purpose data pipeline orchestration (ETL, dbt runs, BigQuery jobs, Spark on Dataproc).
- **Strengths:** Same Airflow DAGs, rich operator ecosystem, mature.
- **Weaknesses:** Expensive (GKE cluster running 24/7), complex to manage GKE nodes.
- **Target user:** Data engineers orchestrating multi-step data pipelines.

### Cloud Workflows
- **Use for:** Lightweight API orchestration, microservice chaining.
- **Not for:** Heavy data processing.
- **Strengths:** Serverless (pay per step), no infrastructure, YAML/JSON definitions.
- **Target user:** Backend developers orchestrating service calls.

### Dataflow (Apache Beam)
- **Use for:** Large-scale data processing (ETL, streaming), NOT orchestration.
- Dataflow IS the processing engine, not an orchestrator.
- **Orchestrate Dataflow with:** Composer, Vertex AI Pipelines.

### Vertex AI Pipelines
- **Use for:** ML workflow orchestration (training, evaluation, deployment).
- **Strengths:** Artifact tracking, lineage, model registry integration.
- **Not for:** General ETL (though technically possible).
- **Target user:** ML engineers and data scientists.

**Decision matrix:**

| Scenario | Tool |
|----------|------|
| Daily dbt + BigQuery ETL | Cloud Composer |
| Real-time stream processing | Dataflow |
| Model training + evaluation + deployment | Vertex AI Pipelines |
| Simple microservice chaining | Cloud Workflows |
| Batch Spark on Dataproc | Cloud Composer (trigger Dataproc) |

---

# PART 23 — SECURITY & GOVERNANCE

---

## Q96. Explain Zero-Trust security for data platforms. How do you implement it?

**Answer:**

**Zero-Trust** principle: "Never trust, always verify." No user or service is trusted by default, even inside the network perimeter.

### Zero-Trust for Data Platforms:

**1. Identity, not network perimeter:**
```python
# Old model: Trust services on the internal network
# Zero-Trust: Every service authenticates, every request verified

# Workload Identity in GCP
from google.auth import default
credentials, project = default()  # Uses service account / workload identity

# Azure Managed Identity
from azure.identity import DefaultAzureCredential
credential = DefaultAzureCredential()  # No secrets — identity-based
```

**2. Least-privilege access everywhere:**
```sql
-- Snowflake: Functional roles, not person roles
CREATE ROLE analyst_read_only;
GRANT USAGE ON WAREHOUSE reporting_wh TO ROLE analyst_read_only;
GRANT SELECT ON ALL TABLES IN SCHEMA analytics.mart TO ROLE analyst_read_only;
-- Never: GRANT ALL PRIVILEGES ON DATABASE TO ROLE analyst

-- Service accounts: Specific table permissions only
CREATE ROLE etl_pipeline_sa;
GRANT INSERT, UPDATE ON TABLE analytics.silver.orders TO ROLE etl_pipeline_sa;
GRANT SELECT ON TABLE analytics.bronze.raw_orders TO ROLE etl_pipeline_sa;
-- No DROP, DELETE, CREATE permissions
```

**3. Service-to-service mTLS (mutual TLS):**
```python
# FastAPI data ingestion service uses mTLS for service-to-service calls
import ssl

context = ssl.create_default_context(ssl.Purpose.SERVER_AUTH)
context.load_cert_chain(certfile="service.crt", keyfile="service.key")
context.load_verify_locations("ca.crt")
context.verify_mode = ssl.CERT_REQUIRED  # Verify the server's certificate too

# Every internal API call authenticated via certificate
```

**4. Data classification and tagging:**
```sql
-- Snowflake object tags for PII classification
CREATE TAG pii_level ALLOWED_VALUES 'PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED';

ALTER TABLE dim_customers MODIFY COLUMN email SET TAG pii_level = 'CONFIDENTIAL';
ALTER TABLE dim_customers MODIFY COLUMN customer_id SET TAG pii_level = 'INTERNAL';

-- Query tag-based access control
CREATE ROW ACCESS POLICY confidential_filter AS (pii_level_tag STRING)
RETURNS BOOLEAN ->
  CASE pii_level_tag
    WHEN 'CONFIDENTIAL' THEN IS_ROLE_IN_SESSION('PII_ADMIN')
    WHEN 'RESTRICTED' THEN IS_ROLE_IN_SESSION('LEGAL_TEAM')
    ELSE TRUE
  END;
```

**5. Immutable audit trail:**
```sql
-- All data access audited and immutable
-- Snowflake ACCESS_HISTORY
SELECT 
    user_name,
    query_text,
    objects_accessed,
    query_start_time
FROM snowflake.account_usage.access_history
WHERE query_start_time > DATEADD(days, -7, CURRENT_TIMESTAMP())
  AND EXISTS (
    SELECT 1 FROM LATERAL FLATTEN(direct_objects_accessed)
    WHERE value:objectName LIKE '%CUSTOMERS%'
  );
```

---

# PART 24 — ADVANCED OBSERVABILITY

---

## Q97. Design a complete observability stack for a data platform. What metrics, logs, and traces matter?

**Answer:**

### The Three Pillars of Observability:

**1. Metrics (what happened — numbers over time):**

```python
# OpenTelemetry for unified metrics across all services
from opentelemetry import metrics
from opentelemetry.exporter.prometheus import PrometheusMetricReader
from opentelemetry.sdk.metrics import MeterProvider

meter_provider = MeterProvider(metric_readers=[PrometheusMetricReader()])
metrics.set_meter_provider(meter_provider)

meter = metrics.get_meter("data_platform.etl")

# Pipeline metrics
pipeline_duration = meter.create_histogram(
    "pipeline.duration.seconds",
    description="Time to complete pipeline",
    unit="s"
)
records_processed = meter.create_counter(
    "pipeline.records.total",
    description="Total records processed"
)
pipeline_failures = meter.create_counter(
    "pipeline.failures.total",
    description="Total pipeline failures"  
)

# Usage in ETL job
@contextmanager
def track_pipeline(pipeline_name: str):
    start = time.time()
    try:
        yield
        duration = time.time() - start
        pipeline_duration.record(duration, {"pipeline": pipeline_name, "status": "success"})
    except Exception as e:
        pipeline_failures.add(1, {"pipeline": pipeline_name, "error_type": type(e).__name__})
        raise
```

**Key metrics to track:**

| Category | Metrics |
|----------|---------|
| Pipeline health | success_rate, duration_p50/p95/p99, failure_count |
| Data freshness | last_update_timestamp, lag_minutes per table |
| Data volume | records_per_run, bytes_processed, anomaly vs baseline |
| Kafka | consumer_lag, offset_committed_rate, rebalance_count |
| Spark | shuffle_bytes, spill_bytes, task_duration_variance |
| Snowflake | query_duration, credits_used, cache_hit_rate |

**2. Logs (what happened — events with context):**

```python
import structlog

# Structured logging — JSON format for log aggregation
logger = structlog.get_logger().bind(
    service="orders-etl",
    environment="production",
    pipeline_run_id=run_id
)

# Log with context — searchable in Grafana Loki / Splunk / Datadog
logger.info(
    "pipeline_completed",
    pipeline="orders_etl",
    execution_date="2024-06-15",
    records_extracted=1250000,
    records_loaded=1248990,
    duplicates_dropped=1010,
    duration_seconds=187.3,
    output_table="analytics.silver.orders"
)

logger.error(
    "pipeline_failed",
    pipeline="orders_etl",
    stage="load",
    error_type="ConnectionError",
    error_message=str(e),
    retry_attempt=2,
    stack_trace=traceback.format_exc()
)
```

**Log aggregation stack:**
```yaml
# Grafana Loki configuration
# In docker-compose.yml
loki:
  image: grafana/loki:latest
  ports: ["3100:3100"]

promtail:  # Log shipper (like Filebeat for Loki)
  image: grafana/promtail:latest
  volumes:
    - /var/log:/var/log
  config:
    clients:
      - url: http://loki:3100/loki/api/v1/push
```

**3. Traces (how did it happen — request flow across services):**

```python
from opentelemetry import trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import OTLPSpanExporter

tracer_provider = TracerProvider()
tracer_provider.add_span_processor(
    BatchSpanProcessor(OTLPSpanExporter(endpoint="http://tempo:4317"))
)
trace.set_tracer_provider(tracer_provider)

tracer = trace.get_tracer("data-platform.etl")

def run_etl_pipeline(date: str):
    with tracer.start_as_current_span("etl_pipeline", attributes={"date": date}) as span:
        
        with tracer.start_as_current_span("extract"):
            data = extract_from_source(date)
            span.set_attribute("records_extracted", len(data))
        
        with tracer.start_as_current_span("transform"):
            transformed = apply_transforms(data)
        
        with tracer.start_as_current_span("load"):
            load_to_warehouse(transformed)
            span.set_attribute("records_loaded", len(transformed))
```

### Complete Stack (Grafana LGTM):
```
Metrics: OpenTelemetry → Prometheus → Grafana
Logs:    Structured JSON → Promtail → Loki → Grafana
Traces:  OpenTelemetry → Tempo → Grafana
Alerts:  Grafana Alerting → PagerDuty / Slack
```

---

## Q98. What is the SLA/SLO/SLI framework? How do you apply it to data pipelines?

**Answer:**

**SLI (Service Level Indicator):** A metric that measures service performance.
**SLO (Service Level Objective):** A target value for an SLI (internal commitment).
**SLA (Service Level Agreement):** A formal contract with consequences for missing SLOs.

### Data Pipeline SLIs:

**Freshness SLI:** `time since last successful data update for table X`
- SLO: `P95(freshness) < 4 hours`
- Breach alert: `freshness > 6 hours`

**Completeness SLI:** `(records loaded / records expected) × 100%`
- SLO: `completeness >= 99.5% for all fact tables`
- Measured: `(source_count - load_count) / source_count`

**Availability SLI:** `percentage of pipeline runs that succeed`
- SLO: `pipeline_success_rate >= 99%`
- Rolling: calculated over 30-day window

**Latency SLI:** `time from data availability in source to availability in Gold`
- SLO: `P95(end_to_end_latency) < 2 hours`

```python
# Airflow SLA check (built-in)
with DAG(
    'orders_etl',
    sla_miss_callback=sla_miss_handler,
    default_args={
        'sla': timedelta(hours=4)  # Alert if task doesn't complete in 4 hours
    }
):
    ...

def sla_miss_handler(dag, task_list, blocking_task_list, slas, blocking_tis):
    """Called when SLA is breached"""
    message = f"SLA MISSED: {dag.dag_id} tasks: {[t.task_id for t in task_list]}"
    slack_client.send_message(channel="#data-oncall", text=message)
    pagerduty_client.trigger_incident(message)
```

```sql
-- Grafana alert: data freshness SLO breach
-- PromQL query
(time() - max(data_table_last_updated_timestamp{table="fct_orders"})) / 3600 > 4
-- Alert when fct_orders data is more than 4 hours stale
```

**Error budget:**
- SLO = 99% pipeline success.
- Error budget = 1% failures allowed per month.
- 30 days × 24 runs/day × 1% = 7.2 allowed failures per month.
- When budget consumed → freeze non-critical deployments, focus on reliability.

---

# PART 25 — TRICKY INTERVIEW TOPICS

---

## Q99. Explain the "exactly-once" myth in distributed systems. Is it truly achievable?

**Answer:**

"Exactly-once" in distributed systems is theoretically impossible without additional constraints — because a distributed system can't distinguish "message not delivered" from "message delivered but acknowledgment lost."

**The fundamental problem:**
```
Producer → [Network] → Consumer

Producer sends message → timeout (no response)
Was it:
  (a) Message never arrived → Producer must retry (at-least-once)
  (b) Message arrived and processed, but ACK lost → Retry causes duplicate

Without additional state, you can't tell the difference.
```

**Practical exactly-once via idempotency:**

The real solution is **"at-least-once delivery + idempotent processing = effectively exactly-once":**

```python
# Idempotent database write — same message processed twice produces same result
def process_order_event(event: dict):
    with db.begin():
        db.execute("""
            INSERT INTO orders (order_id, amount, status)
            VALUES (:order_id, :amount, :status)
            ON CONFLICT (order_id) DO UPDATE SET
                amount = EXCLUDED.amount,
                status = EXCLUDED.status,
                updated_at = CURRENT_TIMESTAMP
        """, event)
        # This is an upsert — processing twice has same effect as once

# Kafka producer idempotency
producer = Producer({'enable.idempotence': True})
# Broker assigns producer_id + sequence_number per message
# Duplicate retries detected and deduplicated at broker
```

**Kafka transactions — truly exactly-once for Kafka-to-Kafka:**
```
- Read from topic A
- Process
- Write to topic B + commit offset for topic A
ALL atomically — either all happen or none
```

**Key insight for interviews:** "Exactly-once" is achievable as a **semantic guarantee** via:
1. Idempotent producers (Kafka's `enable.idempotence`).
2. Transactional APIs (Kafka transactions, Iceberg MERGE, database upserts).
3. Deduplication at the consumer via natural keys.

The answer is: "True exactly-once delivery is impossible; effective exactly-once processing is achievable with idempotency."

---

## Q100. Explain N+1 query problem and how you detect and fix it in data pipelines.

**Answer:**

The **N+1 problem** occurs when code makes 1 query to get N records, then N additional queries to get related data for each record — O(N) database round trips instead of O(1).

```python
# N+1 problem in data pipeline code
orders = db.query("SELECT order_id, customer_id FROM orders WHERE date = '2024-06-15'")
# → 1 query returns 10,000 orders

enriched = []
for order in orders:
    # → 10,000 queries! One per order
    customer = db.query("SELECT tier FROM customers WHERE id = %s", order['customer_id'])
    enriched.append({**order, "tier": customer['tier']})
```

**Detection:**
- Slow Python ETL code that's much slower than expected.
- Database slow query log shows thousands of identical short queries.
- `EXPLAIN` shows many tiny executions of the same query pattern.
- APM tracing shows 10,000+ DB spans for a single pipeline run.

**Fix 1 — Batch Query (most common):**
```python
orders = db.query("SELECT order_id, customer_id FROM orders WHERE date = '2024-06-15'")

# Collect all customer_ids needed
customer_ids = list({o['customer_id'] for o in orders})

# One query to fetch all
customers = {
    c['id']: c 
    for c in db.query("SELECT id, tier FROM customers WHERE id = ANY(%s)", [customer_ids])
}

# Enrich in memory
enriched = [{**o, "tier": customers.get(o['customer_id'], {}).get('tier')} for o in orders]
```

**Fix 2 — JOIN (best for SQL-native pipelines):**
```sql
-- Eliminate N+1 completely with a JOIN
SELECT 
    o.order_id,
    o.customer_id,
    c.tier
FROM orders o
LEFT JOIN customers c ON o.customer_id = c.id
WHERE o.order_date = '2024-06-15'
```

**Fix 3 — DataLoader pattern (for GraphQL / API contexts):**
```python
# Batch multiple requests into a single query using aiodataloader
from aiodataloader import DataLoader

class CustomerLoader(DataLoader):
    async def batch_load_fn(self, customer_ids: list) -> list:
        customers = await db.fetch("SELECT id, tier FROM customers WHERE id = ANY($1)", customer_ids)
        lookup = {c['id']: c for c in customers}
        return [lookup.get(cid) for cid in customer_ids]  # Preserve order

customer_loader = CustomerLoader()
# Multiple individual requests → batched into one query
tier = await customer_loader.load(order['customer_id'])
```

**In Spark — N+1 appears as:**
```python
# Anti-pattern: UDF that queries a DB per row
@udf(StringType())
def get_customer_tier(customer_id: str) -> str:
    return db.query("SELECT tier FROM customers WHERE id = %s", customer_id)
    # Called for EVERY row in the DataFrame → catastrophic

# Fix: Join instead
customers_df = spark.read.table("dim_customers")
enriched = orders_df.join(customers_df, "customer_id", "left")
```

---

## Q101. Explain change data capture (CDC) patterns. What are the trade-offs between WAL-based and trigger-based CDC?

**Answer:**

CDC captures every INSERT, UPDATE, DELETE on source tables and streams them as events.

### 1. Log-Based CDC (WAL-Based) — Production Standard
```
PostgreSQL WAL (Write-Ahead Log) → Debezium connector → Kafka

Every DML writes to WAL for crash recovery
Debezium reads WAL as a "virtual replica"
```

**Advantages:**
- **Zero impact on source database** — reads from replication slot, no triggers or shadow tables.
- **Captures all changes** including bulk `UPDATE` statements.
- **Ordered and consistent** — WAL is the definitive source of truth.
- **Complete row image** — before and after values for each change.

**Disadvantages:**
- Requires DBA access to create replication slots.
- Replication slot must be consumed promptly — lag causes WAL accumulation (disk fill risk).
- Requires sufficient `wal_level = logical` in PostgreSQL.

**Debezium PostgreSQL setup:**
```sql
-- PostgreSQL prerequisites
ALTER SYSTEM SET wal_level = logical;
SELECT pg_reload_conf();
ALTER ROLE debezium_user REPLICATION LOGIN;

-- Create publication for specific tables
CREATE PUBLICATION debezium_pub 
FOR TABLE orders, customers, products;
```

### 2. Trigger-Based CDC
```sql
-- Shadow table
CREATE TABLE orders_cdc (
    change_id BIGSERIAL,
    operation CHAR(1),  -- I/U/D
    changed_at TIMESTAMP DEFAULT NOW(),
    LIKE orders  -- Same columns as source
);

CREATE OR REPLACE FUNCTION capture_orders_changes()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO orders_cdc SELECT 'I', NOW(), NEW.*;
    ELSIF TG_OP = 'UPDATE' THEN
        INSERT INTO orders_cdc SELECT 'U', NOW(), NEW.*;
    ELSIF TG_OP = 'DELETE' THEN
        INSERT INTO orders_cdc SELECT 'D', NOW(), OLD.*;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER orders_cdc_trigger
AFTER INSERT OR UPDATE OR DELETE ON orders
FOR EACH ROW EXECUTE FUNCTION capture_orders_changes();
```

**Advantages:**
- Simpler setup — no special database permissions.
- Works on databases without WAL access (MySQL 5.6, some managed DBs).

**Disadvantages:**
- **Performance overhead** — every DML triggers extra INSERT into shadow table.
- **Misses bulk operations** — `UPDATE orders SET status='archived'` fires trigger N times (slow) or may be skipped in `statement-level` triggers.
- **Table locks** — trigger contention can cause latency on the source table.

### 3. Timestamp-Based CDC (Polling)
```sql
-- ETL query: Pull all records modified since last run
SELECT * FROM orders 
WHERE updated_at > :last_run_timestamp
ORDER BY updated_at;
```

**Advantages:** Simplest implementation, no database-level requirements.
**Disadvantages:** Misses DELETES entirely (deleted rows don't have an updated_at), clock skew can miss records, polling interval creates latency.

**Production recommendation:** WAL-based CDC (Debezium) for PostgreSQL/MySQL. Only use trigger-based if WAL access is unavailable, and timestamp-based only for append-only tables where deletes don't matter.

---

## Q102. Describe how you would approach migrating a legacy on-premise data warehouse to a cloud lakehouse.

**Answer:**

A lakehouse migration is a months-long project requiring careful phasing:

### Phase 1 — Assessment & Planning (2-4 weeks)
```python
# Inventory all sources
inventory = {
    "tables": get_all_tables(),           # Count, size, update frequency
    "reports": catalog_bi_reports(),       # Dependency mapping (which reports use which tables)
    "jobs": list_etl_jobs(),              # Batch jobs, their schedules, sources, targets
    "users": audit_user_access_patterns() # Who queries what
}

# Prioritize migration waves:
# Wave 1: Non-critical, low-complexity tables
# Wave 2: Core fact tables (with parallel run)
# Wave 3: Critical tables (post-validation)
```

### Phase 2 — Foundation Setup (2-3 weeks)
```bash
# Terraform: Cloud infrastructure
terraform apply -target=module.storage    # ADLS Gen2 / S3 / GCS
terraform apply -target=module.compute    # Databricks / Snowflake workspace
terraform apply -target=module.networking # Private endpoints, VNet

# Establish: Unity Catalog, role hierarchy, data zones (bronze/silver/gold)
```

### Phase 3 — Parallel Run (4-8 weeks per wave)
```
Legacy DW ────────────────────────────────→ Legacy Consumers (kept alive)
     ↓ (dual-write via CDC + ETL copy)
Cloud Lakehouse ──→ Validation ──→ Cloud Consumers (shadow testing)
```

```python
# Reconciliation check (run nightly during parallel run)
def validate_migration(table_name: str, date: str) -> bool:
    legacy_count = legacy_db.query(f"SELECT COUNT(*) FROM {table_name} WHERE date = '{date}'")
    cloud_count = cloud_db.query(f"SELECT COUNT(*) FROM {table_name} WHERE date = '{date}'")
    legacy_sum = legacy_db.query(f"SELECT SUM(amount) FROM {table_name} WHERE date = '{date}'")
    cloud_sum = cloud_db.query(f"SELECT SUM(amount) FROM {table_name} WHERE date = '{date}'")
    
    count_match = abs(legacy_count - cloud_count) / legacy_count < 0.001  # < 0.1% difference
    sum_match = abs(legacy_sum - cloud_sum) / legacy_sum < 0.001
    
    return count_match and sum_match
```

### Phase 4 — Cutover
```
1. Final sync: legacy → cloud (catch up remaining delta)
2. Freeze legacy writes
3. Final reconciliation check
4. Switch BI tool connections to cloud endpoint
5. Validate dashboards/reports
6. Legacy marked read-only (not decommissioned — fallback for 30 days)
```

### Common Pitfalls:
1. **Migrating technical debt:** Don't just copy old stored procedures to the new platform — this is the chance to modernize with dbt.
2. **Underestimating data quality issues:** Legacy data often has inconsistencies that the old pipeline "worked around." Surface these early.
3. **User adoption:** Move the BI tool connection string, not just the data. Users must see their familiar dashboards work.
4. **Clock synchronization during cutover:** A 5-minute CDC lag can result in missing data during cutover if not handled.
5. **Not having a rollback plan:** Maintain legacy system in read mode for at least 30 days post-cutover.

---

# PART 26 — HR / LEADERSHIP BEHAVIORAL QUESTIONS

---

## Q103. Tell me about a time you made a technical decision others disagreed with. How did you handle it?

**Framework:**

Structure using: **Situation → Disagreement → Resolution Process → Outcome → Retrospective**

**Key elements interviewers look for:**
- Did you listen genuinely to opposing views?
- Did you bring data/evidence to support your position?
- Were you willing to change your mind when presented with better evidence?
- Did you know when to disagree-and-commit once a decision was made?

**Example answer structure:**
"We were evaluating Kafka vs Event Hubs for our streaming platform. I advocated for Kafka (Confluent) citing the richer ecosystem and our team's existing expertise. Two senior engineers preferred Event Hubs for the managed experience and Azure integration.

I proposed a structured evaluation: we ran a proof-of-concept comparing both on our actual use case (10K events/sec, Schema Registry, exactly-once to ADLS). We measured setup time, operational overhead, performance, and 3-year TCO.

The POC revealed that Event Hubs' managed experience would save ~40% engineering overhead vs Confluent, and the Kafka protocol compatibility meant our existing tools worked. I updated my recommendation to Event Hubs based on the evidence — the original concerns about ecosystem were valid, but the TCO data changed the calculus.

Retrospectively, the structured POC approach was the right call. I learned to separate 'personal preference' from 'evidence-based recommendation.'"

---

## Q104. How do you approach knowledge transfer and documentation in a data platform team?

**Answer — Key practices:**

**1. Architecture Decision Records (ADRs):**
```markdown
# ADR-007: Choosing Apache Iceberg over Delta Lake for the Lakehouse Layer

## Status: Accepted (2024-06-15)

## Context
We need an open table format for our multi-engine lakehouse.
Our workloads include Spark, Flink, and Trino.

## Decision
Use Apache Iceberg rather than Delta Lake.

## Rationale
- Multi-engine support: Iceberg has first-class Flink and Trino support.
- Delta Lake's advanced features (Liquid Clustering, CDF) require Databricks.
- Iceberg's REST catalog is engine-agnostic; Delta requires HMS or Unity Catalog.

## Consequences
- Team learns Iceberg's metadata model and maintenance procedures.
- Cannot use Delta Lake-specific features (CDF, VACUUM).
- Benefits: true multi-engine portability, Nessie catalog for Git-like branching.

## Alternatives Considered
Delta Lake: Rejected due to Databricks dependency for advanced features.
Hudi: Rejected due to lower adoption and tooling maturity.
```

**2. Runbooks for every production system:**
```markdown
# Runbook: Kafka Consumer Lag Alert

## When this fires
Consumer lag on topic `orders` exceeds 100,000 messages.

## Immediate diagnosis (< 5 minutes)
1. Check consumer group status: `kafka-consumer-groups.sh --describe --group orders-consumer`
2. Check consumer pod logs: `kubectl logs -n data-platform -l app=orders-consumer --tail=100`
3. Check broker health: Grafana → Kafka Overview dashboard

## Common causes and fixes
1. **Consumer pod crashed**: `kubectl rollout restart deployment orders-consumer`
2. **Processing bottleneck**: Scale up consumer replicas: `kubectl scale deployment orders-consumer --replicas=6`
3. **Large message batch**: Check message sizes in Kafka UI, increase `max.poll.records`

## Escalation
If lag is still growing after 30 minutes: PagerDuty → Platform Engineering
```

**3. Living documentation in code:**
```python
def transform_orders(df: DataFrame) -> DataFrame:
    """
    Transforms raw order data from Bronze to Silver layer.
    
    Business rules applied:
    - Orders with NULL order_id are dropped (source system bug, < 0.001% of rows)
    - Status is lowercased for consistency (source sends mixed case)
    - Amounts are cast to DECIMAL(10,2) — source sends FLOAT which causes rounding issues
    - Duplicates are deduplicated by (order_id, updated_at DESC) — source CDC sends duplicates on replication lag
    
    Args:
        df: Bronze orders DataFrame with schema from stg_raw_orders
    
    Returns:
        DataFrame conforming to silver_orders contract v2.1
    
    See: contracts/silver_orders_v2.yml for full data contract
    """
```

---

## FINAL CHEAT SHEET — 50 CONCEPTS IN ONE LINE EACH

| # | Concept | One-line answer |
|---|---------|----------------|
| 1 | MVCC | Multiple row versions; readers never block writers |
| 2 | B-Tree | Self-balancing tree; read-optimized; used by PostgreSQL/MySQL |
| 3 | LSM Tree | Sequential write log + compaction; write-optimized; used by Cassandra |
| 4 | CAP Theorem | Distributed systems can guarantee only 2 of: Consistency, Availability, Partition Tolerance |
| 5 | Kafka partition | Append-only ordered log; parallelism unit; one consumer per partition per group |
| 6 | ISR | In-Sync Replicas; acks=all waits for all ISR to confirm write |
| 7 | Log compaction | Retain only latest value per key; enables infinite changelog |
| 8 | Spark DAG | Graph of transformations; narrow (no shuffle) vs wide (shuffle = new stage) |
| 9 | Broadcast join | Small table distributed to all executors; no shuffle of large table |
| 10 | Sort Merge Join | Both sides sorted and merged; standard for large-large joins |
| 11 | AQE | Adaptive Query Execution; re-optimizes plan after each stage using runtime stats |
| 12 | Data skew | One key has disproportionate data → straggler tasks; fix with salting |
| 13 | repartition | Full shuffle; even distribution; can increase or decrease partitions |
| 14 | coalesce | No shuffle; merge adjacent partitions; can only decrease |
| 15 | Watermark | Maximum acceptable lateness for streaming data; controls state cleanup |
| 16 | Iceberg metadata | Catalog → Metadata → Manifest list → Manifest → Data files (JSON pointers) |
| 17 | Iceberg hidden partitioning | Partition transforms transparent to users; no partition columns exposed |
| 18 | Delta transaction log | `_delta_log/` JSON files; each commit = new file; provides ACID |
| 19 | Delta CDF | Change Data Feed; tracks INSERT/UPDATE_PRE/UPDATE_POST/DELETE per row |
| 20 | Snowflake micro-partition | 50-500MB compressed columnar files; min/max metadata enables pruning |
| 21 | Snowflake result cache | 24h exact query cache; shared across users; invalidated by DML |
| 22 | Snowflake Dynamic Tables | Auto-refreshing materialized views; compute incremental changes |
| 23 | dbt ref() | Creates dependency graph; resolves correct schema per target |
| 24 | dbt incremental | Append/merge only new rows; `is_incremental()` gates the WHERE clause |
| 25 | dbt snapshot | SCD Type 2 via dbt; adds valid_from/valid_to/is_current columns |
| 26 | Airflow XCom | Cross-task communication; stored in metadata DB; avoid for large data |
| 27 | Airflow idempotency | DELETE+INSERT or UPSERT; same logical date always produces same result |
| 28 | Airflow defer | Task hands control to Triggerer; releases worker slot during wait |
| 29 | FastAPI ASGI | Async server; single thread handles thousands concurrent I/O requests |
| 30 | FastAPI Depends | Dependency injection; auto-resolved function parameters per request |
| 31 | Pydantic | Data validation via type annotations; automatic 422 on invalid requests |
| 32 | Python GIL | Only one thread runs Python bytecode at a time; I/O releases it |
| 33 | Generator | Lazy evaluation; yields values one at a time; constant memory for any size |
| 34 | pandas UDF | Vectorized Python UDF using Arrow; 10-50x faster than row-by-row UDF |
| 35 | Consistent hashing | Nodes on a ring; minimal data movement when adding/removing nodes |
| 36 | Cassandra LSM | Writes to MemTable → SSTables; high write throughput via sequential I/O |
| 37 | Cassandra partition key | Determines which node stores data; query MUST include it |
| 38 | BigQuery Dremel | Columnar tree-based MPP; leaf nodes scan Colossus; mixers aggregate |
| 39 | BigQuery slots | 1 CPU thread of computation; on-demand auto-allocates; capacity = reservations |
| 40 | ADLS HNS | Hierarchical namespace; atomic directory rename; POSIX ACLs |
| 41 | Pub/Sub vs Kafka | Pub/Sub = serverless, no offset control; Kafka = full replay, compaction, EOS |
| 42 | Terraform remote state | S3/GCS backend with locking; never local state in team environments |
| 43 | Data contract | Formal versioned schema agreement between producer and consumers |
| 44 | Great Expectations | Data quality framework; expectations = assertions; docs = quality reports |
| 45 | Unity Catalog | Databricks account-level governance; 3-level namespace; column masking/row filter |
| 46 | Zero-Trust | Never trust, always verify; identity-based access; no implicit network trust |
| 47 | SLO/SLI/SLA | SLI=metric, SLO=target, SLA=contract; error budget = 1 - SLO |
| 48 | N+1 problem | 1 query → N records → N more queries; fix with JOIN or batch query |
| 49 | WAL-based CDC | Read PostgreSQL WAL via replication slot; zero source DB impact; captures all changes |
| 50 | Exactly-once | Not truly deliverable; achieved via idempotent writes + at-least-once delivery |

---

*End of Complete Interview Preparation Guide — Version 2026.1*
*Total: 102+ deep Q&A + system design scenarios + behavioral frameworks*
*Topics: SQL · NoSQL · Snowflake · Python · PySpark · Kafka · Iceberg · Delta Lake · Airflow · dbt · Azure · GCP · Databricks · FastAPI · CI/CD · Security · Observability · System Design*
