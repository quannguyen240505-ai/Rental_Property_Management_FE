# Billing, Payment and Rental UI repair

Paired backend branch: `fix/quoc/demo-flow` (see `docs/api-contract/DEMO_FLOW_FIX.md`). This frontend needs the backend additions; updating frontend alone is insufficient.

- Vietnamese integer-money control: accepts `1800000` or `1.800.000`; rejects `1.8`, malformed grouping, negative/exponent/fractional/unsafe money. API still receives numeric integer VND. Preview uses integer arithmetic, rejects fractional-dong products and overflow.
- Billing: select actual property/room for readings and ACTIVE contract for invoices. Room, tenant account ID and rent derive from the contract/profile. Lookup existing invoice by selected contract and period.
- Payment: select property/room/customer hold; load its existing receipt automatically. Explicit OWNER money verification and Property hold approval; link to contract creation.
- Contract creation: select room and named tenant; check actual room eligibility and approved hold. Create a linked tenant profile from an existing customer account if needed.
- Contract details: load verified receipts for the same room/customer; apply through Rental API, reload authoritative deposit summary, activate through the existing business API. No SQL state changes.
- Contract list shows names rather than requiring UUID recognition.

## Run locally

After installing BOTH backend and frontend patches, run the affected Backend services with the team's normal environment variables. `PAYMENT_SERVICE_URL` is configurable on Rental; default8089.

Frontend: `npm ci`, then `npx ng serve --proxy-config proxy.payment-local.json --port 4200`.
Local proxy: Auth8081, Property8082, Rental8083, Billing8087, Payment8089. The default proxy configuration continues to use Gateway8080.

Run `npm run test`, `npm run build`, `npm audit --omit=dev`.
Optional reproducible fixture-browser regression: install Playwright in a disposable checkout (`npm install --no-save --package-lock=false playwright`, `npx playwright install chromium`) then `node tools/smoke-finance-demo.cjs` after building. It starts a local static server on4300 and intercepts API calls with fixtures. It checks the full click sequence and 2,550,000 VND example, but DOES NOT establish live database/service acceptance.

Live smoke: use a new unexpired hold and actual OWNER; collect/verify/approve, create matching contract, apply receipt, activate, record meters, create/issue invoice. Capture actual HTTP results before reporting completion.

## Known business boundary

Payment currently allows one receipt per hold. This patch applies that verified receipt; it does not create a new installment/top-up ledger. If the original receipt is smaller than the real required deposit, the contract must remain DRAFT. Do not replay a receipt to add money twice, edit its actual amount, lower a real deposit obligation to fake success, or force ACTIVE with SQL. Agree a separate top-up payment API with Rental/Payment before adding that business operation.
