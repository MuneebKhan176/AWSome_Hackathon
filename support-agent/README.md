# Karobar Support Agent

This is a separate, internal-only Node.js container. It uses a dedicated PostgreSQL
login (karobar_support_reader) that has read-only transactions, a short statement
timeout, and SELECT grants only on FAQ/RAG/order and the selected organization's
policy corpus. It does not write support conversations or tickets.

## Knowledge modes

- GENERAL: platform FAQ match first, then platform-wide RAG.
- POLICY: retrieves only business_support_policy_chunks for the business id
  provided by the authenticated main API. PostgreSQL row-level security enforces
  the business context. The prompt receives only those retrieved policy passages
  and verified order facts. If no policy passage matches, the assistant says it
  cannot find the answer rather than creating a policy.

Embeddings are generated through Gemini on request and cached in agent memory.
Lexical retrieval remains available when embedding quota is unavailable. No
cross-organization policy chunks are loaded into a prompt.

The PDF parser extracts selectable text from uploaded PDFs. Organization policy PDFs are staged in the private S3 bucket, verified by the API, and read by this container through a short-lived signed HTTPS URL. The agent streams at most 10 MB and processes at most 50 pages; the PDF bytes are not Base64-encoded through the internal API. Scanned/image-only PDFs must be processed into selectable text before upload; the bot will not guess from an unreadable document.

The internal `POST /internal/parse-pdf-url` endpoint accepts only an authenticated signed HTTPS URL from the main API. The agent receives no S3 credentials or database write privileges.

The service is not exposed to the host. Only the main API can call its internal
HTTP routes using SUPPORT_AGENT_INTERNAL_TOKEN.
