# Finance V4 integration and Receipt dependency

Integrated dev baseline: `dc955dcd4c4037cedd1abf11bf75602c184902da`.
Finance checkpoint: `7bcfd484a69b1d8584321997d78495957d2a7419`.
Local Receipt follow-up `6225a7f934c6c7bfa26dd9aa56574a9af6a34d34` remains an ancestor.

The merge combines Finance V4 with the latest tenant promotion/recovery UI. It had
no textual conflicts. Pricing, Viewing, Notification, Auth, idempotency conflict
handling and existing financial guards are retained. The promotion gate stays OFF.

TENANT has one personal receipt link and read-only `/payments/receipts/me` access.
CUSTOMER retains its existing confirmation action. Receipt access uses the bearer
only; the frontend never sends a customer ID to select the owner of `/me`.
The receipt component discards its data and pending responses when the session,
token, UUID or role changes. It uses the existing AuthService session identity;
Auth security and token lifecycle implementation are unchanged.

## Required merge and deployment order

1. Backend [PR #56](https://github.com/quannguyen240505-ai/Rental_Property_Management_System/pull/56)
   must pass full CI, be reviewed/merged by its owner and be deployed first.
   Candidate `35829f1f5234e59f79aef5bb9cbc9f75bdf8a492` is based on
   `c0eafe77253b3639910751ded76afebc2a01535f` and adds CUSTOMER/TENANT read access
   at both the HTTP and service boundaries. `customer-confirm` stays CUSTOMER-only.
2. Verify deployed Payment provenance and the personal GET contract: own UUID
   succeeds for both roles, foreign rows stay absent, TENANT confirmation is 403.
   This requires an authorized isolated fixture, never the primary database.
3. Merge/deploy FE #31 only after that contract is available and FE exact-HEAD CI
   succeeds. Deploying FE first exposes a TENANT link whose request receives 403
   from the old backend. Keep the promotion and payOS gates under their existing
   rollout policy. Do not enable a gate as part of this merge.

Late CUSTOMER cash confirmation after owner verification/reconciliation/transfer
remains Quan's policy decision. This integration makes no policy change.

## Validation boundary

Local unit/HTTP tests exercise actual AuthService, interceptor, receipt component
and frontend HTTP testing transport for session replacement and role changes.
These are regression tests, not live Auth promotion or browser acceptance.
Backend targeted verification includes real isolated MySQL transactions but uses
the existing Property verifier test fixture. Full-stack provenance, actual Auth
promotion/re-login and browser ownership tests remain separate acceptance work.

Raw commands, stdout/stderr, exits, source hashes, dependency advisory remediation
plan, CI snapshots and final handoff are stored separately under
`D:/RentalFinanceQA/FINANCE_V4_INTEGRATION_FINAL_20261224`.
Dependencies and the lockfile are unchanged from the Finance checkpoint.
