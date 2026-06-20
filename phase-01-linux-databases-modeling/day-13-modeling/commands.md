---
title: "Replication Commands"
phase: "phase-01-linux-databases-modeling"
day: 8
---

# Commands: Manage Replication

## PostgreSQL

**1. Show replication status**

```sql
SELECT pid, usename, application_name, state, sync_state, replay_lag
FROM pg_stat_replication;
```

**2. Create replication slot**

```sql
SELECT pg_create_physical_replication_slot('my_slot');
```

**3. Promote replica to primary**

```sql
SELECT pg_promote();
```

**4. Check if server is replica**

```sql
SELECT pg_is_in_recovery();
```

**5. Logical replication: create publication**

```sql
CREATE PUBLICATION mypub FOR TABLE orders, customers;
CREATE SUBSCRIPTION mysub CONNECTION 'host=primary' PUBLICATION mypub;
```

## MySQL

**1. Show replica status**

```sql
SHOW SLAVE STATUS\G
```

**2. Start/stop replication**

```sql
START SLAVE;
STOP SLAVE;
```

**3. Change master**

```sql
CHANGE MASTER TO MASTER_HOST='192.168.1.100', MASTER_USER='repl', MASTER_PASSWORD='pass';
```

**4. Reset replica**

```sql
RESET SLAVE ALL;
```

## Monitoring lag

```bash
# PostgreSQL
psql -c "SELECT now() - pg_last_xact_replay_timestamp() AS lag"
```

## Python: Failover test

```python
# Use psycopg2 to promote replica
cur.callproc('pg_promote', [])