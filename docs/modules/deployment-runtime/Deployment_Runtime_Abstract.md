# Deployment Runtime Module — Abstract

## Purpose
Documents build, startup, network, health and deployment behavior for EC2, Docker Compose, private RDS and internal Support Agent.

## Implementation location
`docker-compose.yml, backend/server.js, backend/worker.js, frontend/nginx.conf`

## Scope and boundaries
This document describes the module as it exists in the current main branch. Cross-module authorization and shared infrastructure are documented separately; this module must use those contracts rather than bypass them.

## Current status
Implemented unless a limitation or coverage gap is explicitly identified in the architecture or tests document.
