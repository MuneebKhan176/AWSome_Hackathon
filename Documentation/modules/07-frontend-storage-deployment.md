# Frontend, Media Storage & Deployment Runtime

## 1. Abstract
This module documents the React customer/business interfaces, API client boundary, private media handling, and container deployment. The frontend is a browser client; authorization and business rules remain enforced by the backend. Production runs the frontend/API/support-agent as containers while PostgreSQL remains on Amazon RDS.

**Source of truth:** `frontend/`, `backend/src/platform/storage/`, `docker-compose.yml`, `frontend/nginx.conf`, `backend/Dockerfile`, `support-agent/Dockerfile`, and environment examples.

## 2. Architecture
- **Frontend:** React + Vite + Tailwind. `frontend/src/main.jsx` mounts the application; pages/components include business dashboard, customer dashboard, storefront, orders, expenses, analytics, transactions, and support panels.
- **API client:** `frontend/src/api.js` centralizes HTTP calls and authentication/business context handling. Keep API base paths and error handling centralized rather than scattering raw fetch logic across screens.
- **Business context:** the selected business UUID is sent as `X-Business-Id`; the backend validates membership. Customer marketplace calls use customer identity/ownership, not a business selector as authorization.
- **Media storage:** private files live in S3. Backend storage routes issue short-lived presigned uploads/views and validate that object keys belong to the selected tenant and permitted prefix. The browser uploads directly to S3 only after obtaining a valid presign.
- **Reverse proxy:** production frontend Nginx serves the static app and proxies API/WebSocket/upgrade traffic as configured. Do not expose the Node API or PostgreSQL ports publicly.
- **Containers:** root Compose includes frontend, backend, one-shot database migration, one-shot support-reader initialization, and optional support-agent. PostgreSQL runs on private RDS, not in the production Compose stack.
- **Email/async/monitoring:** AWS services are configured as deployment integrations where enabled (S3 private media; SQS/DLQ + Lambda + SES for asynchronous email; CloudWatch monitoring). Do not assume an integration is active solely because it appears in an architecture plan—verify environment and deployed resources.

## 3. API & Endpoints
### Private file APIs — `/api/files` (authenticated tenant)
| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/files/presign-upload` | Request a tenant-scoped S3 upload URL |
| POST | `/api/files/upload` | Backend-mediated upload path where configured |
| GET | `/api/files/presign-view` | Create a temporary view URL for one authorized key |
| POST | `/api/files/presign-views` | Batch temporary view URLs |

### Runtime endpoints
| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | API liveness |
| GET | `/api/health/ready` | API/database readiness |

The frontend uses the API routes documented in the other module files. Internal service ports and container DNS names are deployment details and must not become public browser endpoints.

## 4. Validation & Security
- Validate S3 key prefixes against the selected business and allowed purpose (for example, logos, product images, payment proofs, support documents, or chat media).
- Validate content type, extension, size, and expected upload purpose on the server; browser-provided MIME type alone is not a security boundary.
- Presigned URLs must be short-lived and scoped to a single permitted object/action. Do not expose bucket credentials to the browser.
- View URLs must be issued only after checking the requesting user's tenant/record authorization.
- Never commit `.env`, RDS CA private material, AWS access keys, JWT secrets, internal tokens, or PEM private keys.
- Keep RDS private; allow TCP 5432 only from the EC2 security group. Do not publish backend port 5000 or database port 5432.
- Keep support-agent isolated and pass only its read-only DB credentials plus internal token; API master credentials remain in backend env only.
- Use health checks and startup dependencies carefully: database migration must complete before API starts; support-agent availability must not gate the core backend.
- Frontend controls are convenience only. All permissions, ownership, validation and tenant scoping must be repeated by backend APIs.

## 5. Testing & Verification
Existing automated checks: frontend build via `npm run build -w frontend` (if configured in the current package scripts), backend tests via `npm test -w backend`, and support-agent tests via its package scripts.

Deployment verification:
1. Build and start containers with `docker compose up -d --build`.
2. Inspect `docker compose ps -a` and logs for migration and support-reader initialization.
3. Confirm `curl http://127.0.0.1:5000/api/health/ready` from the host/container network as appropriate.
4. Verify frontend Nginx can proxy API requests and upgrade connections.
5. Upload an allowed tenant file, confirm the object is in the intended S3 prefix, and confirm an unauthorized tenant cannot obtain a view URL.
6. Confirm expired presigned URLs stop working and no bucket credentials appear in browser assets.
7. Stop support-agent and verify the main API and non-AI features remain available.
8. Confirm RDS is not publicly reachable and no private secret appears in tracked files or logs.
