# Live Chat — B2B owner messaging

This module is deliberately self-contained. Backend routes, S3 media handling, frontend and the SQL migration live in this directory (the numbered migration is mirrored into Database/ for the existing migrator).

## Access contract
- The API is mounted behind the existing JWT authentication and tenant middleware.
- Every route additionally requires the selected business membership to be OWNER.
- The selected owner may discover/message only active OWNER memberships belonging to a different business and a different user.
- Customers, managers, cashiers, staff, inactive memberships and same-business conversations are rejected server-side.
- Conversations/messages are queried with user-scoped PostgreSQL transactions and participant checks. Never trust a client-supplied conversation ID or S3 key.

## Media
Images and videos are stored only in the configured private S3 bucket. PostgreSQL stores message metadata and object keys, never media bytes. The browser uploads directly to a short-lived presigned S3 PUT URL; reads use short-lived presigned GET URLs. Supported: JPEG, PNG, WebP, MP4, WebM and QuickTime video. Maximum 25 MB per file.

## Runtime
No new process, port, database, queue, socket server or Docker service. The existing API handles requests. The React screen polls for new messages every 4 seconds, so messaging remains compatible with the current EC2 + Docker Compose deployment.

## Setup
1. Apply `Database/013_live_chat.sql` through the existing numbered migration runner (`docker compose up -d --build` already runs it).
2. Ensure the EC2 instance role has `s3:PutObject` and `s3:GetObject` for the configured bucket/prefix `live-chat/*`.
3. Ensure the bucket CORS policy permits PUT from the frontend origin and exposes normal success responses. Keep the bucket private; do not make it public.
4. Rebuild/redeploy the existing backend and frontend containers.

The S3 bucket must already be configured via the existing S3_* environment settings. No extra credentials or service are introduced.
