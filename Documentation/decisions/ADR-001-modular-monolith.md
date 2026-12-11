# ADR-001: Modular monolith with separate API and worker processes

Status: Accepted (Phase 01)

**Context.** A sale must commit order, stock, payment, ledger and outbox rows atomically. Splitting modules into services would turn that into a distributed transaction.

**Decision.** One codebase and one image. Modules own their tables and routes under `backend/src/modules/`; shared concerns live in `backend/src/platform/`. Two processes: `server.js` (HTTP) and `worker.js` (background jobs, empty until Phase 07). Shared PostgreSQL transactions are deliberate.

**Consequences.** Module boundaries are enforced by convention and review, not the network. A module may not query another module's tables directly except through documented read paths.
