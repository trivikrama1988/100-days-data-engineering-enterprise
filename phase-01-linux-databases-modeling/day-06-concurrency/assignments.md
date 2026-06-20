---
title: "Concurrency Assignments"
phase: "phase-01-linux-databases-modeling"
day: 6
---

# Assignments

## 1. Force a Deadlock

Create two tables. Write two transactions that update them in opposite order. Run concurrently and observe deadlock. Record the error message.

## 2. Compare MVCC vs Locking

Use two terminals: in PostgreSQL (MVCC), start a long `SELECT` and then try to `UPDATE` the same row in another session – update will not block. Repeat in SQL Server (default isolation) – update will block. Explain.

## 3. Write Skew Demonstration

Create a table `doctors` with two rows, `on_call` boolean. Write two concurrent transactions each: `SELECT count(*) WHERE on_call=true` → if =1, then update their own row to false. Under `REPEATABLE READ`, both succeed, leaving 0. Under `SERIALIZABLE`, one fails. Implement and show.

## 4. Monitor Lock Waits

Write a Python script that spawns 5 threads all trying to update the same row with `FOR UPDATE`. Use `pg_locks` to show the queue.

## 5. Set Up Retry Logic

Write application code that retries a transaction when deadlock or serialization failure occurs. Use `psycopg2`'s `rollback()` and retry loop.