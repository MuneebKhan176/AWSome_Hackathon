# Support Agent — Complete Architecture

## Implementation
server.js exposes internal health/evaluation routes; agent.js handles Gemini embeddings and generation; knowledge.js retrieves FAQ/RAG/policy passages. Main API authenticates using SUPPORT_AGENT_INTERNAL_TOKEN. Agent uses karobar_support_reader, not RDS master credentials. GENERAL mode uses platform knowledge; POLICY mode retrieves only the selected business policy chunks. Embeddings are 768-dimensional and cached in process; lexical retrieval remains available on embedding quota failure. Service is internal-only on port 7100.

## Integration rules
- Preserve the modular-monolith boundary; do not introduce an independent service unless an architecture decision approves it.
- Use parameterized SQL and the shared platform database helpers.
- Validate all untrusted input at the API boundary.
- Keep authorization in backend middleware/services; frontend checks are usability only.
- Keep secrets, tokens, private keys, and presigned URLs out of source control and logs.

## Change checklist
When this module changes, update this architecture document, its abstract, its tests document, and any affected API/phase/ADR documentation in the same pull request.
