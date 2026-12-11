# Phase 05 — Three Dashboards (Spendings, Orders, Earnings)

Status: CODE COMPLETE · DB integration test run pending

Follows the **Reduced System Architecture & Data Blueprint** and **Reduced MVP Implementation Roadmap** (ADR-003): all aggregations query `business_transactions` and `products` directly with zero analytics/chart tables (14 SQL tables total).

## Backend (`backend/src/modules/dashboards/`)
- `service.js` & `routes.js`, mounted at `/api/dashboards` in `backend/src/modules/routes.js`:
  - `GET /api/dashboards/spendings` (`OWNER`, `MANAGER`):
    - Daily `SUM(amount)` for `type = 'EXPENSE'` over a zero-filled `generate_series` calendar in business timezone (`Asia/Karachi` default).
    - Category breakdown (`SUM(amount)`, `COUNT(*)`, `share_pct`) ordered by spend descending.
    - Current vs previous period comparison (`total_spend`, `expense_count`, `average_expense`, `unpaid_spend`) using `BigInt` decimal math.
  - `GET /api/dashboards/orders` (all roles; branch-scoped if restricted):
    - Status chips (`COMPLETED`, `PENDING`, `CANCELLED`) with `COUNT(*)` and `SUM(amount)` for `type = 'SALE'`.
    - Daily bar (`order_count`) and line (`order_value`) series in business timezone.
    - Current vs previous period comparison (`order_count`, `order_value`, `average_order_value`, `paid_value`, `unpaid_value`).
  - `GET /api/dashboards/earnings` (`OWNER`, `MANAGER`):
    - Daily `revenue`, `cost_total`, `expenses`, `gross_profit` (`revenue - cost_total`), and `estimated_operating_earnings` (`gross_profit - expenses`) computed via `BigInt` fixed-point math.
    - Explicit `estimate_notice` (`Estimated operating earnings (not audited net profit)`), setting `is_incomplete = true` if any included `SALE` row has `has_incomplete_cost = true` and reporting `products_missing_cost_count` from `products` instead of treating missing cost as zero.
- **Query validation (`parseQuery`)**:
  - Rejects unknown query parameters, invalid calendar dates, `from > to`, ranges exceeding `366` days, cross-branch requests for branch-restricted users (`403`), non-existent `branch_id` (`400`), and invalid status/category/payment_status enums.

## Frontend (`frontend/src/`)
- `DashboardCharts.jsx`: Interactive dark/saffron SVG charts (`LineSeriesChart`, `BarSeriesChart`, `DoughnutChart`, `MultiLineAreaChart`) with hover tooltips, series toggles, and click-through events.
- `DashboardsPage.jsx`: Unified three-tab Analytics workspace (`Spendings`, `Orders`, `Earnings`) with date presets (`Today`, `7D`, `30D`, `90D`, `This month`), custom date range, branch filter, status/category filters, previous-period comparison pills, incomplete-cost alert banner, and click-through to `Orders`, `Expenses`, `Transactions`, or `Products`.
- `OrdersPage.jsx`, `ExpensesPage.jsx`, `TransactionsPage.jsx`, and `Dashboard.jsx`: Added `ANALYTICS` sidebar navigation, Overview module shortcuts, and `initialFilters` drill-through wiring.

## Exit criteria
- [x] Zero extra analytics/chart SQL tables (queries `business_transactions` and `products` directly)
- [x] Spendings, Orders, and Earnings endpoints with `Asia/Karachi` business-day boundaries, previous-period comparison, and `BigInt` math
- [x] Incomplete cost price detection (`is_incomplete`, `products_missing_cost_count`) instead of treating missing cost as zero
- [x] Interactive SVG charts with hover values, filters, and click-through to source transactions
- [x] Unit & mocked-API validation tests (`npm test -w backend`) and Vite production build (`npm run build -w frontend`) passing
- [ ] Run `RUN_DB_TESTS=1` for `test/dashboards.test.js` against migrated PostgreSQL
