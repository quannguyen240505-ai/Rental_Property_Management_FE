# OWNER tenant-role promotion UI (phase 1)

Backend consumer contract: BE #54 merged at 3e1b9b0f17791fd94606b64a958dfe56b7755313. Rental provider is pending shared integration. The UI gate TENANT_ROLE_PROMOTION_ENABLED is false by default; do not enable in deployed builds until all E2E gates pass. For a controlled QA build override the Angular injection token with a provider in the application bootstrap, or change its factory in an isolated QA-only branch. Do not commit an enabled default to dev/main.

## Workflow

Only ACTIVE CUSTOMER rows have the gated "Cấp TENANT" action in OWNER user management. Existing CUSTOMER/STAFF employment transitions are unchanged. The owner obtains the contract UUID from contract detail, enters it, checks GET /api/contracts/{id} and GET /api/tenant-profiles/{tenantProfileId}, and supplies a reason. The UI checks exact IDs, ACTIVE status and linked Auth userId. This is a convenience precheck, not evidence of durable OCCUPY or authorization. Do not call /internal/* from the browser.

PATCH /api/users/{targetId}/role with Idempotency-Key: <UUID>, body role TENANT, reason, contractReference (UUID), contractStatusConfirmed false. Existing auth interceptor attaches the OWNER JWT. On success require matching target ID, TENANT and ACTIVE, refresh the list and tell the promoted user to log in again. Do not mutate the OWNER session or assign a new role locally to the customer. The existing interceptor expires the customer's old session when a protected request returns 401. No polling or cross-device instant logout claim.

## Retry semantics

A cryptographically generated UUID is kept together with the exact normalized request in an in-memory service scoped by active SPA session. Disable duplicate submission and prevent edits to a pending intent after ambiguous failures; retain across dialog close and route navigation. Only a definitive first-attempt validation/explicit Rental denial can release the intent and require a new precheck; a later denial cannot resolve earlier uncertainty. A conflict requires read-only account/history reconciliation before same-key retry, including after dialog recreation. A current ACTIVE TENANT observation blocks new mutations but does not prove this operation committed; the existing history API contains no operation ID. A current ACTIVE CUSTOMER observation permits same-key retry only. Failed or invalid reconciliation remains blocked. For generic 409 or unavailable/network errors, retain and reconcile against the account and role history before attempting a different operation. A full browser refresh or replacement login discards this in-memory intent; reload authoritative account state before creating another operation. Backend durable receipts and account concurrency remain the correctness boundary. No secrets or operation data persisted in browser storage. HTTPS/localhost secure context required for crypto.randomUUID.

## Gates before enablement

- Exact FE CI and actual backend/Rental/Property E2E; test rejected, unavailable, concurrent and replay requests.
- Verify real user/contract identity and activation ACK, old CUSTOMER JWT rejection and fresh TENANT routing.
- Coordinate Finance access to own old deposit receipts and other tenant entitlements.
- Confirm target UI feature gate, server feature gates and QA URL configuration. No demotion or automatic activation trigger in this phase.
