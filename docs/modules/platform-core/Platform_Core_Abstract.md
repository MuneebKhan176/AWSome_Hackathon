# Platform Core Module — Abstract

## Purpose
Shared runtime primitives: HTTP request context/errors/validation, database scopes, audit, health, exact decimals, logging, S3 abstraction and support realtime notifications.

## Implementation location
`backend/src/platform/`

## Scope and boundaries
This document describes the module as it exists in the current main branch. Cross-module authorization and shared infrastructure are documented separately; this module must use those contracts rather than bypass them.

## Current status
Implemented unless a limitation or coverage gap is explicitly identified in the architecture or tests document.
