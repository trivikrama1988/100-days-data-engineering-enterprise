---
title: "Replication Models & High Availability"
phase: "phase-01-linux-databases-modeling"
day: 8
difficulty: "advanced"
estimated_hours: 8
tags: [replication, ha, logical-replication, physical-replication, postgresql, mysql]
---

# Architecture: Replication for HA and Read Scalability

Replication copies data from a primary to one or more replicas. Two main forms: **physical** (block‑level) and **logical** (row‑based).

## 1. Physical (Binary) Replication

The replica applies the exact WAL records from the primary. It is byte‑identical.

**Examples**: PostgreSQL streaming replication, MySQL with binary log (statement‑based).

**Advantages**:
- Low overhead, exactly identical data.
- Can be used for failover.

**Disadvantages**:
- Requires same database version and OS.
- Cannot replicate only part of the database.

```mermaid
sequenceDiagram
    Primary->>Primary: Write WAL
    Primary->>Replica: Stream WAL
    Replica->>Replica: Apply WAL (recovery)
```

## 2. Logical Replication

The primary decodes WAL into logical changes (INSERT, UPDATE, DELETE) and sends them. The replica applies as SQL or native operations.

**Examples**: PostgreSQL logical replication (publish/subscribe), MySQL binlog with row format, Debezium.

**Advantages**:
- Can replicate between different major versions.
- Can filter tables, do transformations.
- Allows active‑active with conflict resolution.

**Disadvantages**:
- Higher overhead.
- No DDL replication automatically.

## 3. Synchronous vs Asynchronous

- **Asynchronous**: Primary commits without waiting for replica. Fast but may lose data on primary crash.
- **Synchronous**: Primary waits for replica to confirm. Durable but increases latency.
- **Quorum‑based**: Wait for `N` of `M` replicas.

PostgreSQL: `synchronous_commit = remote_write`, `on`, `remote_apply`.

## 4. Failover and Promotion

When primary fails, a replica can be promoted to primary. This may involve:
- Manual (using `pg_promote` or `failover`).
- Automatic (using Patroni, Corosync, or cloud managed services).

## 5. Multi‑Region Replication

Geographically separated replicas introduce latency. Use **asynchronous** with lag monitoring. For active‑active, use logical replication with conflict resolution (e.g., Aurora multi‑master, CockroachDB).

## 6. Replication Lag

The time between a commit on primary and its appearance on replica.

**Causes**:
- Slow network.
- Heavy write load on primary.
- Long running transactions on replica blocking apply.

Monitor with `pg_stat_replication` (PostgreSQL) or `SHOW SLAVE STATUS` (MySQL).