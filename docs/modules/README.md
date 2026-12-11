# Module Documentation

This directory contains module-by-module documentation for the current KarobarPulse repository. Each module directory has three files:

- `<Module>_Abstract.md` — purpose, scope, responsibilities and boundaries.
- `Complete_Architecture.md` — implementation, components, flows, integrations and security contracts.
- `<Module>_Tests.md` — existing test files, commands, required scenarios and coverage gaps.

## Module index

- [Authentication](./authentication/) — `backend/Authentication_System`
- [Business Tenancy](./business-tenancy/) — `backend/src/platform/tenancy and backend/src/modules/businesses`
- [Catalog Inventory](./catalog-inventory/) — `backend/src/modules/catalog and backend/src/platform/math/decimal.js`
- [Parties](./parties/) — `backend/src/modules/parties`
- [Transactions](./transactions/) — `backend/src/modules/transactions and backend/src/platform/math/decimal.js`
- [Dashboards](./dashboards/) — `backend/src/modules/dashboards and frontend/src/DashboardsPage.jsx, DashboardCharts.jsx`
- [Marketplace](./marketplace/) — `backend/src/modules/marketplace and frontend/src/CustomerDashboard.jsx, BusinessProfilePage.jsx`
- [Live Chat](./b2b-live-chat/) — `Live Chat/`
- [Customer Support](./customer-support/) — `backend/src/modules/support and frontend/src/CustomerSupportPanel.jsx, OrganizationSupport.jsx`
- [Support Agent](./support-agent/) — `support-agent/`
- [Media Storage](./media-storage/) — `backend/src/platform/storage and Live Chat/service.js`
- [Database Migrations](./database-migrations/) — `Database/ and backend/src/platform/database/`
- [Platform Core](./platform-core/) — `backend/src/platform/`
- [Frontend](./frontend/) — `frontend/`
- [Deployment Runtime](./deployment-runtime/) — `docker-compose.yml, backend/server.js, backend/worker.js, frontend/nginx.conf`

## Documentation conventions

1. Current implementation is authoritative; roadmap features are labelled as planned or not implemented.
2. Existing architecture, ADR, phase and progress documents remain intact as historical/project-level references.
3. Test documentation explicitly distinguishes existing automated tests from recommended tests that do not yet exist.
4. Update the three module documents whenever behavior, API contracts, data ownership, security or tests change.
5. The root production Compose file is authoritative for deployed services. The worker/email roadmap must not be described as deployed until Compose and AWS resources are implemented and verified.
