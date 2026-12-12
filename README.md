# Karobar — Business Operations & Commerce Platform

<p align="center">
  <img src="https://img.shields.io/badge/AWSome%20Build%20Hackathon-1.0-232F3E?style=for-the-badge&logo=amazonaws&logoColor=white" alt="AWSome Build Hackathon 1.0" />
  <img src="https://img.shields.io/badge/Project-Karobar-0D9488?style=for-the-badge" alt="Karobar" />
  <img src="https://img.shields.io/badge/Architecture-Modular%20Monolith-475569?style=for-the-badge" alt="Modular monolith" />
</p>

<p align="center">
  <strong>A practical business workspace for managing operations, sales, inventory, customers and business communication in one place.</strong>
  <br />
  Built for <strong>AWSome Build Hackathon 1.0 · GIKI</strong>
</p>

<p align="center">
  <a href="#-what-is-karobar">Overview</a> ·
  <a href="#-product-modules">Modules</a> ·
  <a href="#-architecture">Architecture</a> ·
  <a href="#-aws-architecture--service-mapping">AWS Mapping</a> ·
  <a href="#-run-locally">Run Locally</a> ·
  <a href="#-documentation">Documentation</a>
</p>

---

## Contents

<details>
<summary><strong>Open the README navigation</strong></summary>

