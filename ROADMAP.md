# ROADMAP: 100 Days of Data Engineering

**Version:** 2026.2  
**Last Updated:** June 15, 2026  
**Target Audience:** Mid-level engineer → Principal Data Architect/Platform Engineer

This roadmap guides the transition from mid-level to principal-level architecture thinking. It focuses on systems thinking, performance constraints, and architectural tradeoffs across a 6-phase, 100-day curriculum.

---

## 🎓 Learning Phases

### Phase 1: Linux & Enterprise Database Architectures (Days 1–15)

**Focus:** Breaking the OS and Database constraints.

* **Core Concepts:** Linux Kernel, Filesystem Internals, I/O Benchmarking, Database Storage Engines (Postgres/Oracle/SQL Server), Transactional Models, and Dimensional Modeling.
* **Duration:** 15 days
* **Capstone:** Architect a database solution for a high-concurrency e-commerce platform.

### Phase 2: Distributed Systems & Lakehouse Foundations (Days 16–26)

**Focus:** Moving from a single machine to a cluster.

* **Core Concepts:** Distributed Consensus (CAP), HDFS mechanics, Kafka stream processing, CDC (Debezium), and the modern Lakehouse (Apache Iceberg).
* **Duration:** 11 days
* **Capstone:** Build an enterprise CDC pipeline capturing row-level changes from operational DBs to a transactional Lakehouse.

### Phase 3: Spark, Flink & Stream Processing (Days 27–39)

**Focus:** Memory-optimized DAG execution and high-throughput streaming.

* **Core Concepts:** Scala/JVM tuning, Spark Catalyst/Tungsten, Flink stateful processing, Airflow TaskFlow API, and distributed tracing.
* **Duration:** 13 days
* **Capstone:** Deploy a unified processing platform orchestrating batch Spark jobs alongside real-time Flink alerting.

### Phase 4: Multi-Cloud & Analytics Engineering (Days 40–59)

**Focus:** Cloud Triad mastery and Analytics Engineering (dbt).

* **Core Concepts:** S3 Economics, BigQuery/Snowflake internals, FinOps governance, dbt modularization, Data Mesh, and Zero-Trust security.
* **Duration:** 20 days
* **Capstone:** Automate a cloud-native Data Platform using Terraform, dbt, and Unity Catalog.

### Phase 5: Kubernetes & Platform Engineering (Days 60–80)

**Focus:** Container orchestration and microservice engineering.

* **Core Concepts:** Docker optimization, FastAPI high-throughput ingestion, K8s internals (StatefulSets/Ingress), ArgoCD GitOps, and KEDA autoscaling.
* **Duration:** 21 days
* **Capstone:** Deploy a self-healing Data Platform on Kubernetes using ArgoCD.

### Phase 6: AI Platform Engineering (Days 81–100)

**Focus:** Building AI infrastructure at scale.

* **Core Concepts:** Embedding physics, Vector DBs (HNSW), RAG orchestration, vLLM serving, GPU hardware scheduling, and AI Gateways.
* **Duration:** 20 days
* **Capstone:** Deploy a streaming RAG retrieval gateway featuring multi-model routing and sub-second token streaming.

---

## 📚 Key Features

### Failure Engineering Labs
Every phase includes "Failure Engineering" labs—simulating production incidents like:
- Split-brain scenarios
- Disk exhaustion
- Network partitions
- Cascade failures
- Data corruption recovery

### Production-Grade Rigor
All coursework adheres to **Staff-Level Engineering Standards:**
- ✅ **Observability-First:** Prometheus, Grafana, Loki, Tempo integration
- ✅ **IaC-Driven:** Terraform, Kubernetes, Helm deployment
- ✅ **Failure-Ready:** Chaos engineering scenarios in every lab
- ✅ **GitOps:** ArgoCD, schema validation, declarative config

### Capstone Projects
- **Milestone 1:** Database Architect Blueprint
- **Milestone 2:** Enterprise Ingestion Engine
- **Milestone 3:** Unified Processing Platform
- **Milestone 4:** Cloud-Native Data Platform
- **Milestone 5:** Self-Healing K8s Platform
- **Final Capstone (Days 81-100):** Streaming RAG System at Enterprise Scale

---

## 🧭 Navigation & Resources

* **[README.md](README.md)** — Main project overview & getting started
* **[PROJECT_STRUCTURE.md](PROJECT_STRUCTURE.md)** — Complete repository structure
* **[CONTRIBUTING.md](CONTRIBUTING.md)** — Contribution guidelines
* **[SUMMARY.md](SUMMARY.md)** — Detailed syllabus & detailed day breakdown
* **[docs/adrs/](docs/adrs/)** — Architecture Decision Records
* **[web/index.html](web/index.html)** — Interactive learning portal
