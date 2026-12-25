# Finance receipt Hold eligibility

Baseline: FE dev `4c4e58b1d919f1c487b8ff559ea5fec4a5a1b23e`.
Backend contract reviewed at `cfb44e74f5d490c67a925cc68ff492652f70b1ad`.

New receipt choices use Property `GET /api/room-holds/{id}/deposit-eligibility`.
Collection requires `eligible=true`, `holdStatus=PENDING_VERIFICATION`,
`roomStatus=RESERVED_PENDING`, an unexpired offset-aware `expiresAt`, and matching
hold/property/room/customer identities. This is a positive eligibility check;
excluding CONSUMED alone would still allow other ineligible states.

The component checks eligibility while loading choices and again immediately
before `POST /api/deposit-receipts`. Known invalid/expired choices are blocked in
the handler. Deep links are checked, late responses from previous selections are
discarded, and the submitted amount/method/evidence are captured before the
asynchronous preflight. Backend remains authoritative for races after preflight.

On HTTP409 `INVALID_HOLD_STATUS` (also INVALID_ROOM_STATUS/HOLD_EXPIRED/
HOLD_NOT_ELIGIBLE), the component removes the selection, explains the failure and
refreshes eligibility using GET. It never automatically retries the financial
POST, even if the refreshed Hold is eligible again. Failed refresh stays closed.

History has a separate Hold dropdown containing historical states, including
CONSUMED. Its existing receipt GET does not require collection eligibility.
Receipt lookup, verification, audit and the original collection payload are
retained. An explicitly repeated identical collection still uses the same
hold/body and can return the original server receipt. No new idempotency key or
automatic financial retry is introduced. Contract top-up source is unchanged;
its DRAFT eligibility and historical Hold-reference semantics remain separate.

Validation:

- Targeted regression:72/72 passing before the final DOM case was added.
- Full FE regression:641/641 passing across78 files, including30 new acceptance
  cases (the original two failing expectations are retained and pass).
- Production build passed (exit0); existing Gallery optional-chain and qrcode
  CommonJS warnings remain outside this fix.
- Coverage includes valid create, other terminal states, eligibility/identity
  mismatch, expiry, preflight failure, CONSUMED after selection, conflict refresh,
  failed refresh, no retry, history, explicit replay, stale responses, deep links,
  actual dropdown rendering and historical receipt rendering. Existing top-up,
  personal receipt/session and application regression assertions are unchanged.
- Production audit:0 vulnerabilities. Full audit:29 findings (1 low,17 moderate,
  8 high,3 critical) in the existing dev dependency graph. Dependencies and lockfile
  are unchanged; remediation is outside this targeted fix.

Local raw commands/logs/exits, source hashes and delivery snapshots are under
`C:/Users/Dell/finBE/docs/qa/consumed-hold-fix-20261225`. The delivery
`FINAL_FINANCE_HANDOFF.md` records the final commit, production build and exact-HEAD
PR/CI result without introducing a self-referencing commit hash into this file.

No Backend tests were rerun. Actual Property CONSUMED→Payment→Rental replay with
database before/after evidence remains pending PR approval and coordination with
Thiện. This change does not enable gates/schedulers or merge/deploy/roll out.
