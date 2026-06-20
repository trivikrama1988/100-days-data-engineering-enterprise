---
title: "Debugging Replication"
phase: "phase-01-linux-databases-modeling"
day: 8
---

# Debugging: Replication Lag, Broken Slots, Failover

## Scenario 1: Replication Lag Increasing

**Symptom**: Replica falls behind, never catches up.

**Cause**: Primary write rate exceeds replica apply rate, or long transaction on replica.

**Diagnostic**: `pg_stat_replication` shows `replay_lag`. Query `pg_stat_activity` on replica for long sessions.

**Fix**: Increase replica resources, reduce primary write load, or use logical replication with parallel apply.

## Scenario 2: Replication Slot Full

**Symptom**: Primary disk fills up because WAL cannot be recycled.

**Cause**: Replica is down or slot not consumed.

**Diagnostic**:

```sql
SELECT slot_name, active, restart_lsn FROM pg_replication_slots;
```

**Fix**: Drop slot if replica permanently lost: `SELECT pg_drop_replication_slot('name')`.

## Scenario 3: Split‑Brain (Two Primaries)

**Symptom**: Data diverges after network partition.

**Cause**: Failover tools incorrectly promoted both.

**Fix**: Use fencing (STONITH) in cluster software. For cloud, rely on managed services.

## Scenario 4: Logical Replication Conflicts

**Symptom**: Subscription stops with "conflict" error.

**Cause**: Row already exists on replica with same primary key.

**Fix**: Use `CONFLICT IGNORE` or ensure idempotent ingestion.

## Scenario 5: Failover Not Happening Automatically

**Symptom**: Application still points to dead primary.

**Cause**: Lack of connection pooling with health checks.

**Fix**: Implement connection pooler (PgBouncer) with DNS failover or use Kubernetes service.

## Tools

- `pg_receivewal` – stream WAL to file.
- `pt-heartbeat` (Percona) – measure lag.
```

### `assignments.md`

```markdown
---
title: "Replication Assignments"
phase: "phase-01-linux-databases-modeling"
day: 8
---

# Assignments

## 1. Set Up Streaming Replication

Using PostgreSQL, create a primary and a replica. Verify that data is replicated. Then simulate primary crash and promote replica.

## 2. Measure Replication Lag

Generate high write load on primary (e.g., large insert). Monitor `replay_lag` using `pg_stat_replication`. Report maximum lag.

## 3. Logical Replication Filtering

Create a publication that replicates only a subset of tables. Add a new table to the publication. Verify it appears on subscriber.

## 4. Failover Testing

Write a bash script that:
- Checks if primary is alive (via `pg_isready`).
- If not, runs `pg_promote` on the newest replica.
- Updates a DNS entry to point to the new primary.

## 5. Conflict Resolution in Logical Replication

Insert a row with same primary key on both primary and replica (simulate network split). Start subscription and observe conflict. Resolve by skipping or updating. Document the steps.