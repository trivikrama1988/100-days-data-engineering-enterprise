# 100 Days of Data Engineering: The Principal Architect Track

**Version:** 2026.2  
**Status:** Enterprise-Grade Curriculum & Lab Platform  
**Target:** Senior → Staff → Principal Engineer / Data Architect  
**Last Updated:** June 15, 2026



## 🚀 The Philosophy
This is not a beginner bootcamp. This is a 100-day architectural deep dive designed to bridge the gap between "coding" and "systems engineering." We strip away the high-level abstractions to analyze the physics of computing (OS internals, storage engines, I/O bottlenecks) before scaling into distributed systems, cloud-native platforms, and AI infrastructure.

Our curriculum focuses on the **tradeoffs** that define Principal-level engineering:
* **Storage Engine Physics:** PostgreSQL vs. Oracle vs. NoSQL paradigms.
* **Systems Reliability:** Chaos engineering, failure recovery, and observability.
* **Platform Engineering:** Kubernetes, MLOps, and the AI infrastructure stack (vLLM, RAG).

---

## 🏗️ Repository Architecture
The repository is structured as a **Unified Platform**:
* **Source of Truth:** Raw Markdown theory, scripts, and labs located in `phase-XX/day-YY/` (6 phases × 100 days).
* **The Static Web Engine:** A template-driven portal in `web/` that compiles curriculum into an interactive, quiz-driven experience.
* **Cloud-Native Infrastructure:** Multi-cloud IaC (AWS, Azure, GCP, Databricks) via Terraform & Kubernetes in `infra/`.
* **Observable Systems:** Complete observability stack (Prometheus, Grafana, Loki, Tempo, OpenTelemetry) in `monitoring/`.
* **AI Platform:** Production-ready AI modules (embeddings, semantic-search, tutoring) in `ai/`.
* **Standards-First:** Every architectural choice documented via **ADRs (Architecture Decision Records)** in `docs/adrs/`.

**📚 For comprehensive repository overview:** See [PROJECT_STRUCTURE.md](PROJECT_STRUCTURE.md)

---

## 🛠️ Getting Started

### Prerequisites
* **Node.js (v18+)** for the web build engine and build automation.
* **Python (v3.10+)** for data processing and automation scripts.
* **Docker (v20+)** for containerized local development.

### 1. Clone & Install Dependencies
```bash
git clone <repository-url>
cd 100-days-data-engineering-enterprise
npm install
python -m pip install -r requirements.txt  # Optional, for Python utilities
```

### 2. Build the Portal
Generate the interactive web portal from curriculum markdown:
```bash
npm run build
# Or using Make shortcut:
make scripts
```

This runs `web/scripts/build.js`, which:
- Parses all `phase-*/day-*` folders
- Compiles markdown → static HTML + interactive notebooks
- Generates quiz engines & lab runners
- Outputs to `web/days/`

### 3. Start Local Services (Optional)
```bash
# Start local services (PostgreSQL, Redis, Prometheus, Grafana)
docker-compose up -d

# Verify: Grafana at http://localhost:3000
# Prometheus at http://localhost:9090
```

### 4. Run Tests & Validation
```bash
npm test                           # Run test suite
npm run lint                       # Check code style
python env_check.py                # Verify environment setup
python dependency_audit.py         # Audit dependencies
```

---

## 🗺️ Roadmap at a Glance

| Phase | Focus | Days |
| --- | --- | --- |
| **01** | Linux & Enterprise Database Architectures | 1–15 |
| **02** | Distributed Systems & Lakehouse Foundations | 16–26 |
| **03** | Spark, Flink & Orchestration Mastery | 27–39 |
| **04** | Multi-Cloud, Warehousing & Analytics Engineering | 40–59 |
| **05** | Kubernetes, APIs & Platform Engineering | 60–80 |
| **06** | AI Platform Engineering | 81–100 |

*Check the [SUMMARY.md](SUMMARY.md) for the detailed 100-day breakdown and learning objectives.*

---

## 📏 Engineering Standards

We operate under **Staff-Level Rigor**:

1. **IaC-Driven:** Infrastructure must be provisioned via Terraform/Helm.
2. **Observability-First:** All labs require telemetry integration (Prometheus/Grafana).
3. **Failure-Ready:** Labs are designed to simulate production incidents (Chaos Engineering).
4. **Declarative Governance:** All pipeline changes require adherence to schema-contracts and GitOps practices (ArgoCD).

---

## 📚 Documentation

- **[PROJECT_STRUCTURE.md](PROJECT_STRUCTURE.md)** - Complete nested overview of all directories & files
- **[ROADMAP.md](ROADMAP.md)** - 100-day learning path with milestones
- **[SUMMARY.md](SUMMARY.md)** - Executive curriculum summary
- **[docs/adrs/](docs/adrs/)** - Architecture Decision Records
- **[docs/troubleshooting/](docs/troubleshooting/)** - Common issues & solutions

---

## 🤝 Contributing

We welcome contributions that:
- Improve architectural depth of labs
- Refine observability standards
- Propose production-grade failure scenarios
- Enhance curriculum content
- Add new tools or integrations

**All contributions must adhere to:**
- Staff-Level Rigor (IaC, observability, failure-ready)
- Code review & testing requirements
- Documentation standards

*See [CONTRIBUTING.md](CONTRIBUTING.md) for detailed workflow & checklist.*

---

## ⚖️ License

MIT License — See [LICENSE](LICENSE) for details.

---

## 🚀 Quick Resources

| Resource | Purpose |
|----------|---------|
| [Phase 01 - Day 01](phase-01-linux-databases-modeling/day-01-linux-basics/) | Start learning Linux basics |
| [Phase ROADMAP](ROADMAP.md) | Full 100-day breakdown |
| [Makefile](Makefile) | Build automation targets |
| [docker-compose.yml](docker-compose.yml) | Local development services |
| [Terraform Modules](infra/terraform/) | Multi-cloud provisioning |
| [Kubernetes Configs](infra/kubernetes/) | Container orchestration |

---

**Join the 100 Days community! Report issues, request features, or contribute on GitHub.**

