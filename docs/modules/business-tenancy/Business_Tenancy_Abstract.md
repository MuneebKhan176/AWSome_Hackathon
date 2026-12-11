# Business Tenancy Module — Abstract

## Purpose
Owns business profiles, settings, branches, memberships, role permissions, and verified tenant request context. A client-supplied business ID never grants access by itself.

## Implementation location
`backend/src/platform/tenancy and backend/src/modules/businesses`

## Scope and boundaries
This document describes the module as it exists in the current main branch. Cross-module authorization and shared infrastructure are documented separately; this module must use those contracts rather than bypass them.

## Current status
Implemented unless a limitation or coverage gap is explicitly identified in the architecture or tests document.
