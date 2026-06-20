# Table of Contents

* [Introduction](README.md)

## Phase 1: Linux & Enterprise Database Architectures (Days 1–20)
**Objective:** A Staff/Principal Engineer must understand the physical constraints of computing and the architectural tradeoffs across the entire database ecosystem. We strip away abstractions to analyze Linux internals, storage engines, and the core differences between PostgreSQL, MySQL, SQL Server, Oracle, Teradata, and NoSQL/NewSQL paradigms.

### Part 1: OS Physics & Core Storage Mechanics
* [Day 1: Linux Kernel & Filesystems](phase-1-linux-db/day-01-linux/README.md "Theory: Ring 0 vs Ring 3, Syscalls, Inodes, and Page Cache. Labs: Strace analysis and iostat tracing. Production Context: Understanding why databases deliberately bypass the OS cache to control their own memory.")
* [Day 2: Advanced Shell & Stream Processing](phase-1-linux-db/day-02-streams/README.md "Theory: Standard streams, Pipes, and the physics of awk/sed/grep. Labs: Build a regex log parser in awk. Production Context: Grepping terabytes of raw logs locally before ever reaching for distributed compute.")
* [Day 3: Physical Storage Internals](phase-1-linux-db/day-03-storage/README.md "Theory: Pages/Blocks, Slotted page structure, Extents, and Row headers. Labs: Hexdumping a raw binary block. Production Context: Why physical row size directly dictates I/O bottlenecks across all relational engines.")

### Part 2: Relational Ecosystems & Transaction Models
* [Day 4: RDBMS Storage Engine Architecture](phase-1-linux-db/day-04-storage-engines/README.md "Theory: Heap vs Clustered Index architectures, MySQL InnoDB vs PostgreSQL Heap vs SQL Server Clustered. Labs: Analyze physical page layouts between Postgres and MySQL. Production Context: Choosing the right storage engine based on write amplification and primary key access patterns.")
* [Day 5: Transaction Logs & Crash Recovery](phase-1-linux-db/day-05-transaction-logs/README.md "Theory: Write-Ahead Logging (WAL), Checkpoints, Oracle Redo Logs vs SQL Server Transaction Logs. Labs: Simulate torn pages and WAL crash recovery. Production Context: How different enterprise engines guarantee data durability upon catastrophic power loss.")
* [Day 6: Concurrency Models & Isolation](phase-1-linux-db/day-06-concurrency/README.md "Theory: Multi-Version Concurrency Control (MVCC) vs Lock-Based concurrency, 2PL, isolation levels. Labs: Trigger deadlocks in Postgres (MVCC) vs SQL Server (Locks). Production Context: Scaling high-throughput OLTP without blocking reads across different vendor architectures.")
* [Day 7: Optimizer Behavior & Cost Models](phase-1-linux-db/day-07-optimizers/README.md "Theory: Cost-Based Optimizers (CBO), Statistics collection, Oracle CBO vs Postgres Planner. Labs: Forcing index scans and comparing EXPLAIN plans across DBs. Production Context: Lowering compute costs by helping the optimizer make better decisions and avoiding full table scans.")
* [Day 8: Replication Models & High Availability](phase-1-linux-db/day-08-replication/README.md "Theory: Physical vs Logical replication, MySQL Binlog vs Postgres Logical Decoding vs Oracle Active Data Guard. Labs: Set up a logical replication slot. Production Context: Architecting multi-region read replicas and understanding replication lag physics.")

