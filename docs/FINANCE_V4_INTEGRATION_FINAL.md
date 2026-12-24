# Finance V4 integration and Receipt dependency

Integrated dev baseline: `2a83e8b18d30974b26856feffa483b1a701b6bf5` (Gallery #28).
Previous FE #31 head: `ed442bcb4aa43c349f013f82b3a222c1ad6f1d6d`.
Finance checkpoint: `7bcfd484a69b1d8584321997d78495957d2a7419`.
Local Receipt follow-up `6225a7f934c6c7bfa26dd9aa56574a9af6a34d34` remains an ancestor.

The latest merge adds Gallery #28 to the existing Finance V4 and tenant
promotion/recovery integration. It had no textual conflicts. The shared Angular
configuration retains the Finance build/test options and adds the upstream gallery
asset mapping. Pricing, Viewing, Notification, shared header, Auth, idempotency
conflict handling and existing financial guards are retained. FE #30 remains a
separate PR; its branch is not merged or modified here. Promotion gates stay OFF.

TENANT has one personal receipt link and read-only `/payments/receipts/me` access.
CUSTOMER retains its existing confirmation action. Receipt access uses the bearer
only; the frontend never sends a customer ID to select the owner of `/me`.
The receipt component discards its data and pending responses when the session,
token, UUID or role changes. It uses the existing AuthService session identity;
Auth security and token lifecycle implementation are unchanged.

## Required merge and deployment order

1. Backend [PR #56](https://github.com/quannguyen240505-ai/Rental_Property_Management_System/pull/56)
   is merged as `8d33793363fe28257b4d8dff69211191ab0bdc45`. GitHub comparison
   confirms no file delta from reviewed `d1af0f297315467984c57b7b9fbe772472f3727a`.
   The source dependency is satisfied: CUSTOMER/TENANT read access exists at HTTP
   and service boundaries. `customer-confirm` stays CUSTOMER-only. Source merge
   does not establish deployment or live acceptance.
2. Verify deployed Payment provenance and the personal GET contract: own UUID
   succeeds for both roles, foreign rows stay absent, TENANT confirmation is 403.
   This requires an authorized isolated fixture, never the primary database.
3. FE #31 can be reviewed for merge after its exact-HEAD CI succeeds. Deployment
   still requires the verified Payment contract above. An old deployed Payment
   may return 403 to TENANT even though #56 is merged. Keep promotion and payOS
   gates under their existing rollout policy. No gate or production deployment
   is enabled by this integration.

CUSTOMER confirmation follows the current Backend state machine: existing
confirmation replays; new confirmation requires CASH and a non-CANCELLED receipt,
with Backend enforcing ownership and locking. Existing CUSTOMER controls remain;
TENANT has neither confirmation UI nor a request from its handler. Any future
late-confirmation policy change remains separate.

## Business compatibility

| Area | Resulting source behavior and regression boundary |
|---|---|
| Finance V4 | Billing, settlement, payment and idempotency-conflict source retained from the previous Finance head. |
| Gallery #28 | Upstream public gallery, demo UUID matching, navigation/fallback tests and all 18 WebP assets retained; assets are copied into build output. |
| Header / Pricing / Viewing / Notification | Existing menus, routes, lazy loading and role guards retained, with full regression coverage. |
| Auth / promotion / token replacement | Existing AuthService, expiry, re-login, promotion/recovery and interceptor behavior retained. No new refresh protocol is invented. |
| Receipt session isolation | Existing tests retain logout/account/token/promotion reset and stale response/401 rejection using actual AuthService plus HTTP testing transport. |
| Ownership / confirmation | Personal GET is bearer-only; Backend authenticates the principal UUID. TENANT is read-only; CUSTOMER follows the current state machine. |

## Validation boundary

Local unit/HTTP tests exercise actual AuthService, interceptor, receipt component
and frontend HTTP testing transport for session replacement and role changes.
These are regression tests, not live Auth promotion or browser acceptance.
Backend targeted verification includes real isolated MySQL transactions but uses
the existing Property verifier test fixture. Full-stack provenance, actual Auth
promotion/re-login and browser ownership tests remain separate acceptance work.

Raw commands, stdout/stderr, exits, source hashes, dependency advisory remediation
plan, CI snapshots and final handoff are stored separately under
`D:/RentalFinanceQA/FE31_GALLERY_FINAL_20261225`.
Earlier source/regression evidence is reused by reference from
`D:/RentalFinanceQA/FINANCE_V4_INTEGRATION_FINAL_20261224` and
`D:/RentalFinanceQA/BE56_DEV_RESYNC_20261224`; it is not relabeled as new live E2E.
Dependencies and the lockfile are unchanged from the Finance checkpoint.