- [What is Karobar?](#-what-is-karobar)
- [The Problem](#-the-problem)
- [What Karobar Provides](#-what-karobar-provides)
- [Screenshots](#-screenshots)
- [Technology Stack](#-technology-stack)
- [Product Modules](#-product-modules)
- [Architecture](#-architecture)
- [AWS Architecture & Service Mapping](#-aws-architecture--service-mapping)
- [Security & Data Design](#-security--data-design)
- [Repository Structure](#-repository-structure)
- [Run Locally](#-run-locally)
- [Docker Deployment](#-docker-deployment)
- [Environment Configuration](#-environment-configuration)
- [Testing & CI](#-testing--ci)
- [API Overview](#-api-overview)
- [Project Documentation](#-documentation)
- [Implementation Status](#-implementation-status)
- [Contributing](#-contributing)
- [License](#-license)

</details>

## 💡 What is Karobar?

**Karobar** (also referred to as KarobarPulse in the project documentation) is a multi-business operations and commerce platform. It brings everyday business workflows—catalog management, inventory, sales, expenses, payments, customer orders, analytics and communication—into a unified workspace.

A business can manage its internal operations while also presenting a public storefront to customers. Business owners can communicate with other business owners, and customers can contact a store through a separate support workflow.

The platform is built as a **Node.js modular monolith**, with a React frontend, PostgreSQL as its system of record, private Amazon S3 object storage and a separately isolated AI support service.

> **Project scope:** This repository is an evolving hackathon/MVP implementation. The implementation status below distinguishes code that exists from AWS integrations and deployment steps that are still pending verification.

## 🎯 The Problem

Small and growing businesses often manage their operations across disconnected tools, spreadsheets, messaging apps and manual records. This creates several problems:

- **Fragmented operations:** products, customers, suppliers, orders and expenses are maintained separately.
- **Limited financial visibility:** owners struggle to understand sales, spending, earnings and outstanding payments in one view.
- **Inventory mistakes:** manual stock updates can cause incorrect availability and inconsistent order fulfilment.
- **Disconnected commerce:** customers have no consistent way to discover businesses, browse products and follow their orders.
- **Scattered communication:** business-to-business conversations and customer support are mixed into general messaging channels.
- **Repetitive support:** customers ask common questions, while business-specific policies are difficult to retrieve consistently.

## ✨ What Karobar Provides

| Business need | Karobar's approach |
|---|---|
| Run day-to-day operations | Business profiles, branches, team roles and settings |
| Organize products and stock | Catalog, categories, units, suppliers, customers and stock controls |
| Track business activity | Sales, expenses, payment states and transaction history |
| Understand performance | Spending, orders, earnings and wallet dashboards |
| Reach customers | Public business profiles, product listings and customer ordering |
| Communicate with other businesses | Owner-only B2B live chat |
| Support customers | Business inbox, customer conversations and human escalation |
| Answer policy questions | Organization-specific policy assistant grounded in uploaded PDF content |

## 🖼️ Screenshots

Screenshots will be added here as the interface captures are prepared. The layout below is ready for replacement—add images under `docs/assets/screenshots/` and update the paths.

<!--
Recommended screenshots:
1. docs/assets/screenshots/landing-page.png
2. docs/assets/screenshots/business-dashboard.png
3. docs/assets/screenshots/catalog-inventory.png
4. docs/assets/screenshots/orders-and-payments.png
5. docs/assets/screenshots/analytics.png
6. docs/assets/screenshots/customer-marketplace.png
7. docs/assets/screenshots/b2b-live-chat.png
8. docs/assets/screenshots/customer-support.png
-->

| Landing page | Business dashboard |
|---|---|
| _Screenshot coming soon_ | _Screenshot coming soon_ |
| Catalog & inventory | Orders & payments |
| _Screenshot coming soon_ | _Screenshot coming soon_ |
| Marketplace | Support & communication |
| _Screenshot coming soon_ | _Screenshot coming soon_ |

## 🧰 Technology Stack

The following technologies are reflected in the current repository and deployment configuration.

### Frontend

<p>
  <a href="https://react.dev/"><img alt="React" src="https://img.shields.io/badge/React-19-149ECA?style=for-the-badge&logo=react&logoColor=white"></a>
  <a href="https://vite.dev/"><img alt="Vite" src="https://img.shields.io/badge/Vite-6-646CFF?style=for-the-badge&logo=vite&logoColor=white"></a>
  <a href="https://tailwindcss.com/"><img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind%20CSS-4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white"></a>
  <a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript"><img alt="JavaScript" src="https://img.shields.io/badge/JavaScript-ES202x-F7DF1E?style=for-the-badge&logo=javascript&logoColor=111827"></a>
</p>

- **React 19** — component-based application UI.
- **Vite 6** — frontend development and production build tooling.
- **Tailwind CSS 4** — utility-first styling.
- **Nginx** — serves the production frontend and reverse-proxies API traffic.

### Backend & data

<p>
  <a href="https://nodejs.org/"><img alt="Node.js" src="https://img.shields.io/badge/Node.js-22-339933?style=for-the-badge&logo=nodedotjs&logoColor=white"></a>
  <a href="https://expressjs.com/"><img alt="Express" src="https://img.shields.io/badge/Express-5-111827?style=for-the-badge&logo=express&logoColor=white"></a>
  <a href="https://www.postgresql.org/"><img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-17-4169E1?style=for-the-badge&logo=postgresql&logoColor=white"></a>
  <a href="https://jwt.io/"><img alt="JWT" src="https://img.shields.io/badge/JWT-HS256-000000?style=for-the-badge&logo=jsonwebtokens&logoColor=white"></a>
</p>

- **Node.js 22** — API and worker runtime.
- **Express 5** — HTTP API and middleware.
- **PostgreSQL 17** — relational system of record; production database runs on Amazon RDS.
- **JWT (HS256)** — existing authentication contract.
- **node-postgres (pg)** — PostgreSQL connectivity.
- **BigInt fixed-point arithmetic** — avoids JavaScript floating-point errors in money and quantity calculations.

### AI support service

<p>
  <a href="https://ai.google.dev/"><img alt="Google Gemini" src="https://img.shields.io/badge/Google%20Gemini-AI%20API-4285F4?style=for-the-badge&logo=googlegemini&logoColor=white"></a>
  <a href="https://www.npmjs.com/package/pdf-parse"><img alt="pdf-parse" src="https://img.shields.io/badge/pdf--parse-PDF%20Extraction-B91C1C?style=for-the-badge"></a>
</p>

- **Google Gemini API** — answer generation and embedding generation for retrieval.
- **Retrieval-augmented generation (RAG)** — retrieves platform FAQ/knowledge or the selected business's policy passages before generating an answer.
- **pdf-parse** — extracts selectable text from uploaded policy PDFs.
- **Lexical fallback** — retrieval can continue when embedding generation is unavailable.

### Infrastructure & delivery

<p>
  <a href="https://aws.amazon.com/ec2/"><img alt="Amazon EC2" src="https://img.shields.io/badge/Amazon%20EC2-Compute-FF9900?style=for-the-badge&logo=amazonec2&logoColor=white"></a>
  <a href="https://aws.amazon.com/rds/postgresql/"><img alt="Amazon RDS" src="https://img.shields.io/badge/Amazon%20RDS-PostgreSQL-527FFF?style=for-the-badge&logo=amazonrds&logoColor=white"></a>
  <a href="https://aws.amazon.com/s3/"><img alt="Amazon S3" src="https://img.shields.io/badge/Amazon%20S3-Object%20Storage-569A31?style=for-the-badge&logo=amazons3&logoColor=white"></a>
  <a href="https://www.docker.com/"><img alt="Docker" src="https://img.shields.io/badge/Docker-Compose-2496ED?style=for-the-badge&logo=docker&logoColor=white"></a>
  <a href="https://github.com/features/actions"><img alt="GitHub Actions" src="https://img.shields.io/badge/GitHub%20Actions-CI-2088FF?style=for-the-badge&logo=githubactions&logoColor=white"></a>
</p>

- **Amazon EC2** — application hosting.
- **Amazon RDS for PostgreSQL** — managed relational database.
- **Amazon S3** — private business media and policy document storage.
- **Docker & Docker Compose** — repeatable multi-container deployment.
- **GitHub Actions** — automated test and build workflows.

## 🧩 Product Modules

The modules below describe the implemented product areas, not separate microservices. Most business functionality runs inside the same Express API and shares tenant, validation, database and audit infrastructure.

<details open>
<summary><strong>01 · Platform foundation, authentication & security</strong></summary>

- Existing signup/login and HS256 JWT authentication integration.
- User identity mapping and business-tenant context resolution.
- Role-based access for OWNER, MANAGER, CASHIER and STAFF.
- Shared request validation, error handling, health checks and request/correlation IDs.
- Tenant-aware database transactions, audit logging and explicit tenant filters.

**Problem solved:** provides a consistent security and authorization foundation so business data is scoped to the correct organization and user permissions.

**AWS:** EC2 hosts the application; RDS PostgreSQL stores identities and business data. Authentication is application-managed—Amazon Cognito is not part of the current stack.

</details>

<details>
<summary><strong>02 · Business onboarding, tenancy & team management</strong></summary>

- Create and manage businesses and business profiles.
- Automatic onboarding bootstrap for primary branch, settings, default units and stock location.
- Multiple businesses per user, active memberships and role assignment.
- Branch-aware access restrictions.
- Business settings, payment accounts and payment focal approvers.

**Problem solved:** lets a business organize its people, branches and operating configuration without mixing its data with another business.

**AWS:** EC2 for the API runtime; RDS PostgreSQL for businesses, branches, memberships and settings.

</details>

<details>
<summary><strong>03 · Catalog, inventory & business parties</strong></summary>

- Product catalog, categories and units of measure.
- SKU/barcode validation and product price history.
- Stock locations and current-stock tracking.
- Explicit stock adjustments.
- Customer and supplier records.

**Problem solved:** centralizes the records required to sell products, manage availability and maintain customer/supplier information.

**AWS:** EC2 for business logic; RDS PostgreSQL for catalog, parties and stock. S3 supports product images and other permitted business media.

**Scope note:** inventory currently uses a simple current-stock model; it is not a full warehouse movement ledger.

</details>

<details>
<summary><strong>04 · Sales, orders, expenses & payments</strong></summary>

- Sales orders and expense records using a unified transaction model.
- Order completion, payment recording and payment state transitions.
- Digital wallet payment proof submission, approval, rejection and resubmission.
- Fulfilment status and tracking information.
- Idempotency support for retried transaction creation.
- Exact decimal handling for monetary values and quantities.
- Cancellation rules and stock restoration safeguards.

**Problem solved:** replaces disconnected sales and expense records with traceable workflows and controlled financial state changes.

**AWS:** EC2 runs the API; RDS PostgreSQL stores transactions and payment state; S3 stores permitted payment-proof and receipt files.

</details>

<details>
<summary><strong>05 · Dashboards, analytics & audit history</strong></summary>

- Spending analytics.
- Orders and order-state summaries.
- Earnings analytics.
- Wallet/payment analytics with role-aware access.
- Audit history for important business changes.

**Problem solved:** gives owners and authorized team members a consolidated view of business activity and financial performance.

**AWS:** EC2 executes API queries; RDS PostgreSQL is the source for dashboard aggregates and audit records. No separate analytics warehouse is currently configured.

</details>

<details>
<summary><strong>06 · Customer marketplace & public business discovery</strong></summary>

- Public business discovery and storefront profiles.
- Public product listings.
- Customer dashboard and customer-owned order history.
- Customer checkout and order placement.
- Product reviews where eligibility rules are met.
- Customer identity and business-owner permissions remain separate.

**Problem solved:** connects business storefronts to customers while preserving the boundary between customer and business operations.

**AWS:** EC2 hosts marketplace APIs; RDS PostgreSQL stores businesses, listings, customer records and orders; S3 stores product media and payment proof objects.

</details>

<details>
<summary><strong>07 · B2B live chat</strong></summary>

- Private conversations between business owners only.
- Owner-level access checks and participant-scoped message history.
- Message persistence in PostgreSQL.
- Tenant-scoped media upload and authorized media viewing.

**Problem solved:** gives business owners a dedicated communication channel for business-to-business coordination, separate from customer support.

**AWS:** EC2 hosts the API; RDS PostgreSQL stores conversations and messages; S3 stores chat media.

</details>

<details>
<summary><strong>08 · Customer support & organization inbox</strong></summary>

- Customer-to-business support conversations.
- Business support inbox and conversation management.
- Organization support settings and human replies.
- Human assistance requests, escalation and resolution workflows.
- A separate internal support-agent service, isolated from the main API.

**Problem solved:** gives customers a direct support channel and gives businesses a place to manage incoming requests.

**AWS:** EC2 hosts the application containers; RDS PostgreSQL stores support conversations and messages; S3 stores uploaded policy documents. The AI answer-generation integration uses the external Gemini API, not an AWS AI service.

</details>

<details>
<summary><strong>09 · Organization policy assistant (RAG)</strong></summary>

- Business-specific policy PDF upload.
- Private staging and permanent policy-object storage in S3.
- PDF validation and bounded text extraction.
- Organization-scoped policy chunk retrieval.
- Gemini-powered embeddings and answer generation.
- Lexical retrieval fallback when embedding generation is unavailable.
- Safe fallback when a relevant policy passage cannot be found.
- A separate read-only PostgreSQL identity for the support-agent.

**Problem solved:** helps customers get answers based on the selected business's own policy material, rather than relying on generic or invented rules.

**AWS:** EC2 runs the isolated support-agent and backend; RDS PostgreSQL stores policy metadata/chunks and access-controlled business context; S3 stores private policy PDFs. Gemini is an external AI dependency.

**Important:** the support-agent does not receive the RDS master credentials or S3 credentials. The backend controls the internal service boundary and signed PDF access.

</details>

## 🏗️ Architecture

Karobar uses a **modular monolith** rather than deploying every feature as a separate microservice. The API and background worker share the backend codebase; the AI support-agent is a separate, isolated service because it has a different runtime and restricted database permissions.

### High-level system

```mermaid
flowchart TB
    U[Business owners and customers] --> WEB[React 19 + Vite frontend]
    WEB --> N[Nginx reverse proxy]
    N --> API[Express 5 API on Node.js]
    API --> DB[(Amazon RDS PostgreSQL)]
    API --> S3[(Private Amazon S3)]
    API --> AGENT[Internal support-agent]
    AGENT --> DB
    AGENT --> GEMINI[Google Gemini API]
    API -- short-lived signed URL --> AGENT
    AGENT -. reads PDF through signed HTTPS URL .-> S3
    WORKER[Separate worker process]
    EC2[Amazon EC2] -. hosts .-> N
    EC2 -. hosts .-> API
    EC2 -. hosts .-> AGENT
    EC2 -. hosts .-> WORKER
```

### Production container layout

The root `docker-compose.yml` defines these containers/jobs:

| Container/service | Responsibility |
|---|---|
| `frontend` | Nginx serves the built React application and proxies API traffic |
| `backend` | Express API on internal port 5000 |
| `db-migrate` | One-shot PostgreSQL migration job |
| `db-support-user-init` | One-shot setup for the isolated read-only support DB identity |
| `support-agent` | Internal AI/customer-support service on port 7100 |
| PostgreSQL | Runs separately on Amazon RDS, not as a production Compose database |

The backend is gated on successful migrations. The support-agent is not a dependency of the main API, so an AI service outage should not prevent core business APIs from starting. The worker entrypoint currently provides startup checks, a database heartbeat and graceful shutdown; its job-handler list is empty, so asynchronous business jobs are not yet active.

### Request and tenant boundary

1. The API verifies the caller's existing JWT.
2. The tenant middleware resolves the selected business from an active membership.
3. Role and optional branch restrictions are added to the request context.
4. Validation runs before business logic.
5. Tenant-scoped database work runs inside a transaction with explicit business filters.
6. PostgreSQL row-level security and tenant-aware foreign keys provide additional safeguards.
7. Important writes record audit events in the same transaction where implemented.

## ☁️ AWS Architecture & Service Mapping

This section maps the AWS services to the actual application modules. It deliberately separates services used by the current architecture from roadmap integrations.

### AWS services in the current deployment/design

| AWS service | Role in Karobar | Modules using it |
|---|---|---|
| **Amazon EC2** | Hosts the Docker Compose application runtime: Nginx/frontend, API, worker process and support-agent container. | Platform, business operations, catalog, transactions, dashboards, marketplace, chat and support |
| **Amazon RDS for PostgreSQL** | Managed relational system of record for application, tenant, transaction, marketplace, chat and support data. | All data-backed modules |
| **Amazon S3** | Private object storage for business media, product images, payment proofs, receipts, chat media and policy PDFs. Backend issues scoped presigned upload/view URLs. | Catalog, transactions, marketplace, B2B chat, support and policy assistant |

### Module-to-AWS mapping

| Product module | Compute / application runtime | Database | Object storage / other |
|---|---|---|---|
| Platform & security | EC2 | RDS PostgreSQL | — |
| Business & team management | EC2 | RDS PostgreSQL | — |
| Catalog & inventory | EC2 | RDS PostgreSQL | S3 for product images |
| Sales, expenses & payments | EC2 | RDS PostgreSQL | S3 for payment proofs/receipts |
| Dashboards & audit | EC2 | RDS PostgreSQL | — |
| Customer marketplace | EC2 | RDS PostgreSQL | S3 for product media/payment proofs |
| B2B live chat | EC2 | RDS PostgreSQL | S3 for chat media |
| Customer support | EC2 | RDS PostgreSQL | S3 for policy documents |
| Organization policy assistant | EC2 | RDS PostgreSQL | S3 for private PDF storage; Gemini API for AI |

### Planned AWS integrations — not currently implemented

| Service / integration | Intended purpose | Current status |
|---|---|---|
| **Amazon SQS + Dead-Letter Queue** | Buffer asynchronous order email jobs and retain failed messages for controlled retry/inspection. | Not started |
| **AWS Lambda** | Consume queued email events and perform the email-delivery step. | Not started |
| **Amazon SES** | Deliver transactional order emails. | Not started |
| **Amazon CloudWatch** | Centralized application/operational monitoring as described in the roadmap. | Not started as a dedicated monitoring phase |

> **Accuracy note:** SQS, Lambda, SES and the dedicated CloudWatch monitoring phase appear in the project roadmap, but the authoritative phase tracker marks them as not started. They are therefore not presented as live integrations. GitHub Actions is used for CI, but it is not an AWS service.

### Security boundaries for AWS resources

- Keep the RDS database private; allow PostgreSQL traffic only from the EC2 security group.
- Do not expose the backend's internal port or PostgreSQL port publicly.
- Keep the S3 bucket private and use short-lived, purpose-scoped presigned URLs.
- Validate tenant ownership and object-key prefixes before issuing upload or view URLs.
- Keep credentials and service tokens in private environment files; never commit them.
- The support-agent uses a dedicated read-only database identity and does not receive the backend's master DB password or S3 credentials. For policy PDFs, the backend supplies a short-lived signed HTTPS URL; the agent reads through that scoped URL.

## 🔐 Security & Data Design

Security and data integrity are shared platform concerns, not optional features of individual screens.

- **Authentication:** existing HS256 JWT authentication is integrated with the application platform.
- **Tenant isolation:** a business ID header selects context; it does not grant access. Active membership is checked server-side.
- **Role-based authorization:** OWNER, MANAGER, CASHIER and STAFF permissions are enforced by backend routes/services.
- **Branch restrictions:** branch-limited memberships are restricted to supported branch-scoped records and operations.
- **Database integrity:** tenant-aware composite foreign keys and explicit `business_id` filters protect relationships and queries.
- **RLS:** PostgreSQL row-level security provides additional protection. The configured RDS master login has broad privileges and may bypass RLS, so application authorization and explicit tenant predicates remain mandatory.
- **Financial precision:** money uses `NUMERIC(19,4)`; quantities use `NUMERIC(18,3)`; fixed-point BigInt operations avoid floating-point arithmetic errors.
- **Idempotency:** supported transaction creation endpoints can safely handle retries using idempotency keys and request hashes.
- **Auditability:** important business mutations are recorded in audit history.
- **Private files:** S3 keys are tenant-scoped; the backend validates object paths and permissions before granting access.
- **AI isolation:** the support-agent uses a read-only database identity, internal authentication and business-scoped retrieval. Missing policy context should produce a safe fallback instead of an invented answer.

## 📁 Repository Structure

```text
AWSome_Hackathon/
├── backend/
│   ├── Authentication_System/     # Existing authentication implementation
│   ├── src/
│   │   ├── modules/                # Businesses, catalog, parties, transactions,
│   │   │                           # dashboards, marketplace and support
│   │   ├── platform/               # Tenancy, database, validation, audit,
│   │   │                           # health, math, storage and observability
│   │   └── app.js
│   ├── test/                       # Backend unit and integration tests
│   ├── server.js                   # Express API entrypoint
│   └── worker.js                   # Separate worker process
├── frontend/
│   ├── src/                        # React application and pages
│   ├── Dockerfile
│   └── nginx.conf
├── Database/
│   ├── *.sql                       # Numbered PostgreSQL migrations
│   ├── migrate.js
│   └── create-support-reader.js
├── support-agent/
│   ├── agent.js                    # Answer generation and escalation logic
│   ├── knowledge.js                # FAQ and RAG retrieval
│   ├── pdf.js                      # PDF processing
│   ├── server.js                   # Internal HTTP service
│   └── test/
├── Documentation/
│   ├── architecture/
│   ├── decisions/
│   ├── modules/
│   └── progress/
├── infra/
│   └── aws/s3/                     # S3 CORS/lifecycle examples
├── .github/workflows/              # CI and validation workflows
├── docker-compose.yml
├── package.json
└── README.md
```

## 🚀 Run Locally

### Prerequisites

- Node.js **22** (Node.js 20.6+ is required by the project README; CI currently uses Node.js 22).
- npm.
- Access to a PostgreSQL database for full application workflows.
- Git.
- Docker Desktop / Docker Engine and Docker Compose (optional, for containerized local development).

### 1. Clone the repository

```bash
git clone https://github.com/MuneebKhan176/AWSome_Hackathon.git
cd AWSome_Hackathon
npm install
```

### 2. Configure the backend

```bash
cp backend/.env.example backend/.env
```

Set the required values in `backend/.env`. Generate a strong JWT secret:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Configure the PostgreSQL connection. For the production architecture, `DB_HOST` must be the endpoint of the **standard Amazon RDS for PostgreSQL DB instance**, not an Aurora cluster endpoint.

For an RDS connection, the project expects SSL configuration and the AWS RDS CA bundle:

```bash
curl -o Database/global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
```

Do not commit the resulting certificate bundle if your local policy excludes it, and never commit credentials or private keys.

### 3. Configure the support-agent (optional)

```bash
cp support-agent/.env.example support-agent/.env
```

Configure the support database connection, a dedicated `SUPPORT_DB_PASSWORD`, the same private `SUPPORT_AGENT_INTERNAL_TOKEN` in both service env files, and a Gemini API key.

The support-agent should use the dedicated read-only database identity. Do not copy the RDS master password into the support-agent environment.

### 4. Start the development processes

Run each command in a separate terminal:

```bash
# Terminal 1 — API
npm run backend

# Terminal 2 — frontend
npm run frontend

# Terminal 3 — worker (where configured)
npm run worker -w backend
```

Default development addresses:

- Frontend: http://localhost:5173
- Backend API: http://localhost:5000
- API liveness: http://localhost:5000/api/health
- API readiness: http://localhost:5000/api/health/ready

The frontend Vite configuration proxies API requests to the backend.

### Local PostgreSQL with Docker

The repository also includes a disposable local PostgreSQL Compose configuration. It is separate from the production RDS database:

```bash
# Add LOCAL_DB_PASSWORD to backend/.env first.
docker compose -f infra/compose/docker-compose.local.yml --env-file backend/.env up -d --build postgres-dev

docker compose -f infra/compose/docker-compose.local.yml --env-file backend/.env --profile maintenance run --rm db-maintenance

docker compose -f infra/compose/docker-compose.local.yml --env-file backend/.env up -d api worker

curl http://127.0.0.1:5000/api/health/ready
```

## 🐳 Docker Deployment

Production deployment uses Docker Compose on an EC2 instance, with PostgreSQL hosted separately on private Amazon RDS.

1. Clone the repository on the EC2 host.
2. Configure `backend/.env` and `support-agent/.env` using their example files.
3. Configure the RDS endpoint, SSL CA bundle, database credentials, S3 bucket/region and private support-agent settings.
4. Restrict RDS inbound TCP 5432 to the EC2 security group.
5. Ensure the EC2 instance has the required S3 permissions through its assigned IAM role or the configured credentials.
6. Build and start the services:

```bash
docker compose up -d --build
docker compose ps -a
docker compose logs -f backend db-migrate db-support-user-init support-agent
```

7. Verify API health and frontend access.
8. For later application changes:

```bash
git pull
docker compose up -d --build
```

**Deployment security:** never open ports 5000 or 5432 to the public internet. Keep the RDS master password in the backend environment only. Keep the support database password and internal token private. Never commit `.env`, AWS access keys or PEM private keys.

## ⚙️ Environment Configuration

Environment files are intentionally not included in version control. Use the templates:

- `backend/.env.example`
- `support-agent/.env.example`

| Configuration area | Examples of settings |
|---|---|
| API | `NODE_ENV`, `PORT`, `JWT_SECRET` |
| PostgreSQL | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, SSL settings |
| S3 | `S3_BUCKET`, `S3_REGION`, presigned URL TTL and upload limits |
| Worker | Worker heartbeat and concurrency configuration |
| Support-agent DB | `SUPPORT_DB_HOST`, `SUPPORT_DB_USER`, `SUPPORT_DB_PASSWORD`, SSL settings |
| Internal service auth | `SUPPORT_AGENT_INTERNAL_TOKEN` |
| AI | `GEMINI_API_KEY` and configured model settings |

The application validates required environment configuration at startup and fails fast when required values are missing or invalid. Refer to the example files and `backend/src/config/env.js` for the exact current variable names and constraints.

## 🧪 Testing & CI

Run the backend tests:

```bash
npm test -w backend
```

Build the frontend:

```bash
npm run build -w frontend
```

Run the support-agent tests:

```bash
npm install --prefix support-agent --no-package-lock --no-audit --no-fund
npm test --prefix support-agent
```

Database integration tests require a configured test database. From the `backend/` directory:

```bash
RUN_DB_TESTS=1 node --env-file=.env --test test/tenant-isolation.test.js test/transactions.test.js test/dashboards.test.js
```

GitHub Actions workflows are located in `.github/workflows/`. They currently install dependencies, run backend tests, build the frontend and run support-agent tests on pushes/pull requests targeting the configured branches.

## 🔌 API Overview

Authenticated business APIs require:

- `Authorization: Bearer <token>`
- `X-Business-Id: <business-uuid>` for tenant-scoped routes

The business ID is a tenant selector only; the API verifies active membership before granting access.

| Area | Route prefix / endpoints |
|---|---|
| Authentication | `/api/auth/signup`, `/api/auth/login`, `/api/auth/me` |
| Health | `/api/health`, `/api/health/ready` |
| Businesses & team | `/api/businesses`, `/api/business`, `/api/business/branches`, `/api/business/members` |
| Catalog | `/api/catalog/categories`, `/api/catalog/units`, `/api/catalog/products`, `/api/catalog/stock-locations` |
| Customers & suppliers | `/api/parties/customers`, `/api/parties/suppliers` |
| Sales & expenses | `/api/orders`, `/api/expenses`, `/api/transactions` |
| Analytics | `/api/dashboards/spendings`, `/api/dashboards/orders`, `/api/dashboards/earnings`, `/api/dashboards/wallets` |
| Files | `/api/files/presign-upload`, `/api/files/presign-view`, `/api/files/presign-views`, `/api/files/upload` |
| Marketplace | `/api/marketplace/*` |
| B2B live chat | `/api/live-chat/*` |
| Customer support | `/api/customer-support/*` |
| Business support inbox | `/api/support/*` |
| Audit | `/api/audit-logs` |

For complete request/response contracts, inspect the route schemas and the relevant module documentation rather than relying on this high-level index.

## 📚 Documentation

The repository contains deeper technical documentation:

- [System overview](Documentation/architecture/SYSTEM_OVERVIEW.md)
- [Repository map](Documentation/architecture/REPOSITORY_MAP.md)
- [Architecture decisions](Documentation/decisions/)
- [Module documentation](Documentation/modules/)
- [Implementation phase tracker](Documentation/progress/PHASE_STATUS.md)
- [Database setup and migrations](Database/README.md)
- [Support-agent documentation](support-agent/README.md)

## 🗺️ Implementation Status

The phase tracker is the source of truth for completion and verification. The current tracker describes Phases 01–06 as code complete, with database/deployment verification steps still required in their exit criteria. Later roadmap work is not to be treated as live functionality.

| Area | Current tracker status |
|---|---|
| Platform and repository foundation | Code complete; local Compose check pending |
| Tenant foundation and master data | Code complete; RDS migration/backup check pending |
| Orders, expenses and validation | Code complete; DB migration/integration checks pending |
| Current-stock inventory | Code complete; DB migration/integration checks pending |
| Dashboards | Code complete; DB integration checks pending |
| S3 media, wallets and payment approvals | Code complete; apply migration/configure S3/live DB verification pending |
| Asynchronous order emails (SQS, DLQ, Lambda, SES) | Not started |
| Business directory and QR | Not started |
| Dynamic UI and dedicated CloudWatch monitoring | Not started |
| Final deployment verification phase | Not started in the phase tracker |

Always check [PHASE_STATUS.md](Documentation/progress/PHASE_STATUS.md) before treating a feature or integration as production-verified.

## 🤝 Contributing

Contributions and improvements are welcome.

1. Fork the repository.
2. Create a focused feature branch.
3. Keep business rules and authorization in the backend; do not rely on frontend-only checks.
4. Preserve tenant scoping, validation, database integrity and audit behavior.
5. Add or update tests for changed behavior.
6. Run the relevant tests and frontend build.
7. Open a pull request describing the problem, implementation and verification performed.

For larger changes, review the existing architecture decisions and module documentation first.

## 📄 License

No license file is currently included in this repository. Unless a license is added, the project should be treated as **all rights reserved**; do not assume that public repository visibility grants permission to reuse or redistribute the code.

---

<p align="center">
  <strong>Karobar — Bringing business operations together.</strong>
  <br />
  Built for AWSome Build Hackathon 1.0 · GIKI
</p>