### Part 3: OLAP, NoSQL & Distributed Databases
* [Day 9: OLTP vs OLAP Physics](phase-1-linux-db/day-09-olap-physics/README.md "Theory: Row-oriented vs Column-oriented execution, Teradata MPP architecture vs traditional RDBMS. Labs: Benchmark row vs columnar aggregation latency. Production Context: Knowing exactly when a transactional schema will fail for analytical workloads.")
* [Day 10: NoSQL Architectures (Wide-Column & Document)](phase-1-linux-db/day-10-nosql/README.md "Theory: Cassandra (LSM trees, tunable consistency, Dynamo paper) vs MongoDB (BSON, sharding). Labs: Design a partition key strategy for a Cassandra time-series table. Production Context: Designing for access patterns and horizontal scale instead of relational normalization.")
* [Day 11: NewSQL & Distributed Consensus](phase-1-linux-db/day-11-newsql/README.md "Theory: Spanner, CockroachDB, Raft/Paxos consensus algorithms, TrueTime. Labs: Set up a local CockroachDB cluster and kill a node. Production Context: Achieving strictly serializable distributed transactions across geographic regions.")
* [Day 12: Analytical SQL Patterns](phase-1-linux-db/day-12-analytical-sql/README.md "Theory: Common Table Expressions (CTEs), recursive queries, and window functions. Labs: Perform cohort analysis purely in SQL. Production Context: Abstracting complex business logic into readable, declarative pipelines.")
* [Day 13: Dimensional Modeling Theory](phase-1-linux-db/day-13-modeling/README.md "Theory: Kimball methodology, Star schema, Facts, Dimensions, and SCDs. Labs: Design a logical Star Schema from business requirements. Production Context: The undisputed foundation of enterprise Data Warehousing analytics.")
* [Day 14: Data Integrity & Constraints](phase-1-linux-db/day-14-constraints/README.md "Theory: Primary, Foreign, Check, and Unique constraints. Labs: Enforcing strict business logic at the physical DB layer. Production Context: Guaranteeing data quality upstream before it pollutes downstream data lakes.")
* [Day 15: Production Failure Labs: Database Engineering](phase-1-linux-db/day-15-failure-labs/README.md "Theory: Chaos engineering for database systems. Labs: Forcing replication lag, index bloat, and resolving split-brain scenarios. Production Context: Building automated runbooks and managing middle-of-the-night paging alerts.")
* *[Milestone Project 1 (Database Architect Blueprint)](phase-1-linux-db/milestone-1-db-blueprint/README.md "Independent Build: Design an enterprise data architecture evaluating Postgres, Cassandra, and Teradata for a mixed-workload e-commerce platform, including full schema design and benchmarking.")*

---

## Phase 2: Distributed Systems & Lakehouse Foundations (Days 16–35)
**Objective:** Master the transition to horizontally scalable distributed systems. We dive deep into Hadoop legacy mechanics, high-throughput streaming with Kafka, Change Data Capture correctness, and modern Lakehouse governance via Iceberg.

### Part 1: Distributed Storage & Messaging
* [Day 16: The Distributed Systems Paradigm](phase-2-distributed/day-16-distributed-basics/README.md "Theory: CAP theorem applied, network bandwidth limits, scale-up vs scale-out math. Labs: Calculate network transfer times vs disk I/O. Production Context: Understanding the exact physical bottlenecks that require distributed systems.")
* [Day 17: HDFS & MapReduce Internals](phase-2-distributed/day-17-hdfs-mr/README.md "Theory: NameNode architecture, block replication, Shuffle & Sort physics. Labs: Trace disk I/O during a heavy MapReduce shuffle. Production Context: Understanding the most expensive operation in Big Data (the network shuffle).")
* [Day 18: Apache Kafka Architecture](phase-2-distributed/day-18-kafka-arch/README.md "Theory: Distributed append-only logs, brokers, partitions, consumer groups, ZooKeeper/KRaft. Labs: Deploy a multi-broker Kafka cluster and publish events. Production Context: Decoupling massive ingestion workloads from downstream processing engines.")
* [Day 19: Kafka Retention & Reliability Physics](phase-2-distributed/day-19-kafka-reliability/README.md "Theory: In-Sync Replicas (ISR), acks=all, log compaction, offset management. Labs: Tune producer acknowledgments and resolve consumer lag. Production Context: Guaranteeing zero data loss during cloud availability zone failures.")
* [Day 20: Data Contracts & Schema Registry](phase-2-distributed/day-20-schema-registry/README.md "Theory: Avro/Protobuf, forward/backward compatibility, Schema Registry integration. Labs: Evolve an Avro schema without breaking downstream consumers. Production Context: Preventing upstream application changes from silently corrupting the data lake.")

