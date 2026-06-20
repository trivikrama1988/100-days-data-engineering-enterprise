---
title: "NoSQL Architectures – Wide‑Column & Document"
phase: "phase-01-linux-databases-modeling"
day: 10
difficulty: "advanced"
estimated_hours: 8
tags: [cassandra, mongodb, lsm, dynamo, sharding, consistency]
---

# Day 10: NoSQL Architectures (Cassandra & MongoDB)

Relational databases hit scaling walls at petabyte scale or when handling billions of writes per day. NoSQL systems trade ACID transactions (mostly) for **horizontal scalability** and **availability**. This module provides a Staff‑level understanding of two major NoSQL families: **wide‑column** (Cassandra) and **document** (MongoDB). You will dissect their storage engines, consistency models, data distribution strategies, and production failure modes.

By the end of this day, you will be able to design schemas for high‑throughput write workloads, tune consistency levels, and choose the right NoSQL database based on access patterns.

---

## 1. Why NoSQL? The Limits of RDBMS

Traditional relational databases (PostgreSQL, MySQL, Oracle) are designed for **vertical scaling**: adding more CPU, RAM, or faster disks to a single server. This approach hits physical and economic ceilings:

- **Cost**: A machine with 100 cores and 10TB RAM is astronomically expensive.
- **Hardware limits**: No single server can handle millions of writes per second or store petabytes of data.
- **Network bottlenecks**: Even with a super‑server, the network card becomes the limit.

NoSQL systems embrace **horizontal scaling**: distributing data across hundreds or thousands of commodity servers. However, they give up some consistency guarantees (CAP theorem) and join capabilities.

## 2. The CAP Theorem

Eric Brewer’s CAP theorem states that a distributed data system can provide only two of three guarantees:

- **Consistency**: Every read receives the most recent write (linearizability).
- **Availability**: Every request receives a non‑error response (without guarantee of freshness).
- **Partition Tolerance**: The system continues to operate despite network partitions (lost messages between nodes).

In practice, network partitions are inevitable. So you must choose between **CP** (consistent, but may become unavailable) and **AP** (available, but may return stale data).

- **Cassandra** = AP (tunable to CP with `ALL` consistency)
- **MongoDB** = CP (with majority reads/writes) but can be tuned for availability.

## 3. Cassandra: Wide‑Column LSM Store

Cassandra, originally from Facebook, is a **wide‑column** database inspired by Amazon’s Dynamo paper and Google’s Bigtable. It is designed for **high write throughput** and **linear scalability** with no single point of failure.

### 3.1 Data Model (CQL)

- **Keyspace** → like a database, defines replication strategy.
- **Table** → contains rows.
- **Rows** → identified by a **partition key** (mandatory) plus optional **clustering columns** (sort order within partition). Rows can have different sets of columns (sparse).

Example: storing IoT sensor readings

```sql
CREATE KEYSPACE iot WITH REPLICATION = {
    'class': 'NetworkTopologyStrategy',
    'datacenter1': 3
};

CREATE TABLE sensor_data (
    sensor_id UUID,
    timestamp TIMESTAMP,
    value DOUBLE,
    PRIMARY KEY (sensor_id, timestamp)
) WITH CLUSTERING ORDER BY (timestamp DESC);
```

- **Partition key** = `sensor_id` – all readings for a sensor live on the same node(s).
- **Clustering column** = `timestamp` – rows are sorted newest first, enabling efficient range queries within a partition.

### 3.2 Storage Engine: Log‑Structured Merge (LSM) Tree

Cassandra’s write path:

1. **Append to CommitLog** (sequential write on disk) – ensures durability if node crashes.
2. **Write to in‑memory MemTable** (sorted structure, similar to a balanced tree).
3. When MemTable exceeds a threshold (default 128MB), it is **flushed** to disk as an immutable **SSTable** (Sorted String Table).
4. **Compaction** runs in the background: merges multiple SSTables, discards obsolete data and **tombstones** (deleted records).

