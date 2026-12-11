# Reliable organization policy PDF uploads

The organization support policy PDF path uses the private S3 bucket configured by `S3_BUCKET`. PDF bytes are not stored in PostgreSQL, and the support-agent does not need database write or S3 credentials.

## Upload lifecycle

1. An authenticated Owner or Manager asks the API for an upload intent. The API creates a random object key under `support-policies/pending/<business-id>/` and signs a short-lived S3 PUT request for `application/pdf` with SSE-S3.
2. The browser uploads the PDF directly to the private S3 bucket. It then calls the API completion endpoint.
3. The API verifies the tenant-scoped key, object existence, exact Content-Length, and Content-Type with S3 `HeadObject`. The API signs a short-lived GET URL and sends only that URL to the internal support-agent.
4. The support-agent downloads the object as a bounded stream (10 MB maximum), verifies the PDF signature, and extracts selectable text (up to 50 pages). It never receives a Base64 copy of the file.
5. The API copies a successfully parsed document from the pending prefix to `support-policies/<business-id>/<document-id>.pdf`, then saves the extracted text and tenant-scoped chunks in PostgreSQL. The bot remains OFF after a policy document upload so the Owner/Manager can review the extracted policy before enabling it.
6. Pending objects are retained for retry/idempotent completion and should expire automatically after one day. A same-origin authenticated binary fallback uploads to the exact same pending key when browser-to-S3 CORS is unavailable.

A successful upload requires both object verification and successful text extraction. A PDF with no selectable policy text is rejected; a scanned/image-only document must first be OCR-processed into a text-based PDF.

## AWS bucket requirements

Keep Block Public Access enabled, Object Ownership set to Bucket owner enforced, and default encryption enabled. Do not add a public bucket policy. The application uses presigned URLs for private access.

### S3 CORS

Copy `infra/aws/s3/policy-upload-cors.example.json` into the bucket's **Permissions → Cross-origin resource sharing (CORS)** configuration. Replace `https://YOUR_PUBLIC_APP_DOMAIN` with the exact website origin, without a path or trailing slash. Keep `http://localhost:5173` only when testing locally. If the app is accessed from an EC2 public-IP origin, add that exact origin as a separate entry. Do not use `*` for AllowedOrigins.

The upload uses PUT with `Content-Type` and `x-amz-server-side-encryption`; CORS must allow both request headers. GET is included because the app also displays private media through presigned GET URLs. The API proxy fallback still works if CORS is not configured, but direct uploads are preferred.

### Expire abandoned pending uploads

Configure the lifecycle rule in `infra/aws/s3/policy-upload-lifecycle.example.json` under **Management → Lifecycle rules**. It expires only objects below `support-policies/pending/`; the permanent policy documents under `support-policies/<business-id>/` are not affected. If bucket versioning is enabled, also configure noncurrent-version expiration for this pending prefix.

### EC2 runtime IAM permissions

The EC2 instance role used by the backend must be allowed to perform the following object operations on the existing media bucket:

- `s3:PutObject`
- `s3:GetObject`
- `s3:DeleteObject`

Scope the resource ARNs to the bucket's application prefixes only:

- `arn:aws:s3:::YOUR_BUCKET/businesses/*`
- `arn:aws:s3:::YOUR_BUCKET/support-policies/*`

CopyObject is authorized by source GetObject and destination PutObject. No public access and no bucket-wide wildcard grant are required. The support-agent receives only a short-lived presigned GET URL and does not receive the EC2 role credentials or S3 access keys.

## API contract

- `POST /api/support/policy-pdf/presign`: Owner/Manager only; accepts `file_size` and `file_name`; returns a tenant-bound staging key, short-lived PUT URL, and the exact required headers.
- `POST /api/support/policy-pdf/complete`: Owner/Manager only; accepts the staging key, filename, and expected byte count; verifies the object and triggers extraction/indexing.
- `POST /api/support/policy-pdf`: same-origin binary fallback. If supplied, `X-Policy-Object-Key` must be a valid staging key for the authenticated business. The fallback writes to that same key before verification and indexing.

The 10 MB maximum is enforced at the browser, API, S3 completion check, and support-agent download stream. Uploading an object alone never enables the organization bot.