### Part 2: CDC, Object Storage & Lakehouses
* [Day 21: Change Data Capture (CDC) Mechanics](phase-2-distributed/day-21-cdc/README.md "Theory: WAL-based extraction, Debezium, the outbox pattern. Labs: Stream Postgres row changes into Kafka via Debezium. Production Context: Moving from nightly batch ETL to real-time operational replication with exact CDC correctness.")
* [Day 22: Cloud Object Storage Physics](phase-2-distributed/day-22-object-storage/README.md "Theory: S3/GCS internals, prefix partitioning, metadata scaling limits, eventual consistency. Labs: Benchmark list vs read performance on deep S3 prefixes. Production Context: Architecting object paths to avoid cloud provider API throttling.")
* [Day 23: The Lakehouse Paradigm](phase-2-distributed/day-23-lakehouse/README.md "Theory: Data Lakes vs Warehouses vs Lakehouses, ACID on object storage. Labs: Convert a raw parquet data lake into a transactional table. Production Context: Bringing warehouse-level reliability directly to cheap object storage.")
* [Day 24: Apache Iceberg Internals](phase-2-distributed/day-24-iceberg/README.md "Theory: Iceberg metadata hierarchy (manifest lists, manifests), snapshot isolation, hidden partitioning. Labs: Query historical snapshots and recover deleted data. Production Context: Safely modifying petabyte-scale tables concurrently without locking.")
* [Day 25: Lakehouse Compaction & Maintenance](phase-2-distributed/day-25-lakehouse-maintenance/README.md "Theory: Small file problems, Z-Ordering, bin-packing, expiring snapshots. Labs: Automate an Iceberg compaction job. Production Context: Preventing object storage API costs from exploding due to streaming micro-files.")
* [Day 26: Production Failure Labs: Distributed State](phase-2-distributed/day-26-failure-labs/README.md "Theory: Chaos engineering in distributed streaming. Labs: Simulating Kafka broker crashes, Debezium connector failures, and Lakehouse schema breakage. Production Context: Ensuring automated pipeline recovery when underlying cloud hardware fails.")
* *[Milestone Project 2 (Enterprise Ingestion Engine)](phase-2-distributed/milestone-2-ingestion/README.md "Independent Build: Build a robust multi-source ingestion pipeline: Postgres -> Debezium -> Kafka -> Iceberg, handling schema evolution safely.")*

---

## Phase 3: Spark, Flink & Orchestration Mastery (Days 27–45)
**Objective:** Apache Spark and Apache Flink are the industry standards for distributed processing. We move from rigid disks into memory-optimized DAG execution, mastering the Catalyst Optimizer, stateful streaming guarantees, and enterprise orchestration.

### Part 1: Spark Core & Catalyst Optimizer
* [Day 27: Apache Spark Architecture & Scala Basics](phase-3-spark/day-27-spark-arch/README.md "Theory: JVM physics, Driver memory, Executor cores, Cluster Managers. Labs: Submitting Spark jobs and analyzing the driver UI. Production Context: Designing fault-tolerant distributed memory topologies.")
* [Day 28: RDDs & DAG Execution](phase-3-spark/day-28-rdds/README.md "Theory: Resilient Distributed Datasets, Lineage, Transformations (lazy) vs Actions (eager). Labs: Tracing lineage graphs and triggering physical execution. Production Context: Understanding the low-level API that powers all higher-level DataFrame operations.")
* [Day 29: The Catalyst Optimizer & Tungsten](phase-3-spark/day-29-catalyst/README.md "Theory: Logical vs Physical Plans, Whole-stage code generation, off-heap memory. Labs: Analyzing physical query plans using .explain(true). Production Context: How Spark generates faster JVM bytecode than handwritten Scala.")
* [Day 30: The Physics of Spark Joins](phase-3-spark/day-30-spark-joins/README.md "Theory: Sort Merge Join, Broadcast Hash Join, Shuffle Hash Join. Labs: Forcing specific join strategies via SQL hints. Production Context: Tuning the single most resource-intensive operation in Big Data to avoid disk spill.")
* [Day 31: Advanced Optimization: Skew & AQE](phase-3-spark/day-31-skew-aqe/README.md "Theory: Adaptive Query Execution, dynamic coalescing, data skew identification, salting techniques. Labs: Salting a highly skewed dataset to unblock straggler tasks. Production Context: Fixing production jobs that hang indefinitely at 99% completion.")
* [Day 32: Deep Profiling & JVM Tuning](phase-3-spark/day-32-jvm-tuning/README.md "Theory: Executor sizing, G1GC vs Parallel GC, memory overhead physics. Labs: Triggering and resolving a catastrophic driver OutOfMemory (OOM) error. Production Context: Rescuing massive production jobs from random memory crashing loops.")

