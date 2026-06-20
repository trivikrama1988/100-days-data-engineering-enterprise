---
title: "Replication Models & High Availability"
phase: "phase-01-linux-databases-modeling"
day: 8
difficulty: "advanced"
estimated_hours: 8
tags: [replication, ha, logical-replication, physical-replication, postgresql, mysql]
---

# Day 8: Replication Models & High Availability

Replication is the foundation of high availability, read scaling, and disaster recovery. This module explores the two main replication paradigms – **physical** (binary log) and **logical** (row‑based) – and their trade‑offs in durability, lag, and failover.

## 1. Physical (Binary) Replication

The replica applies the exact WAL records from the primary. It is byte‑identical.

**Examples**: PostgreSQL streaming replication, MySQL with binary log (statement‑based).

**Advantages**:
- Low overhead, exactly identical data.
- Can be used for failover.

**Disadvantages**:
- Requires same database version and OS.
- Cannot replicate only part of the database.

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

## 4. Replication Lag

The time between a commit on primary and its appearance on replica.

**Causes**:
- Slow network.
- Heavy write load on primary.
- Long running transactions on replica blocking apply.

**Monitor**:

```sql
-- PostgreSQL
SELECT pid, application_name, replay_lag FROM pg_stat_replication;

-- MySQL
SHOW SLAVE STATUS\G  -- look at Seconds_Behind_Master
```

## 5. Failover and Promotion

When primary fails, a replica can be promoted to primary.

**Manual** (PostgreSQL):
```sql
SELECT pg_promote();
```

**Automatic**: Use Patroni, Corosync, or cloud managed services.

**Warning**: Split‑brain occurs if two nodes believe they are primary. Use fencing (STONITH) in cluster software.

## 6. Replication Slots

Prevent primary from discarding WAL needed by replicas that are offline.

```sql
-- Create slot
SELECT pg_create_physical_replication_slot('my_slot');

-- Monitor slots
SELECT slot_name, active, restart_lsn FROM pg_replication_slots;
```

**Danger**: If a replica is permanently lost and its slot is not dropped, the primary will accumulate WAL until disk fills.

## 7. Logical Replication Example (PostgreSQL)

```sql
-- On primary
CREATE PUBLICATION mypub FOR TABLE orders, customers;

-- On replica
CREATE SUBSCRIPTION mysub
CONNECTION 'host=primary port=5432'
PUBLICATION mypub;
```

## 8. Architectural Assessment

1. You operate a global e‑commerce platform with a primary in `us-east-1` and a replica in `eu-west-1`. The network round‑trip time is 80ms. The business requires zero data loss (RPO = 0). What replication mode (synchronous/asynchronous) can you use? If synchronous is too slow, how can you still achieve RPO=0?

2. A logical replication subscription stops with an error: `duplicate key value violates unique constraint`. A developer deleted rows on the replica and then re‑inserted them with the same primary keys. Explain why this breaks replication and how to recover without restarting from scratch.

---

*End of Day 8 module. Replication does not guarantee zero data loss unless synchronous with at least two replicas. Understand your RPO (Recovery Point Objective) and choose the right sync mode.*