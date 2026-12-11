# Authentication Module — Abstract

## Purpose
Existing JWT signup, login, and current-user identity. Existing auth is preserved as a compatibility boundary; it does not authorize business membership.

## Implementation location
`backend/Authentication_System`

## Scope and boundaries
This document describes the module as it exists in the current main branch. Cross-module authorization and shared infrastructure are documented separately; this module must use those contracts rather than bypass them.

## Current status
Implemented unless a limitation or coverage gap is explicitly identified in the architecture or tests document.