### Part 2: Streaming Engines & Enterprise Orchestration
* [Day 33: Spark Structured Streaming](phase-3-spark/day-33-structured-streaming/README.md "Theory: Micro-batches, continuous processing, watermarks, handling late-arriving data. Labs: Integrating Spark Streaming with Kafka and managing offsets. Production Context: Transitioning from batch ELT to near real-time analytics.")
* [Day 34: Apache Flink Core Architecture](phase-3-spark/day-34-flink-core/README.md "Theory: True event-time processing, stream topologies, JobManager vs TaskManager. Labs: Building a basic Flink datastream pipeline. Production Context: Achieving strict sub-second latency for ultra-fast event processing.")
* [Day 35: Flink State Management & Checkpointing](phase-3-spark/day-35-flink-state/README.md "Theory: Stateful streaming, Chandy-Lamport algorithm, RocksDB state backends. Labs: Implementing temporal stream-stream joins in Flink. Production Context: Maintaining massive in-memory state securely across continuous processing windows.")
* [Day 36: Airflow Core Physics & TaskFlow API](phase-3-spark/day-36-airflow-core/README.md "Theory: Schedulers, Executors, DAG Parsing, TaskFlow API. Labs: Building dynamic DAGs with TaskFlow. Production Context: Why Airflow is strictly for orchestration, not heavy data processing.")
* [Day 37: Advanced Scheduling & Idempotency](phase-3-spark/day-37-idempotency/README.md "Theory: Catchup, Backfill, idempotency principles, retry patterns. Labs: Simulating a mid-pipeline crash and executing a safe backfill. Production Context: Building DAGs that can be safely restarted from any failure state without data duplication.")
* [Day 38: Distributed Tracing & Observability](phase-3-spark/day-38-observability/README.md "Theory: OpenTelemetry, distributed tracing, RED/USE metrics. Labs: Instrumenting Spark and Airflow logs to export metrics to Grafana. Production Context: Moving from reactive user complaints to proactive system monitoring and SLA guarantees.")
* [Day 39: Production Failure Labs: Compute & State](phase-3-spark/day-39-failure-labs/README.md "Theory: Chaos engineering for processing engines. Labs: Triggering executor crashes, state backend corruption, and Airflow scheduler deadlocks. Production Context: Architecting compute pipelines that degrade gracefully under heavy load.")
* *[Milestone Project 3 (Unified Processing Platform)](phase-3-spark/milestone-3-processing/README.md "Independent Build: Build a dual-architecture platform: Airflow orchestrating batch Spark jobs, alongside a low-latency Flink pipeline for real-time anomaly detection.")*

---

## Phase 4: Multi-Cloud, Warehousing & Analytics Engineering (Days 40–60)
**Objective:** Master the Cloud Triad (AWS, GCP, Azure), modern data warehousing (Snowflake, BigQuery, Databricks), Analytics Engineering (dbt), and enterprise FinOps.

