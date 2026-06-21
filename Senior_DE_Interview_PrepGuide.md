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
```mermaid
flowchart TD
    %% Styling for better visual distinction
    classDef indexNode fill:#e1f5fe,stroke:#0288d1,stroke-width:2px,color:#000;
    classDef dataNode fill:#c8e6c9,stroke:#388e3c,stroke-width:2px,color:#000;
    classDef lookup fill:none,stroke:#d32f2f,stroke-width:2px,stroke-dasharray: 5 5;

    subgraph "Non-Clustered Index (Secondary Index on 'Name')"
        direction TB
        NC_Root["Root Node ('M')"]:::indexNode --> NC_Int1["Intermediate ('A'-'L')"]:::indexNode
        NC_Root --> NC_Int2["Intermediate ('M'-'Z')"]:::indexNode
        
        NC_Int1 --> NC_Leaf1["Leaf: 'Alice' | PK: 10"]:::indexNode
        NC_Int1 --> NC_Leaf2["Leaf: 'Bob' | PK: 25"]:::indexNode
        NC_Int2 --> NC_Leaf3["Leaf: 'Charlie' | PK: 75"]:::indexNode
    end

    subgraph "Clustered Index (Primary Key on 'ID')"
        direction TB
        C_Root["Root Node (ID 50)"]:::indexNode --> C_Int1["Intermediate (ID 1-49)"]:::indexNode
        C_Root --> C_Int2["Intermediate (ID 50-100)"]:::indexNode
        
        C_Int1 --> C_Leaf1[("Data Row\nID: 10 | Name: Alice | Age: 28")]:::dataNode
        C_Int1 --> C_Leaf2[("Data Row\nID: 25 | Name: Bob | Age: 34")]:::dataNode
        C_Int2 --> C_Leaf3[("Data Row\nID: 75 | Name: Charlie | Age: 42")]:::dataNode
    end

    %% Key Lookups (The penalty of a secondary index)
    NC_Leaf1 -. "Key Lookup (Searches PK 10)" .-> C_Root
    NC_Leaf2 -. "Key Lookup (Searches PK 25)" .-> C_Root
    NC_Leaf3 -. "Key Lookup (Searches PK 75)" .-> C_Root

```







| Scenario | Recommendation |
|----------|---------------|
| Column used in range queries (date ranges, sequential IDs) | Clustered index — avoids page jumps during range scans |
| Columns frequently used in `WHERE`, `JOIN`, `ORDER BY` | Non-clustered |
| Covering a specific query without a table lookup | Covering non-clustered index (include all referenced columns) |
| Frequently updated columns | Avoid clustering — updates require physical row movement |


| Feature | Clustered Index | Non-Clustered Index |
| :--- | :--- | :--- |
| **Storage** | Determines physical row order on disk. Leaf nodes *are* the data. | Separate structure. Leaf nodes contain indexed value + row locator (PK). |
| **Limit per Table** | Exactly One (1) | Multiple (often up to 999) |
| **Best Used For** | Range queries (`BETWEEN`), Sequential lookups. | Exact matches (`WHERE`), `JOIN`s, `ORDER BY`. |
| **Update Penalty** | High (if the indexed value changes, the physical row must move). | Lower (updates only affect the index structure, not physical row order). |
| **Lookup Speed** | Fastest (1 step). | Slower (2 steps: Index lookup + Key lookup to Clustered Index). |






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
