# Contributing to 100 Days of Data Engineering

**Version:** 2026.2  
**Last Updated:** June 15, 2026

Welcome to the **100 Days of Data Engineering** enterprise repository. This is a Staff-level platform designed to bridge "coding" and "architectural systems thinking." To maintain quality and consistency, please adhere to these contribution standards.

---

## 📋 Table of Contents

1. [Contribution Workflow](#-contribution-workflow)
2. [Staff-Level Rigor Requirements](#-staff-level-rigor-requirements)
3. [Style Guide](#-style-guide)
4. [Submission Checklist](#-submission-checklist)
5. [Building & Testing](#-building--testing)
6. [Architecture Decision Records](#-architecture-decision-records)
7. [Commit & PR Guidelines](#-commit--pr-guidelines)

---

## 🏗️ Contribution Workflow

### 1. Proposal & Planning

**For New Curriculum (Day/Week):**
- Open a GitHub Issue to discuss objectives
- Map to correct phase & learning outcomes
- Reference [ROADMAP.md](ROADMAP.md) for placement
- Get approval before starting work

**For Infrastructure Changes:**
- Create an **ADR (Architecture Decision Record)** in `docs/adrs/`
- Justify the architectural decision
- Include implementation plan & migration strategy
- Get review from platform team

**For Bug Fixes:**
- Open issue with reproduction steps
- Link to related issues/PRs if applicable
- No ADR needed for minor fixes

### 2. Implementation

**Create Feature Branch:**
```bash
git checkout -b feature/your-descriptive-name
# Examples:
# - feature/day-15-constraints
# - fix/prometheus-scraper-timeout
# - infra/aws-vpc-isolation
```

**Follow Repository Structure:**
See [PROJECT_STRUCTURE.md](PROJECT_STRUCTURE.md) for complete directory organization. Each new day follows this template:

```
phase-XX/day-YY-topic-name/
├── README.md                 # Learning objectives & overview
├── architecture.md           # Technical deep-dive
├── assignments.md            # Hands-on work
├── commands.md               # CLI examples
├── notes.md                  # Study materials
├── debugging.md              # Troubleshooting
├── day-metadata.json         # Metadata: duration, difficulty, prereqs
├── questions.json            # Quiz questions (must validate against schema)
├── code/                     # Runnable code examples
├── labs/                     # Lab exercises & scripts
├── notebooks/                # Jupyter notebooks (.ipynb)
├── datasets/                 # Sample data files
├── diagrams/                 # Architecture diagrams (SVG/PNG)
└── solutions/                # Assignment solutions
```

### 3. Review & Merge

All contributions go through:
1. **Automated Checks:** Linting, build validation, schema validation
2. **Code Review:** Minimum 1 approval from maintainers
3. **Testing:** Pass all CI/CD tests in GitHub Actions
4. **Documentation:** Ensure docs are updated
5. **Merge:** Squash & merge to main

---

## ⚙️ Staff-Level Rigor Requirements

**Every contribution must meet these standards:**

### Observability
- [ ] Code logs its state (structured logging)
- [ ] Exports metrics (Prometheus/OpenTelemetry compatible)
- [ ] Includes dashboards if applicable (Grafana)
- [ ] Traces are exported (Tempo/Jaeger compatible)

### Failure-Ready
- [ ] Error handling is comprehensive
- [ ] Chaos scenarios are documented
- [ ] Recovery procedures are tested
- [ ] Alerts are defined (for infrastructure)
- [ ] MTTR (Mean Time To Recovery) is measured

### Reproducible
- [ ] No environment-specific hardcoding
- [ ] Works on Linux, MacOS, Windows (or documented limitation)
- [ ] Dependencies are locked & versioned
- [ ] Setup is automated (Makefile, scripts, Docker)

### IaC-Driven
- [ ] Infrastructure defined via Terraform or Helm
- [ ] No manual AWS/Azure/GCP console changes
- [ ] Secrets managed via Sealed Secrets or Vault (not in Git)
- [ ] Configuration stored in ConfigMaps/Secrets
- [ ] Version controlled & auditable

### Code Quality
- [ ] Unit tests with >80% coverage
- [ ] Integration tests for critical paths
- [ ] Type hints (Python) or TypeScript
- [ ] Linting passes (ESLint, Pylint, Hadolint)
- [ ] No `TODO`/`FIXME` comments (use GitHub Issues instead)

---

## 🛠️ Style Guide

### Markdown Formatting

All day-based content must include **YAML frontmatter**:

```yaml
---
title: "Your Lesson Title"
phase: "phase-01-linux-databases-modeling"
day: 1
difficulty: "advanced"        # beginner, intermediate, advanced
estimated_hours: 8
tags:
  - linux
  - internals
  - systems
prerequisites:
  - basic-bash
  - shell-scripting
learning_outcomes:
  - Understand Linux kernel architecture
  - Analyze system calls & tracing
last_updated: 2026-06-15T10:00:00Z
---

# Your Content Here
```

### Code Examples

```python
# Good: Descriptive, includes error handling
def fetch_metrics(endpoint: str, timeout: int = 5) -> dict:
    """Fetch Prometheus metrics from endpoint."""
    try:
        response = requests.get(endpoint, timeout=timeout)
        response.raise_for_status()
        return response.json()
    except requests.RequestException as e:
        logger.error(f"Failed to fetch metrics: {e}")
        raise
```

### Commit Messages

Follow conventional commits:
```
feat: add day-15 constraints lab
fix: correct Prometheus scraper timeout
docs: update README with new quick start
infra: add AWS VPC isolation via Terraform
chore: bump dependencies to latest stable
```

### File Naming

- Directories: `kebab-case` (e.g., `day-01-linux-basics`)
- Files: `snake_case` (e.g., `build_pipeline.py`)
- Configuration: `kustomization.yaml`, `terraform.tfvars`
- Notebooks: `descriptive_name.ipynb`

---

## 🧪 Submission Checklist

### Before Creating a Pull Request

- [ ] **Build Passes:** `npm run build` completes without errors
- [ ] **Tests Pass:** `npm test` shows all tests passing
- [ ] **Lint Passes:** `npm run lint` has no warnings
- [ ] **Dependencies Locked:** `package-lock.json` & `requirements.txt` updated
- [ ] **Schema Valid:** JSON files validate against schemas in `schemas/`

### For New Days/Curriculum

- [ ] README.md has clear learning objectives
- [ ] All 10 files/folders present (see template above)
- [ ] `day-metadata.json` includes all fields
- [ ] `questions.json` validates against `schemas/questions.schema.json`
- [ ] At least 2 code examples in `code/` folder
- [ ] At least 1 lab in `labs/` folder
- [ ] Diagrams added for architecture/concepts

### For Infrastructure Changes

- [ ] ADR created in `docs/adrs/` with rationale
- [ ] Terraform `.tf` files present & validated
- [ ] Kubernetes manifests use Kustomize overlays
- [ ] Security policies documented (RBAC, network)
- [ ] Tested in dev environment successfully

### For Documentation

- [ ] Links are valid & internal refs use relative paths
- [ ] Code examples are tested & accurate
- [ ] Screenshots/diagrams have alt text
- [ ] Spelling & grammar checked
- [ ] Updated `PROJECT_STRUCTURE.md` if structure changed

### For Bug Fixes

- [ ] Issue reference in PR description (`Fixes #123`)
- [ ] Root cause analysis in PR comments
- [ ] Regression test added (if applicable)
- [ ] Release notes entry prepared

---

## 🚀 Building & Testing Locally

### Install & Build

```bash
# 1. Install all dependencies
npm install
pip install -r requirements.txt

# 2. Build the portal
npm run build
# or
make scripts

# 3. Run full test suite
npm test

# 4. Run linters
npm run lint
python -m pylint scripts/**/*.py
```

### Validate Your Changes

```bash
# Check that your day folder is valid
python scripts/validation/validate_day_structure.py phase-01/day-01-linux-basics

# Validate JSON schemas
npm run validate:schemas

# Check environment setup
python env_check.py
python dependency_audit.py
```

### Using Docker Locally

```bash
# Build Docker image
docker build -f Dockerfile -t 100days:latest .

# Run with docker-compose
docker-compose -f environments/local/docker-compose.yml up -d

# Access services
# - Portal: http://localhost:8080
# - Grafana: http://localhost:3000
# - Prometheus: http://localhost:9090
```

### Run Interactive Notebooks

```bash
# Install Jupyter
pip install jupyter jupyterlab

# Start Jupyter
jupyter lab notebooks/

# Open browser to http://localhost:8888
```

---

## 🛡️ Architecture Decision Records (ADRs)

**When to write an ADR:**
- Major architectural decisions (new service, major refactor)
- Infrastructure changes (new cloud provider, K8s upgrade)
- Standards changes (new observability approach)
- Framework/library selections

**When NOT needed:**
- Minor bug fixes
- Documentation updates
- Small refactors
- Day-to-day content additions

**ADR Template:**
```markdown
# ADR-XXX: Title of Decision

**Status:** Proposed | Accepted | Rejected | Deprecated

**Context:**
Explain the issue or problem we're trying to solve.

**Decision:**
What we've decided to do and why.

**Consequences:**
What becomes easier/harder as a result.

**Alternatives Considered:**
Other options we evaluated & why we didn't choose them.

**References:**
Links to issues, related documentation, etc.
```

Create ADRs in `docs/adrs/` and link from PRs.

---

## 📝 Commit & PR Guidelines

### Commit Messages

```
<type>(<scope>): <subject>

<body>

<footer>
```

**Types:** feat, fix, docs, style, refactor, test, chore  
**Scope:** area affected (e.g., day-01, infra-terraform, web-portal)  
**Subject:** imperative mood, lowercase, <50 chars  

**Examples:**
```
feat(day-15): add constraints lab exercises

fix(prometheus): correct timeout handling in scraper

docs(PROJECT_STRUCTURE): add comprehensive nested trees

infra(kubernetes): implement pod security policy
```

### Pull Requests

**Title Format:**
```
[TYPE] (scope): Brief description

Example:
[FEATURE] (phase-01): Add day-15 constraints curriculum
[BUGFIX] (monitoring): Fix Prometheus scraper timeout
[INFRASTRUCTURE] (k8s): Implement pod security policies
```

**Description Template:**
```markdown
## Changes
- Brief summary of all changes

## Motivation
- Why this change is needed
- Issues it addresses (use `Fixes #123`)

## Testing
- How this was tested
- Any new tests added

## Checklist
- [ ] Code changes validated locally
- [ ] Tests passing (`npm test`)
- [ ] Documentation updated
- [ ] No breaking changes (or documented)
- [ ] Squashed commits with clear messages

## Screenshots/Evidence
(If applicable)
```

### Code Review Guidelines

**Reviewers look for:**
- Staff-level rigor (observability, failure-ready, IaC)
- Adherence to style guide
- Test coverage & quality
- Documentation completeness
- Security considerations
- Performance implications

**Authors:**
- Respond to review comments promptly
- Use "Resolve conversation" after addressing feedback
- Re-request review after updates
- Don't merge without approval

---

## 🤝 Community Guidelines

**Be Respectful:**
- Inclusive language
- Assume good intentions
- Help newer contributors

**Ask Questions:**
- Use GitHub Discussions for design questions
- Check existing issues before opening new ones
- Reference related work

**Share Knowledge:**
- Document non-obvious decisions
- Help review others' contributions
- Contribute to documentation & guides

---

## 📞 Getting Help

- **Questions:** Open a GitHub Discussion or issue
- **Bugs:** Report with reproduction steps & environment info
- **Features:** Propose in an issue before implementing
- **Discussions:** Check existing issues first (might be duplicate)

---

## 🎉 Recognition

Contributors will be recognized in:
- Release notes & CHANGELOG
- Contributors section of README
- Regular community shout-outs
- Potential speaking opportunities at events

---

**Thank you for contributing to 100 Days of Data Engineering! 🚀**