### Part 1: The Cloud Triad & Modern Warehouses
* [Day 40: AWS Infrastructure & S3 Economics](phase-4-cloud/day-40-aws-s3/README.md "Theory: VPC networking, IAM least privilege, S3 storage tiers, lifecycle policies. Labs: Automating tiering to Glacier based on access patterns. Production Context: Slashing cloud storage bills by automating data lifecycle management.")
* [Day 41: GCP BigQuery Internals](phase-4-cloud/day-41-gcp-bigquery/README.md "Theory: Dremel execution tree, Colossus storage, nested repeated arrays, slot architecture. Labs: Writing queries optimized for nested arrays and partitioning. Production Context: Managing BigQuery compute costs in highly concurrent enterprise environments.")
* [Day 42: Snowflake Cloud-Agnostic Architecture](phase-4-cloud/day-42-snowflake/README.md "Theory: Decoupled compute/storage, micro-partitions, virtual warehouses. Labs: Scaling virtual warehouses and monitoring cache hits. Production Context: Auto-scaling compute clusters dynamically based on BI tool concurrency.")
* [Day 43: Azure Synapse & Event Hubs](phase-4-cloud/day-43-azure-synapse/README.md "Theory: ADLS Gen2, hierarchical namespaces, Event Hubs vs Kafka, Synapse SQL Pools. Labs: Setting up an Event Hub ingestion path to ADLS. Production Context: Integrating native Microsoft data ecosystems securely.")
* [Day 44: Databricks Unity Catalog & Lakehouse Governance](phase-4-cloud/day-44-databricks/README.md "Theory: Databricks architecture, Unity Catalog, Medallion architecture (Bronze/Silver/Gold). Labs: Establishing strict RBAC and row-level security via Unity Catalog. Production Context: Centralizing governance across multi-workspace Databricks environments.")
* [Day 45: Multi-Region Architecture & Disaster Recovery](phase-4-cloud/day-45-dr/README.md "Theory: Active-Active vs Active-Passive, RPO/RTO calculations. Labs: Diagramming a cross-region failover strategy. Production Context: Guaranteeing critical data infrastructure survives full AWS/GCP region outages.")

### Part 2: Analytics Engineering, dbt & GitOps
* [Day 46: dbt Core & DAG Generation](phase-4-cloud/day-46-dbt-core/README.md "Theory: Analytics Engineering, dbt fundamentals, models, materializations. Labs: Converting messy SQL scripts into modular, version-controlled dbt models. Production Context: Applying software engineering best practices directly to SQL pipelines.")
* [Day 47: Advanced dbt & Incremental Strategies](phase-4-cloud/day-47-dbt-advanced/README.md "Theory: Incremental models, snapshots, handling late-arriving data logic. Labs: Building robust incremental logic for a massive fact table. Production Context: Optimizing warehouse compute by only transforming new/updated data.")
* [Day 48: CI/CD & GitOps for Data Platforms](phase-4-cloud/day-48-gitops/README.md "Theory: CI/CD for data, GitHub Actions, monorepos vs polyrepos. Labs: Writing a pipeline to lint and run dbt tests on pull request. Production Context: Ensuring zero data regressions enter the production warehouse.")
* [Day 49: Infrastructure as Code (Terraform)](phase-4-cloud/day-49-terraform/README.md "Theory: Declarative infrastructure, Terraform state management, modules. Labs: Provisioning a Snowflake warehouse and IAM roles via Terraform. Production Context: Replicating identical production environments with a single command.")
* [Day 50: FinOps & Cloud Economics](phase-4-cloud/day-50-finops/README.md "Theory: Cloud billing mechanics, network egress costs, compute optimization. Labs: Performing a cost-reduction audit on a mock architecture. Production Context: Saving companies millions by implementing strict FinOps governance and tracking cross-AZ traffic.")
* [Day 51: Production Failure Labs: Cloud Scale](phase-4-cloud/day-51-failure-labs/README.md "Theory: Cloud-specific failure scenarios. Labs: Simulating massive warehouse bottlenecks, silent data drift, and cost explosions. Production Context: Preparing for billing alerts and degraded cloud provider APIs.")
* *[Milestone Project 4 (Enterprise Cloud Platform)](phase-4-cloud/milestone-4-cloud-platform/README.md "Independent Build: Build an enterprise cloud analytics platform complete with Terraform provisioning, Databricks, dbt transformations, and full CI/CD GitOps pipelines.")*

---

## Phase 5: Kubernetes, APIs & Platform Engineering (Days 60–80)
**Objective:** Transition from Data Engineer to Data Platform Engineer. Master container orchestration, building high-throughput APIs for ingestion, and architecting resilient microservices on Kubernetes.

