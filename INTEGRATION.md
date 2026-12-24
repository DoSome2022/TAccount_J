# TAccounts Integration API (claudecode-accounting)

## Setup

1. Generate an API client for a company (prints `keyId` + `secret` once):

```bash
npx tsx --env-file=.env scripts/create-integration-client.ts \
  --company TRY01 --name claudecode --webhook https://your-bridge.example/hook \
  --external-code LAC
```

2. Set `INTEGRATION_ENC_KEY` (32-byte base64; falls back to `MFA_ENC_KEY`).
3. Apply Prisma migrations: `npx prisma migrate deploy`.

## Authentication

Every request requires:

- `Authorization: Bearer <keyId>.<secret>`
- `x-timestamp: <unix seconds>` (within ±300s)
- `x-signature: <hex HMAC-SHA256>` over:

```
${timestamp}
${METHOD}
${pathname}
${sha256(rawBody)}
```

Optional `x-external-actor` (e.g. WhatsApp phone/group id) is stored in audit logs.

## Endpoints (prefix `/api/integration/v1`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/company` | Current company + mapping + integration flags |
| PUT | `/company` | Set `externalCompanyCode` / `requireApprovalForIntegration` |
| GET | `/company/status` | Subscription status / active flag / members |
| GET | `/accounts` | Active chart of accounts |
| GET/PUT | `/account-mappings` | Source system account code → TAccounts code |
| GET/POST | `/parties` | Customer/supplier master (upsert by `externalId`) |
| POST | `/journal/entries` | Idempotent journal import (`sourceEntryId` unique per company/source) |
| GET | `/journal/entries` | List imported entries |
| POST | `/journal/entries/void` | Void by `sourceEntryId` (hash chain preserved) |
| POST | `/documents` | Multipart upload to `companies/<code>/documents/...` + registry |
| GET | `/documents` | List document registry records |
| GET | `/events` | Integration event outbox list |
| POST | `/events/flush` | Deliver pending webhook events |
| GET/POST/DELETE | `/periods` | List / lock / unlock closed periods |
| GET | `/approvals` | List pending entries (approve/reject inside TAccounts web: `/dashboard/approvals`) |
| POST/GET | `/bank/transactions` | Import / list bank statement transactions (idempotent) |
| POST | `/bank/match` | Match a bank transaction to a journal entry |
| GET | `/bank/reconciliation` | Month reconciliation summary |

Approval workflow: when a company has `requireApprovalForIntegration=true` or the request body has `submitForApproval: true`, the journal entry is stored as `PENDING_APPROVAL` and must be approved by ADMIN/OWNER in `/dashboard/approvals` before it enters the hash chain. Webhook events: `journal.pending_approval`, `journal.approved`, `journal.rejected`.

Closed periods: lock a period with `POST /periods`; any posting into that period returns HTTP 409 `{ error: { code: "PERIOD_CLOSED" } }`.

Webhook headers: `x-taccount-event`, `x-taccount-event-id`, `x-taccount-timestamp`,
`x-taccount-signature = HMAC-SHA256(secret, `${timestamp}.${body}`)`.
