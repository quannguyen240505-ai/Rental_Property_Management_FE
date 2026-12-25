# Finance receipt Hold eligibility

Baseline: FE dev `4c4e58b1d919f1c487b8ff559ea5fec4a5a1b23e`.
Backend contract reviewed at `cfb44e74f5d490c67a925cc68ff492652f70b1ad`.
Durable follow-up reviewed FE `8bbb54163d86356a014893460c4e51c78ae7d0eb`
and fetched BE dev `49035f1932ab2abe69e747f88f15623bfa754fd2`. Payment/Rental/
Billing module trees are unchanged from that earlier BE checkpoint.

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
retained. After a GET-confirmed success, an explicitly repeated identical
collection still uses the same hold/body and can return the original server
receipt. An unacknowledged POST instead requires read-only reconciliation before
another collection. No new idempotency key or automatic financial retry is
introduced. Contract top-up source is unchanged;
its DRAFT eligibility and historical Hold-reference semantics remain separate.

## Lost-response reconciliation follow-up

Review of PR34 at `9eed9b3ac322bc290c26fbef87829de60c1d2be2` found that
successful-response replay coverage did not cover a server write whose response
was lost. The UI had a historical lookup but no unresolved-attempt snapshot or
explicit reconciliation action, and its create preflight correctly rejects a
Hold that has since become CONSUMED.

Before POST, the component persists a versioned, principal-UUID-scoped localStorage
journal entry and verifies read-back. Metadata contains only an intent UUID,
principal/Hold/property/room/customer IDs, amount, method and an evidence SHA-256
fingerprint (null for no evidence). Tokens, credentials and raw evidence are never
in the journal. Each attempt has its own key, so concurrent unresolved entries
are retained; new collection checks the current principal's journal first.

Network errors, timeouts, unknown4xx,5xx or decoding errors retain the intent.
POST success also retains it until GET confirms the original receipt. Only the
reviewed no-mutation allowlist can otherwise remove it:400/INVALID_RECEIPT_REQUEST
or409 with INVALID_HOLD_STATUS, INVALID_ROOM_STATUS, HOLD_EXPIRED or
HOLD_NOT_ELIGIBLE. Payment create throws these before insert (lines42,66–84),
within its transactional service; PaymentExceptionHandler emits the exact code.
Unknown status/code combinations, prose-only errors and RECEIPT_ALREADY_EXISTS
are not proof of no mutation. Existing409 invalid-Hold refresh stays read-only.

The explicit reconciliation action calls only
`GET /api/deposit-receipts?holdId={originalHoldId}`. It does not require collection
eligibility and does not replay POST. A single matching receipt must retain a
valid ID, Hold/property/room/customer, known original collector, amount, method
and evidence. The original ID/amount/status are displayed. No receipt, a failed
GET, malformed response, multiple rows or mismatched metadata leaves the result
unknown and new POSTs blocked. A subsequent user action can perform another GET.

The journal survives reload, navigation and logout/login by the same principal.
Only the authenticated UUID's record contents are read; another account cannot
display/reconcile them. Logout hides state without deleting the intent. Token
replacement retains it and invalidates stale callbacks/reads. Corrupt records
are preserved, not silently deleted; storage read/write/remove failures block
new writes and keep available unresolved metadata. A failed persist sends no
POST. Removing a confirmed entry does not remove other journal entries.
Historical lookup, top-up and Backend source/idempotency remain unchanged.

Tests model server acceptance in an in-memory HTTP fixture before dropping the
response, then transition the fixture Hold to CONSUMED and reconcile through the
real component/client and template. They prove FE matching/display/request order
and no second POST, not actual DB uniqueness, commits, deposits or balance_version.
Prior BE mocked-repository replay evidence and historical DB records are reused
with their original provenance; actual CONSUMED/lost-response DB QA remains open.

Validation:

- Lost-response regression on reviewed PR head:1 FAIL (missing reconciliation
  action), retained as before-fix evidence.
- Final targeted regression:133/133 passing across7 files.
- Final full FE regression:701/701 passing across80 files, including30 Hold
  eligibility cases,26 lost-response cases and34 real-Auth/storage lifecycle cases. Existing assertions
  are retained without skips or weakening.
- Production build passed (exit0); existing Gallery optional-chain and qrcode
  CommonJS warnings remain outside this fix.
- Coverage includes valid create, other terminal states, eligibility/identity
  mismatch, expiry, preflight failure, CONSUMED after selection, conflict refresh,
  failed refresh, no retry, history, explicit replay, stale responses, deep links,
  actual dropdown rendering and historical receipt rendering. Existing top-up,
  personal receipt/session and application regression assertions are unchanged.
- Fresh production audit:0 vulnerabilities. Prior full audit checkpoint:29
  findings (1 low,17 moderate,8 high,3 critical) in the existing dev dependency
  graph; full audit was not rerun for this follow-up. Dependencies and lockfile
  are unchanged; remediation remains outside this targeted fix.

Local raw commands/logs/exits, source hashes and delivery snapshots are under
`C:/Users/Dell/finBE/docs/qa/consumed-hold-durable-20261225`. Prior reconciliation
and eligibility evidence remain in the adjacent dated folders. The delivery
`FINAL_FINANCE_HANDOFF.md` records the final commit, production build and exact-HEAD
PR/CI result without introducing a self-referencing commit hash into this file.

No Backend tests were rerun. Actual Property CONSUMED→Payment→Rental replay with
database before/after evidence remains pending PR approval and coordination with
Thiện. This change does not enable gates/schedulers or merge/deploy/roll out.