### Part 1: Container Runtime & High-Performance APIs
* [Day 60: Container Internals & Docker Optimization](phase-5-platform/day-60-docker/README.md "Theory: Linux namespaces, cgroups, image layers, multi-stage builds. Labs: Writing highly optimized Dockerfiles for Python services. Production Context: Ensuring reproducible builds and preventing bloated images from slowing down CI/CD.")
* [Day 61: High-Performance FastAPI Core](phase-5-platform/day-61-fastapi/README.md "Theory: ASGI vs WSGI, async I/O physics, Pydantic validation, Uvicorn. Labs: Building an asynchronous data ingestion webhook. Production Context: Handling tens of thousands of concurrent connections without blocking threads.")
* [Day 62: Async Processing & Distributed Queues](phase-5-platform/day-62-async-queues/README.md "Theory: Redis caching, Celery workers, background tasks. Labs: Offloading heavy payload validation to a Celery background queue. Production Context: Ensuring the API returns a 202 Accepted instantly while processing heavy data.")
* [Day 63: API Security & Edge Protection](phase-5-platform/day-63-api-security/README.md "Theory: OAuth2/JWT, rate limiting, secrets management. Labs: Securing ingestion endpoints with JWTs and applying a 100-req/sec limit. Production Context: Defending data lake ingestion points from malicious DDoS attacks.")

### Part 2: Kubernetes Architecture & Data Workloads
* [Day 64: Kubernetes Architecture & Control Plane](phase-5-platform/day-64-k8s-arch/README.md "Theory: API server, etcd, scheduler, kubelet mechanics. Labs: Deploying a local cluster and querying the API. Production Context: The foundation of modern, auto-healing platform infrastructure.")
* [Day 65: K8s Workloads & StatefulSets](phase-5-platform/day-65-k8s-workloads/README.md "Theory: Pods, Deployments, ReplicaSets, StatefulSets, Persistent Volumes. Labs: Deploying a highly available Kafka StatefulSet. Production Context: Managing stateful database workloads reliably on ephemeral hardware.")
* [Day 66: Kubernetes Networking & Ingress](phase-5-platform/day-66-k8s-networking/README.md "Theory: Services, DNS, Ingress controllers, service mesh basics. Labs: Exposing internal pods securely via an Ingress controller. Production Context: Routing external API traffic efficiently across distributed nodes.")
* [Day 67: Helm, ArgoCD & K8s GitOps](phase-5-platform/day-67-argocd/README.md "Theory: Helm chart templating, declarative deployments via ArgoCD. Labs: Packaging a data application as a Helm chart and syncing. Production Context: Automating Kubernetes deployments without manual kubectl intervention.")
* [Day 68: Data Workloads on Kubernetes](phase-5-platform/day-68-spark-k8s/README.md "Theory: Running Spark Operator and Airflow natively on K8s. Labs: Submitting a PySpark job using the Spark-on-K8s operator. Production Context: Leveraging elastic K8s scaling for burstable batch processing workloads.")
* [Day 69: Advanced Autoscaling (HPA & KEDA)](phase-5-platform/day-69-keda/README.md "Theory: Horizontal Pod Autoscaler, Cluster Autoscaler, event-driven scaling. Labs: Configuring KEDA to scale pods automatically based on Kafka lag. Production Context: Designing self-healing systems that adapt to massive ingestion spikes dynamically.")
* [Day 70: Production Failure Labs: Kubernetes Chaos](phase-5-platform/day-70-k8s-chaos/README.md "Theory: Chaos engineering on K8s clusters. Labs: Inducing pod evictions, network partitions, and autoscaling thrashing. Production Context: Ensuring the platform remains highly available even when underlying nodes are terminated.")
* *[Milestone Project 5 (K8s Data Platform)](phase-5-platform/milestone-5-k8s-platform/README.md "Independent Build: Deploy a distributed streaming pipeline and asynchronous FastAPI ingestion service fully on a Kubernetes cluster via ArgoCD.")*

---

## Phase 6: AI Platform Engineering (Days 81–100)
**Objective:** Bridge the gap between robust Data Engineering and AI Infrastructure. Build the low-latency vector systems, LLM routing gateways, GPU scheduling setups, and secure RAG architectures required for 2026.

