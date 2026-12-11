# Sales, Expenses, Payments & Financial Dashboards

## 1. Abstract
This module implements the MVP's operational financial workflow: customer sales/orders, expenses, payment collection and approval, fulfillment, unified transaction history, and spending/earnings/orders/wallet dashboards. The system deliberately uses one `business_transactions` table for SALE and EXPENSE records rather than a large normalized accounting schema.

**Source of truth:** `backend/src/modules/transactions/`, `backend/src/modules/dashboards/`, `backend/src/platform/math/decimal.js`, and `Database/008_business_transactions.sql` plus later transaction migrations.

## 2. Architecture
- **Unified persistence:** `business_transactions.type` distinguishes SALE and EXPENSE. Sale line items/customer details are stored as validated snapshots; expense rows use fixed categories.
- **Atomic sale workflow:** order creation, stock deduction, payment state and audit changes are performed transactionally. Idempotency key and request hash are stored with the transaction to make retried creation safe.
- **State transitions:** posted transactions are not silently edited. Explicit action endpoints complete, record payment, approve/reject/resubmit proof, update fulfillment, mark expenses paid, or cancel with a reason.
- **Stock:** sale completion/deduction and cancellation restoration are guarded so stock is not deducted/restored more than once. The MVP uses `products.current_stock` and `stock_restored`, not a complete inventory ledger.
- **Payment proof:** digital wallet proof metadata is stored with the transaction. Store wallet accounts and focal approvers are configured in business settings. OWNER or assigned focal users may approve/reject as defined by the route.
- **Exact arithmetic:** money is `NUMERIC(19,4)`, quantities are `NUMERIC(18,3)`; `platform/math/decimal.js` uses BigInt fixed-point operations. Keep decimal values as strings across JSON and database boundaries.
- **Dashboards:** read-only tenant queries aggregate sales, expenses, earnings, order states and wallet/payment analytics, respecting role and branch filters.

## 3. API & Endpoints
All routes require authenticated tenant context.

### Sales / orders — `/api/orders`
| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/orders` | List/filter sales orders |
| POST | `/api/orders` | Create SALE; supports `Idempotency-Key` |
| GET | `/api/orders/:id` | Read order |
| POST | `/api/orders/:id/complete` | Complete order / apply completion workflow |
| POST | `/api/orders/:id/payment` | Record payment |
| POST | `/api/orders/:id/approve-payment` | Approve submitted payment proof |
| POST | `/api/orders/:id/reject-payment` | Reject proof with reason |
| POST | `/api/orders/:id/resubmit-payment` | Resubmit proof |
| POST | `/api/orders/:id/fulfillment` | Update fulfillment state |
| POST | `/api/orders/:id/cancel` | Cancel with required reason and applicable state rules |

### Expenses — `/api/expenses`
| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/expenses/categories` | List supported expense categories |
| GET | `/api/expenses` | List/filter expenses |
| POST | `/api/expenses` | Create EXPENSE; supports `Idempotency-Key` |
| GET | `/api/expenses/:id` | Read expense |
| POST | `/api/expenses/:id/mark-paid` | Mark expense paid |
| POST | `/api/expenses/:id/cancel` | Cancel expense with reason |

### Unified history & dashboards
| Method | Endpoint | Purpose / access |
|---|---|---|
| GET | `/api/transactions` | Unified SALE/EXPENSE history |
| GET | `/api/transactions/:id` | Read transaction |
| GET | `/api/dashboards/orders` | Order KPIs; all core roles |
| GET | `/api/dashboards/spendings` | Spending analytics; OWNER/MANAGER |
| GET | `/api/dashboards/earnings` | Earnings analytics; OWNER/MANAGER |
| GET | `/api/dashboards/wallets` | Wallet analytics; role/focal rules apply |

## 4. Validation & Security
- Require supported role per operation: order reads are available to core roles; order creation/completion/payment/cancel/fulfillment are restricted to OWNER, MANAGER, CASHIER; expense operations are OWNER/MANAGER.
- Validate order items, product IDs, quantities, prices, customer snapshots, payment method, status transition and cancellation reason using route-specific schemas.
- Require valid UUID path parameters and bounded query filters.
- Parse idempotency keys and compare request hashes. A retry with the same key and same payload replays the prior result; key reuse with a different payload must conflict.
- Use exact decimal arithmetic; never calculate totals, tax, quantity, or balances with binary floating point.
- Enforce stock availability and state-transition preconditions inside the database transaction to avoid races and double deduction/restoration.
- Payment proof approval must be limited to OWNER or configured active focal approvers; do not rely on frontend visibility.
- Preserve immutable transaction history through explicit actions and audit events; never expose a generic patch that rewrites posted financial facts.
- Branch-restricted memberships must see/change only transactions in their assigned branch.

## 5. Testing & Verification
Run the backend unit/API suite with `npm test -w backend`. Database integration coverage is available in `backend/test/transactions.test.js` and requires the configured test database.

Critical scenarios:
1. Same idempotency key + same request returns the original transaction without duplicate stock/payment effects.
2. Same key + different request hash conflicts.
3. Concurrent order completion cannot deduct stock twice.
4. Cancellation restores stock at most once and only for eligible state transitions.
5. Invalid product, quantity, price, payment method, or transition is rejected.
6. Payment proof cannot be approved by an unrelated member; rejection/resubmission follows the expected state machine.
7. Expense categories and paid/cancel transitions enforce OWNER/MANAGER access.
8. Dashboard aggregates match seeded transactions and honor date, branch, role and tenant filters.
9. Decimal tests cover precision, rounding, overflow boundaries and negative-value policy.
