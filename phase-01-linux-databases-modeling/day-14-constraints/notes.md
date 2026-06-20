---
title: "Replication Notes"
phase: "phase-01-linux-databases-modeling"
day: 8
---

# Key Concepts

| Term | Meaning |
|------|---------|
| WAL sender | Process that sends log to replica. |
| WAL receiver | Process that receives and writes to replica. |
| Replication slot | Prevents primary from discarding WAL needed by replica. |
| Lag | Delay between primary and replica. |
| Split‑brain | Two primaries accepting writes – dangerous. |

## PostgreSQL Replication Setup

- `wal_level = replica` or `logical`.
- `max_wal_senders`.
- `primary_conninfo` on replica.
- `recovery.conf` (deprecated) → `standby.signal`.

## MySQL Replication

- Binary log format: `STATEMENT`, `ROW`, `MIXED`.
- `CHANGE MASTER TO` command.
- `START SLAVE` / `STOP SLAVE`.

## Cloud Managed Services

- AWS RDS: Multi‑AZ with automatic failover.
- Aurora: Storage replication, reader instances.
- GCP Cloud SQL: HA with regional failover.

## Python: Monitor replication lag

```python
import psycopg2
conn = psycopg2.connect("dbname=postgres")
cur = conn.cursor()
cur.execute("SELECT replay_lag FROM pg_stat_replication")
print(cur.fetchone())
```

## Things to remember

-  Replication slots prevent WAL accumulation.
-  Monitor lag; set alerts for >10 seconds.
-  Use connection poolers to handle failover (e.g., PgBouncer with DNS).
-  Logical replication does not copy sequences (may cause key conflicts).