### Part 1: Vector Systems & RAG Architectures
* [Day 81: Embedding Physics & High-Dimensional Space](phase-6-ai-platform/day-81-embeddings/README.md "Theory: Vector spaces, cosine similarity vs dot product math, embedding models. Labs: Generating text embeddings and calculating manual similarity scores. Production Context: Understanding the mathematical engine that powers all semantic search.")
* [Day 82: Vector Databases & ANN Indexing](phase-6-ai-platform/day-82-vector-dbs/README.md "Theory: Approximate Nearest Neighbor (ANN), HNSW indexing, pgvector vs dedicated vector DBs. Labs: Deploying pgvector and tuning HNSW parameters for recall vs latency. Production Context: Architecting highly scalable vector stores to serve millions of embeddings with millisecond latency.")
* [Day 83: Enterprise Document Chunking & Ingestion](phase-6-ai-platform/day-83-chunking/README.md "Theory: Semantic chunking strategies, overlapping windows, metadata design. Labs: Building an ingestion pipeline that chunks, embeds, and indexes enterprise PDFs. Production Context: Preparing raw, unstructured data for highly accurate retrieval.")
* [Day 84: RAG Architectures & Orchestration](phase-6-ai-platform/day-84-rag-arch/README.md "Theory: Retrieval-Augmented Generation, LangChain/LlamaIndex internals, context window management. Labs: Building an end-to-end RAG pipeline API. Production Context: Providing precise, context-aware grounding for enterprise LLM systems.")
* [Day 85: Semantic Caching & Cost Optimization](phase-6-ai-platform/day-85-semantic-caching/README.md "Theory: Prompt pipelines, embedding-based cache keys, similarity thresholds. Labs: Implementing a Redis-based semantic cache to intercept repeated queries. Production Context: Drastically reducing expensive LLM API costs and driving down response latency.")

### Part 2: GPU Infrastructure, vLLM & AI Gateways
* [Day 86: GPU Hardware Physics & Scheduling](phase-6-ai-platform/day-86-gpu-physics/README.md "Theory: GPU memory hierarchies, CUDA basics, K8s device plugins. Labs: Analyzing GPU memory spikes during model loading. Production Context: Architecting hardware configurations that prevent devastating out-of-memory (OOM) GPU errors.")
* [Day 87: Efficient LLM Serving & vLLM](phase-6-ai-platform/day-87-vllm/README.md "Theory: Continuous inference batching, PagedAttention, KV cache management. Labs: Serving an open-source LLM using vLLM and monitoring throughput. Production Context: Maximizing GPU utilization by efficiently batching concurrent user requests.")
* [Day 88: Bi-directional Streaming & SSE](phase-6-ai-platform/day-88-streaming-ai/README.md "Theory: WebSockets, Server-Sent Events (SSE), token-streaming mechanics. Labs: Building a FastAPI endpoint that streams LLM tokens back to a client. Production Context: Delivering snappy, ChatGPT-like user experiences without waiting for full generation.")
* [Day 89: Multi-Model AI Gateways](phase-6-ai-platform/day-89-ai-gateways/README.md "Theory: Multi-model routing, fallbacks, tenant isolation, dynamic batching. Labs: Building a unified gateway routing queries between OpenAI and local models based on latency. Production Context: Preventing vendor lock-in and handling upstream API outages gracefully.")
* [Day 90: AI Observability & Tracing](phase-6-ai-platform/day-90-ai-observability/README.md "Theory: Time To First Token (TTFT), tokens/sec metrics, LLM tracing. Labs: Instrumenting the AI Gateway to log latency and cost per tenant. Production Context: Ensuring AI model quality and performance do not degrade over time in production.")
* [Day 91: Hardening Production RAG & Guardrails](phase-6-ai-platform/day-91-guardrails/README.md "Theory: Semantic routing, intent classification, hallucination mitigation. Labs: Implementing guardrails to prevent SQL injection in text-to-SQL RAG pipelines. Production Context: Deploying RAG systems that can be trusted safely with sensitive enterprise data.")
* [Day 92: Production Failure Labs: AI Inference Bottlenecks](phase-6-ai-platform/day-92-ai-failure-labs/README.md "Theory: Chaos engineering for AI infrastructure. Labs: Simulating GPU saturation, token generation bottlenecks, and context window overflows. Production Context: Recovering AI pipelines when compute constraints are heavily violated.")