```mermaid
sequenceDiagram
    Client->>Cassandra: Write(sensor_id, ts, value)
    Cassandra->>CommitLog: Append (durable)
    Cassandra->>MemTable: Insert into sorted in‑memory
    Note over MemTable: MemTable fills up
    MemTable->>Disk: Flush as SSTable
    Disk->>Compaction: Merge multiple SSTables
```

**Why LSM is great for writes**:
- Writes are sequential disk operations (very fast on HDD and SSD).
- No in‑place updates – no read‑modify‑write penalty.

**Why LSM can be problematic**:
- **Read amplification**: A read may need to check MemTable and multiple SSTables (Bloom filters and partition indexes help).
- **Write amplification**: The same key may be written many times across SSTables before compaction; typical ratio 10‑30x.

### 3.3 Consistency Levels (Tunable)

Cassandra lets you choose consistency per operation (AP to CP).

| Consistency | Meaning | Availability | Stale reads possible? |
|-------------|---------|--------------|----------------------|
| `ONE` | Wait for 1 replica | Highest | Yes |
| `QUORUM` | Majority of replicas (RF/2 + 1) | Balanced | No (with correct quorum) |
| `ALL` | All replicas must ack | Lowest | No |
| `LOCAL_QUORUM` | Majority within datacenter | For multi‑DC | No (within DC) |

Example:

```sql
SELECT * FROM sensor_data WHERE sensor_id = 123 USING CONSISTENCY QUORUM;
```

### 3.4 Partitioning & Virtual Nodes

- **Consistent hashing** assigns a token range to each node.
- **Virtual nodes** (vnodes) – each physical node owns many small token ranges (default 256). This makes rebalancing faster when adding/removing nodes.

### 3.5 Anti‑Patterns

- **Secondary indexes** on high‑cardinality columns (causes huge read latencies – the coordinator must query all nodes).
- **Range queries across partitions** (e.g., `WHERE timestamp > X` without partition key) – forces a full scatter‑gather, very slow. Use Spark or Elasticsearch instead.
- **Large partitions** (over 100MB) cause compaction and read problems. If a sensor sends billions of readings, split further (e.g., `(sensor_id, year_month)`).

### 3.6 Production Failure: Tombstone Overload

When you delete rows, Cassandra writes a **tombstone**. Until compaction, those tombstones are scanned, hurting read performance. High delete throughput can cause tombstone **scans that timeout**.

**Solution**: Use TTL (time‑to‑live) instead of explicit deletes, or tune compaction to tombstone threshold.

```sql
CREATE TABLE sensor_data WITH default_time_to_live = 86400; -- auto‑delete after 1 day
```

## 4. MongoDB: Document Store with B‑Tree

MongoDB stores **documents** (JSON‑like BSON) in **collections**. It is ideal for semi‑structured data, rapid iteration, and embedded relationships.

### 4.1 Data Model

```javascript
db.users.insertOne({
    name: "Alice",
    email: "alice@example.com",
    addresses: [
        { type: "home", street: "123 Main St" },
        { type: "work", street: "456 Market St" }
    ]
});
```

Documents can have varying fields – no fixed schema. Arrays, nested objects are native.

### 4.2 Storage Engine: WiredTiger

Default engine (since MongoDB 3.2) uses:

- **B‑tree** on disk with **prefix compression** and **block compression** (snappy, zstd, zlib).
- **MVCC** (snapshot isolation) – readers do not block writers.
- **Row‑level locking** (no global lock).
- **Journal** (WAL) for crash recovery – writes to journal every 50ms by default.

**Write path**:
1. Write to journal (fsync every 50ms or per‑commit).
2. Update in‑memory B‑tree.
3. Background thread flushes to disk (checkpoint every 60s).

### 4.3 Indexes

- **Single field**: `db.products.createIndex({ "price": 1 })`
- **Compound**: `db.products.createIndex({ "category": 1, "price": -1 })`
- **Multikey** (for array fields): `db.products.createIndex({ "tags": 1 })`
- **Geospatial**: `db.places.createIndex({ "location": "2dsphere" })`
- **Text**: `db.articles.createIndex({ "content": "text" })`

