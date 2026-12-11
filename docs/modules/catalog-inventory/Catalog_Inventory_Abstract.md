# Catalog Inventory Module — Abstract

## Purpose
Manages categories, units, products, price history, stock locations, and simple current stock. Inventory is a current quantity, not a perpetual movement ledger.

## Implementation location
`backend/src/modules/catalog and backend/src/platform/math/decimal.js`

## Scope and boundaries
This document describes the module as it exists in the current main branch. Cross-module authorization and shared infrastructure are documented separately; this module must use those contracts rather than bypass them.

## Current status
Implemented unless a limitation or coverage gap is explicitly identified in the architecture or tests document.