### Part 3: The Enterprise Capstone
* [Days 93-100: The Enterprise Capstone Project](phase-6-ai-platform/capstone/README.md "Independent Build: A multi-week build consolidating the entire 100 days. Construct a system featuring multi-database ingestion (Postgres/Cassandra), Iceberg Lakehouse storage, Spark processing, Kubernetes deployment, and a streaming AI retrieval Gateway.")

---

## Bonus Section: Enterprise, Staff-Level & Platform Engineering Projects
*(Industry-grade portfolio projects designed to simulate real-world production systems. Focuses on architecture, scalability, reliability, observability, and managing production failures at a Staff Engineer level.)*

* [Project 1: Multi-Database Enterprise Hub](bonus-projects/project-01-multi-db-hub/README.md "Stack: Oracle, Postgres, Teradata, Kafka, Iceberg. Focus: CDC routing, handling schema mismatches across engines, and OLTP to OLAP replication.")
* [Project 2: Real-Time Fraud Detection Platform](bonus-projects/project-02-fraud-detection/README.md "Stack: Kafka, Flink, Redis, FastAPI, Kubernetes. Focus: Event-time processing, stream joins, and latency-critical API serving.")
* [Project 3: Enterprise Lakehouse Platform](bonus-projects/project-03-lakehouse/README.md "Stack: Kafka, Debezium, Spark, Iceberg, Trino, Airflow. Focus: WAL-based CDC, snapshot isolation, data contracts, and schema evolution.")
* [Project 4: Databricks GitOps Platform Automation](bonus-projects/project-04-databricks-automation/README.md "Stack: Databricks, Terraform, Unity Catalog, dbt, GitHub Actions. Focus: Infrastructure as code, GitOps, and strict workspace governance.")
* [Project 5: Multi-Cloud Data Mesh Infrastructure](bonus-projects/project-05-multi-cloud-mesh/README.md "Stack: Terraform, AWS/GCP, Kubernetes, Snowflake, Kafka. Focus: Multi-cloud networking, decentralized domain ownership, and automated disaster recovery.")
* [Project 6: Production AI Retrieval Platform (RAG)](bonus-projects/project-06-rag-platform/README.md "Stack: FastAPI, pgvector, LangChain, Kafka, Kubernetes. Focus: ANN indexing, context optimization, and token streaming.")
* [Project 7: Multi-Tenant AI Gateway](bonus-projects/project-07-ai-gateway/README.md "Stack: FastAPI, vLLM, Redis, OpenTelemetry, Kubernetes. Focus: Inference batching, tenant isolation, dynamic routing, and observability.")
* [Project 8: Streaming IoT Analytics Platform](bonus-projects/project-08-iot-analytics/README.md "Stack: MQTT, Kafka, Cassandra, Flink, Grafana. Focus: Late-arriving events, temporal joins, wide-column database optimization, and anomaly detection.")

### Advanced Optional Deep Dives
* [Advanced Database Internals](advanced-topics/database-internals/README.md "Deep dive into B-Tree latching, LSM compaction algorithms, and Spanner TrueTime physics.")
* [Advanced Kafka Mechanics](advanced-topics/kafka/README.md "Deep dive into KRaft internals, compression physics, batching optimization, and consumer rebalance protocols.")
* [Advanced Spark Execution](advanced-topics/spark/README.md "Deep dive into Tungsten internals, Catalyst rules, memory fragmentation, and complex spill analysis.")
* [Advanced Kubernetes Networking](advanced-topics/kubernetes/README.md "Deep dive into scheduler internals, CNI plugins, CSI drivers, and service mesh implementations.")
* [Advanced AI Infrastructure](advanced-topics/ai-infrastructure/README.md "Deep dive into tensor parallelism, NCCL, Triton inference optimizations, and LoRA serving.")
* [Advanced Observability Systems](advanced-topics/observability/README.md "Deep dive into OpenTelemetry collectors, metrics cardinality optimization, and long-term tracing storage.")