**Covered query** – if all requested fields are in the index (and `_id` is excluded), MongoDB never touches the document, only the index.

### 4.4 Sharding (Horizontal Scaling)

- **Shard key**: A field or compound field that determines data distribution.
- **Chunks**: Contiguous ranges of shard key values (default 64MB).
- **Balancer**: Moves chunks between shards to keep distribution even.

Choosing a shard key is critical:

- **High cardinality** – many distinct values (e.g., `user_id`, not `continent`).
- **Good distribution** – avoid hot spots (e.g., a monotonically increasing timestamp will write all new data to the same chunk, causing a hot spot).
- **Query isolation** – queries that include the shard key are routed to a single shard; others scatter to all shards.

**Example**: For an orders collection, `{ "customer_id": "hashed" }` provides even distribution but range queries on `order_date` cannot be isolated.

### 4.5 Replica Sets (High Availability)

- One **primary** (accepts writes).
- One or more **secondaries** (replicate via oplog – a capped collection).
- **Automatic failover** (election) if primary fails (takes ~10‑30 seconds).

**Read preferences**:

- `primary` (default) – read from primary, strong consistency.
- `secondary` – read from secondary, may be stale.
- `nearest` – read from lowest latency node.

### 4.6 Production Failure: Large Sorted Results

If you query `db.orders.find({}).sort({date: -1})` without an index on `date`, MongoDB loads all results into memory, then sorts. This can exceed the `allowDiskUse` limit (default 100MB) and crash.

**Solution**: Create index `{ date: -1 }`. Or set `allowDiskUse: true` for aggregation pipelines.

## 5. NoSQL vs RDBMS: Decision Guide

| Feature | RDBMS (PostgreSQL) | Cassandra | MongoDB |
|---------|--------------------|-----------|---------|
| Write throughput | Limited by B‑tree writes | Linear scale (LSM) | Good, but B‑tree bottleneck |
| Query flexibility | SQL, joins, functions | CQL (restricted) | Rich JSON + aggregation |
| ACID | Yes (cross‑row) | Row‑level with lightweight transactions (slow) | Document‑level (4.0+), cross‑doc with transactions (4.2+) |
| Schema | Rigid | Flexible (sparse) | Flexible |
| Secondary indexes | Powerful | Limited (avoid) | Rich |
| Use case | OLTP, financial, complex joins | High‑write telemetry, inbox, time‑series | Content management, catalog, logs |

## 6. Labs

### Lab 1: Cassandra – Design a Messaging Schema

- Goal: Store user inbox with messages sorted by time.
- Schema: `messages (user_id, ts, from, body)`.
- Query: `SELECT * FROM messages WHERE user_id = ? ORDER BY ts DESC`.

### Lab 2: Cassandra – Write Amplification Measurement

- Insert 1M rows, delete 500k random, then check SSTable count and size before and after compaction.

### Lab 3: MongoDB – Index Usage Analysis

- Load a sample collection (e.g., `restaurants`). Run a query filtering by `borough` and sorting by `cuisine`. Use `explain("executionStats")` to see if index is used.

### Lab 4: MongoDB – Shard Key Selection

- Create a sharded cluster (using Docker Compose). Insert data with different shard keys and monitor chunk distribution (`sh.status()`).

## 7. Architectural Assessment

1. You need to store 5 years of IoT sensor readings (100,000 sensors, each reporting every minute). Design a Cassandra table. Show partition key and clustering order. How would you handle data expiration (TTL)? What risks come with large partitions?

2. An e‑commerce catalogue has 50M products, and queries filter by category, price range, and free shipping. Design MongoDB indexes and shard key. Justify your choices.

3. Compare the write amplification of Cassandra (LSM) vs InnoDB (B‑tree) for a random UUID insert workload. Which would be higher? Why might you still choose Cassandra?

4. In a MongoDB replica set, you notice that reads are occasionally returning stale data even though you are using `primary` read preference. What could cause this? How would you guarantee linearizability?


*End of Day 10. NoSQL is not a single solution – understand the physics of LSM vs B‑tree, consistency trade‑offs, and data modelling constraints before selecting.*