# Catalog, Inventory & Business Parties

## 1. Abstract
This module manages the business's sellable catalog and operational master data: categories, units of measure, products, price history, stock locations, current stock, customers, and suppliers. These records are tenant-owned and are consumed by order, expense, marketplace, and dashboard workflows.

**Source of truth:** `backend/src/modules/catalog/`, `backend/src/modules/parties/`, `Database/005_catalog_parties.sql`, `Database/009_products_current_stock.sql`, and related migrations.

## 2. Architecture
- **Catalog router:** mounted under `/api/catalog`; each catalog resource is tenant-scoped.
- **Categories/units/stock locations:** reusable master data belongs to one business. Resource routers share the platform resource helper and validation layer.
- **Products:** product records reference tenant-owned categories and units. SKU and barcode uniqueness are scoped to the business. Product price changes preserve price-history records. Stock adjustments are explicit operations.
- **Inventory model:** the MVP stores current stock on `products.current_stock`; it does not implement a full movement ledger or multi-warehouse inventory accounting. Stock location is used for operational/branch context.
- **Parties:** customers and suppliers are separate tenant-owned records. Customer data is used in sales/orders and customer-facing marketplace identity; suppliers are business-side records.
- **Database integrity:** composite tenant-aware foreign keys prevent a product/customer/etc. from referencing a parent record in another business. Money and quantities use PostgreSQL NUMERIC and decimal-string transport.

## 3. API & Endpoints
Base prefix: `/api`. All endpoints below require authenticated tenant context (`X-Business-Id`).

| Resource | Methods / endpoints |
|---|---|
| Categories | `GET/POST /api/catalog/categories`; `GET/PATCH /api/catalog/categories/:id` |
| Units | `GET/POST /api/catalog/units`; `GET/PATCH /api/catalog/units/:id` |
| Products | `GET/POST /api/catalog/products`; `GET/PATCH /api/catalog/products/:id` |
| Product price history | `GET /api/catalog/products/:id/price-history` |
| Stock adjustment | `POST /api/catalog/products/:id/adjust-stock` |
| Stock locations | `GET/POST /api/catalog/stock-locations`; `GET/PATCH /api/catalog/stock-locations/:id` |
| Customers | `GET/POST /api/parties/customers`; `GET/PATCH /api/parties/customers/:id` |
| Suppliers | `GET/POST /api/parties/suppliers`; `GET/PATCH /api/parties/suppliers/:id` |

List endpoints use validated pagination/filter query schemas as implemented by each resource. Create/update bodies are schema-validated; consult the corresponding route file for the exact fields supported by the current branch.

## 4. Validation & Security
- Product SKU is required and normalized to uppercase; SKU/barcode uniqueness conflicts are mapped to readable client errors.
- Product names, descriptions, prices, barcode, category and unit references are validated before persistence.
- Category and unit references must belong to the same business; database composite foreign keys reinforce this.
- Prices cannot be negative. Quantity values use fixed-point decimal handling; do not convert currency or inventory quantities to JavaScript floating-point values for arithmetic.
- Stock adjustments require valid signed/positive quantities and are recorded through the explicit adjustment route; prevent silent direct edits to stock.
- Customer/supplier IDs are UUID-validated and all reads/writes must retain tenant filters.
- Branch/stock-location restrictions are applied where the selected membership is branch-limited.
- Never use a client-provided business ID as the authority for ownership; derive it from verified tenant context.

## 5. Testing & Verification
Existing tests most relevant to this module include `api-validation.test.js`, `tenant-isolation.test.js`, and transaction tests that exercise stock effects.

Verify:
1. A product cannot reference a category or unit from another business.
2. Duplicate SKU/barcode returns a conflict rather than an unhandled database error.
3. Negative prices and invalid decimal precision are rejected.
4. Stock adjustment changes current stock by the expected exact decimal amount.
5. Product price updates preserve price-history behavior.
6. Customer and supplier list/detail/update operations cannot cross tenant boundaries.
7. Branch-restricted users cannot affect stock or parties outside their permitted scope.
8. Resource list filters reject unknown query keys and invalid pagination.
