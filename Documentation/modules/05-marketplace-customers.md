# Customer Marketplace & Public Business Discovery

## 1. Abstract
The marketplace is the customer-facing discovery and purchasing surface. Customers can browse public organizations and their listings, inspect business/product information, place orders, view their own order activity, and submit product feedback where supported. Business onboarding and customer identity are separate: businesses do not create customer accounts on behalf of buyers.

**Source of truth:** `backend/src/modules/marketplace/`, `frontend/src/CustomerDashboard.jsx`, `frontend/src/BusinessProfilePage.jsx`, `frontend/src/api.js`, and customer-marketplace SQL migrations.

## 2. Architecture
- **Public discovery:** marketplace routes expose only businesses with public profiles enabled and active/public listings. Public visibility is distinct from authenticated tenant access.
- **Customer identity:** a signed-in customer is resolved from the existing authentication identity and customer profile. The customer role is selected at registration/onboarding; server-side authorization must verify it on customer-only routes.
- **Storefront:** business profile and catalog views expose the fields intended for public consumption; private settings, internal team data, and tenant-only records remain hidden.
- **Purchasing:** customer checkout creates an order through marketplace services. Order ownership is tied to the authenticated customer; the client cannot substitute another customer ID.
- **Reviews:** product feedback is tied to a verified purchase/eligible customer and the relevant product/business relationship according to service rules.
- **Separation from ERP:** marketplace purchase records are integrated with the business's transaction/order domain without allowing a customer to use business-owner endpoints.

## 3. API & Endpoints
Mounted under `/api/marketplace`. The router handles public discovery and authenticated customer operations; customer routes enforce the customer identity/ownership rules in the route and service layer.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/marketplace/dashboard` | Customer dashboard summary |
| GET | `/api/marketplace/businesses` | Discover public businesses |
| GET | `/api/marketplace/businesses/:slug` | Public storefront/profile |
| GET | `/api/marketplace/businesses/:slug/support` | Public entry point for business customer support |
| GET | `/api/marketplace/businesses/:slug/products` | Browse public listings |
| POST | `/api/marketplace/businesses/:slug/product-images` | Upload product image through the marketplace flow |
| POST | `/api/marketplace/businesses/:slug/payment-proof-upload` | Create payment-proof upload flow |
| POST | `/api/marketplace/businesses/:slug/payment-proof-upload/raw` | Raw payment-proof upload path |
| POST | `/api/marketplace/businesses/:slug/orders` | Place an order with the selected business |
| GET | `/api/marketplace/orders` | List the authenticated customer's orders |
| GET | `/api/marketplace/orders/:id` | Read one customer-owned order |
| GET | `/api/marketplace/businesses/:slug/products/:productId/reviews` | List product reviews |
| POST | `/api/marketplace/orders/:orderId/reviews` | Submit review for an eligible order |

The marketplace router is mounted before tenant middleware in `backend/src/modules/routes.js`; this is intentional for public discovery and customer-specific authentication. Do not add `X-Business-Id` as a substitute for customer ownership checks.

## 4. Validation & Security
- Public discovery must filter on explicit public-profile/listing visibility and must not serialize internal settings or payment focal data.
- Customer-only routes must verify authenticated customer role and ownership of the requested order/review.
- Validate business slug, product/order UUIDs, quantity, contact fields, review rating and review text using route-specific schemas.
- Checkout must re-check product availability, business status, price and requested quantity server-side; never trust totals or stock sent by the browser.
- Prevent IDOR by verifying customer ownership for every order/detail/action request.
- Reviews must be constrained to the intended product/business and enforce the service's purchase/eligibility rule; reject duplicate or invalid review submissions as defined by the implementation.
- Rate-limit or otherwise protect public endpoints against scraping/abuse at the deployment edge where configured.
- Do not disclose private business or customer data in public profile responses.

## 5. Testing & Verification
The marketplace must be tested as a role-separated flow:
1. Anonymous visitor can discover only businesses with public profiles enabled.
2. Hidden/inactive businesses and private listings are not returned.
3. Customer can open a public storefront and browse its public catalog.
4. Customer checkout rejects unavailable products, invalid quantities and stale/forged prices.
5. A customer cannot read or mutate another customer's order by changing an ID.
6. Business-owner APIs reject customer-role accounts; customer APIs reject business-only identities where required.
7. Review creation enforces rating bounds, ownership/eligibility and duplicate rules.
8. Public responses do not leak internal settings, team membership, payment account or tenant-only fields.

Run API tests with `npm test -w backend`; add/extend route-level integration tests for marketplace ownership and visibility when changing these contracts. For exact request fields and any additional endpoint, inspect `backend/src/modules/marketplace/routes.js` and `service.js` before documenting a change.
