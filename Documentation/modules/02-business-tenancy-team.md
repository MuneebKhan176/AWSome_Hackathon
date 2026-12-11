# Business Onboarding, Tenancy & Team Management

## 1. Abstract
This module creates and manages organizations, their primary branch, settings, memberships, role assignments, branch access, payment-account configuration, and payment focal approvers. A user may belong to multiple businesses; business data is isolated by the selected business context.

**Source of truth:** `backend/src/modules/businesses/`, `backend/src/platform/tenancy/`, tenant SQL migrations in `Database/`, and the business/team frontend flows.

## 2. Architecture
- **Onboarding:** `POST /api/businesses` creates a business and calls `bootstrapBusiness`. The bootstrap transaction creates business settings, the primary branch, default stock location, default units, and the creator's OWNER membership together.
- **Business selection:** `GET /api/businesses` lists only businesses where the authenticated user has an ACTIVE membership. The client selects one and sends its UUID in `X-Business-Id`.
- **Current context:** tenant middleware validates membership and derives role and optional branch restriction. Branch-restricted memberships are constrained to their assigned branch for supported branch-scoped operations.
- **Settings:** business profile and business settings are separate resources. Preferences hold extensible public-profile metadata and store-payment configuration; known preference fields are still parsed and validated explicitly.
- **Branches/memberships:** dedicated route modules manage branch records and team membership. OWNER is the business administrator; MANAGER/CASHIER/STAFF capabilities are enforced by each route.
- **Payment configuration:** wallet/bank accounts and focal approver IDs are stored in `business_settings.preferences`. Only OWNER configures them. Focal approvers must be active members of the same business.
- **Audit:** profile/settings/payment configuration mutations write audit records.

## 3. API & Endpoints
Base prefix: `/api`. Authenticated routes require a Bearer JWT. Tenant routes additionally require `X-Business-Id`.

| Method | Endpoint | Purpose / access |
|---|---|---|
| GET | `/api/businesses` | List caller's active business memberships |
| POST | `/api/businesses` | Create business; creator becomes OWNER |
| GET | `/api/business` | Read selected business |
| PATCH | `/api/business` | Update business profile; OWNER |
| GET | `/api/business/settings` | Read settings |
| PATCH | `/api/business/settings` | Update settings/preferences; OWNER |
| GET | `/api/business/branches` | List branches |
| POST | `/api/business/branches` | Create branch; role policy enforced by branch module |
| PATCH | `/api/business/branches/:id` | Update branch; role/branch policy enforced |
| GET | `/api/business/members` | List business members |
| POST | `/api/business/members` | Add/invite a member; role policy enforced |
| PATCH | `/api/business/members/:userId` | Update membership/role/status |
| GET | `/api/business/payment-accounts` | List active payment accounts; `include_inactive` query optionally includes inactive |
| POST | `/api/business/payment-accounts` | Add account; OWNER |
| PATCH | `/api/business/payment-accounts/:accountId` | Update account; OWNER |
| GET | `/api/business/payment-focals` | Read focal approvers and current user's approval capability |
| PUT | `/api/business/payment-focals` | Replace focal approver user IDs; OWNER |

The business route currently enforces a maximum of 10 actively owned businesses per user and 25 payment accounts per business. Account uniqueness is checked by provider plus normalized account number. Payment focal lists are de-duplicated and limited to 50 UUIDs.

## 4. Validation & Security
- Business display name is 2–160 characters; legal name is capped at 200; business type is restricted to the supported enum; currency is a three-letter uppercase code; timezone must be valid.
- Branch, city, province, locale, daily close time, credit days, stock threshold, and preferences have bounded schemas.
- Public phone/WhatsApp, email, website, address, logo and QR S3 keys are validated. Logo keys must belong to the tenant's `logos` namespace and be PNG/JPEG.
- Payment account provider must be a supported wallet provider; label/title/number lengths and account-number character set are validated. Duplicate provider/number combinations return conflict.
- Only active members may be assigned as payment focal approvers.
- OWNER-only mutations must remain server-enforced; hiding controls in the UI is not authorization.
- A branch-restricted membership must not read or mutate records outside its branch.
- Do not expose private account data to public business-profile endpoints.

## 5. Testing & Verification
Test business onboarding as one atomic operation: business, settings, branch, stock location, units, and OWNER membership must either all exist or all roll back.
Verify:
1. `GET /businesses` returns only active memberships for the caller.
2. A non-member cannot select a business by guessing its UUID.
3. OWNER can update business/settings; MANAGER and other roles cannot bypass OWNER-only rules.
4. Branch-scoped members cannot cross branch boundaries.
5. Duplicate payment account provider/number is rejected after normalization.
6. Inactive or foreign-business focal approvers are rejected.
7. Limits (10 owned businesses, 25 payment accounts, 50 focal IDs) are enforced.
8. Audit events are recorded for successful settings and payment configuration changes.
