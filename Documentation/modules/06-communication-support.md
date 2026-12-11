# B2B Live Chat, Customer Support & Policy Assistant

## 1. Abstract
This module contains two deliberately separate communication experiences:
1. **B2B Live Chat:** private owner-to-owner conversations between businesses.
2. **Customer Support:** customer conversations with a business, including AI-assisted answers grounded in business policy documents and escalation to a human organization member.

The support-agent is a separate internal Node service; it is not a public substitute for the main API.

**Source of truth:** `Live Chat/`, `backend/src/modules/support/`, `support-agent/`, `Database/013_live_chat.sql`, `Database/014_support_center.sql`, and `Database/015_business_policy_bot.sql`.

## 2. Architecture
### B2B Live Chat
- Mounted at `/api/live-chat` behind tenant middleware and `requireRole('OWNER')`.
- Conversation participants are business owners. The service rechecks participant/business access inside the module; route-level OWNER middleware is not the only check.
- Messages are persisted in PostgreSQL. Media upload uses tenant-scoped S3 presigning and a subsequent authorized media-read flow.
- Conversation and message reads are participant-scoped; a user cannot enumerate another business's private conversations.

### Customer Support
- Customer routes are mounted at `/api/customer-support`; business inbox/configuration routes are mounted at `/api/support` behind tenant membership.
- Customer starts or resumes a conversation for a public business and sends messages. The support workflow tracks conversation status and message history.
- Business OWNER/MANAGER can configure support settings, upload policy PDFs, enable/disable the policy bot, review conversations, respond, and resolve/escalate cases.
- Policy documents are stored/processed through the support policy workflow. The agent retrieves relevant policy context and generates an answer; human handoff remains available.
- The support-agent connects to the database using its separate read-only support DB identity and communicates with the backend using a shared internal token. It must never receive the RDS master password.
- Support agent is an optional isolated service: the core API should remain available when the AI service is unhealthy.

## 3. API & Endpoints
### B2B Live Chat — `/api/live-chat` (OWNER only)
| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/live-chat/me` | Current owner identity |
| GET | `/api/live-chat/owners` | Search/list eligible business owners |
| GET | `/api/live-chat/conversations` | List caller's conversations |
| POST | `/api/live-chat/conversations` | Create/open owner conversation |
| GET | `/api/live-chat/conversations/:id/messages` | Read participant messages |
| POST | `/api/live-chat/conversations/:id/messages` | Send message |
| POST | `/api/live-chat/conversations/:id/media/presign` | Create authorized media upload |
| GET | `/api/live-chat/conversations/:id/media` | Resolve authorized media view |

### Customer Support — `/api/customer-support`
| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/customer-support/conversations` | List customer's conversations |
| POST | `/api/customer-support/conversations` | Start/open support conversation |
| GET | `/api/customer-support/conversations/:id/messages` | Read conversation messages |
| POST | `/api/customer-support/conversations/:id/messages` | Send customer message |
| POST | `/api/customer-support/conversations/:id/request-human` | Request human assistance |

### Business Support — `/api/support` (OWNER/MANAGER)
| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/support/settings` | Read support configuration |
| PUT | `/api/support/settings` | Update support settings |
| POST | `/api/support/policy-pdf` | Upload policy PDF |
| PATCH | `/api/support/bot` | Enable/disable policy bot |
| GET | `/api/support/conversations` | Organization inbox; optional status filter |
| GET | `/api/support/conversations/:id/messages` | Read support messages |
| POST | `/api/support/conversations/:id/messages` | Reply as organization |
| POST | `/api/support/conversations/:id/resolve` | Resolve conversation |

### Internal support-agent
The support-agent's internal HTTP contract is private service-to-service traffic, not a browser API. Read `support-agent/server.js` and backend integration before changing it. Calls must authenticate with the configured internal token; never expose that token to frontend code.

## 4. Validation & Security
- Live chat requires a tenant context and OWNER role; every conversation/message/media operation must additionally verify participant membership.
- Validate business/user/conversation UUIDs, message text bounds, media content type/size, and S3 key namespace.
- Never trust a supplied `business_id` or `owner_user_id` without verifying the caller is an eligible owner and the target business is eligible.
- Customer support must verify the customer owns the conversation; business support must verify the conversation belongs to the selected business.
- Only OWNER/MANAGER may change policy, bot configuration, or organization support state.
- Policy PDF uploads must enforce PDF constraints and tenant-scoped object keys; do not accept arbitrary remote URLs or arbitrary S3 keys.
- Treat retrieved policy text as untrusted content. The assistant must answer from relevant policy context, avoid inventing policy, and offer escalation when confidence/context is insufficient.
- Keep the support DB account read-only and separate from the API's master DB credentials. Keep the internal token private and identical only in the intended backend/support-agent envs.
- AI service failure must not take down the main API or block normal non-AI support operations.

## 5. Testing & Verification
Existing relevant tests include `backend/test/support-policy.test.js`, `support-policy-upload.test.js`, plus `support-agent/test/agent.test.js` and `pdf.test.js`.

Verify:
1. Non-OWNER cannot access B2B live chat.
2. An OWNER cannot read messages or media for a conversation they do not participate in.
3. Only valid business-owner pairs can create a B2B conversation.
4. Customer cannot access another customer's support conversation.
5. Business member cannot access another business's inbox.
6. Only OWNER/MANAGER can change policy settings or bot state.
7. Invalid/oversized/non-PDF policy uploads are rejected; valid PDFs are processed.
8. Policy answers cite/rely on retrieved business context; missing context leads to safe fallback or human handoff.
9. Support-agent rejects missing/invalid internal authentication and cannot write to protected business tables.
10. Main backend health remains independent of support-agent availability.
