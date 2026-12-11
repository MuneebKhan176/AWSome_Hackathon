# Database Migrations Module — Abstract

## Purpose
Owns PostgreSQL connectivity, numbered SQL migrations, schema constraints, tenant isolation and the dedicated Support Agent reader identity.

## Implementation location
`Database/ and backend/src/platform/database/`

## Scope and boundaries
This document describes the module as it exists in the current main branch. Cross-module authorization and shared infrastructure are documented separately; this module must use those contracts rather than bypass them.

## Current status
Implemented unless a limitation or coverage gap is explicitly identified in the architecture or tests document.
