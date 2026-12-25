# Rental/Billing effectiveEnd — read-only review for Sáng

Fetched remote BE dev: **`49035f1932ab2abe69e747f88f15623bfa754fd2`** (2026-12-25).
Both services are in this repository, so this is their exact source commit.
Rental tree `ac753e003bd0b06a74ed308e2c51443b02604803`; Billing tree
`39f414e078428b5b38375aa3d0d15ed3d8b5c813`. Both and Payment's tree are identical
to reviewed `cfb44e74f5d490c67a925cc68ff492652f70b1ad`. No BE source/test/gate action.

Below, R means `rental-service/src/main/java/com/rental/rental/`; B means
`billing-service/src/main/java/com/rental/billing/`. All citations use the SHA above.
Numbered source and blob comparison are retained in
`C:/Users/Dell/finBE/docs/qa/consumed-hold-durable-20261225/be-source-{numbered.txt,manifest.json}`.

| Contract | Source and semantics |
| --- | --- |
| Handover input | R `service/CheckoutSettlementService.java:43–78`: LocalDate checkoutDate + required Boolean usedRoomOnCheckoutDate, ACTIVE contract and date>=start. It records handover; monetary columns remain NULL. No upper-bound/endDate or today guard here |
| Calendar boundary | R `service/BillingPeriodCalendar.java:8–24`: periods `[start,endExclusive)`, anchored to original contract start day; short months clamp, following months restore original anchor |
| Rental billing cutoff | R `service/ContractBillingContextService.java:65–117`: persisted period dates, rent and termsVersion; `billableUntilExclusive=min(periodEndExclusive,contract.endDate)`, further clamp to `checkoutDate + (used?1:0)` if checkout precedes period end; reject no billable days. Missing required usage metadata fails closed |
| Rental completion | R `service/RentalFinanceCompletionService.java:97–110`: **raw** effectiveEnd=`checkoutDate+(used?1:0)`; require start<effectiveEnd<=contract.endDate and effectiveEnd<=today in Asia/Ho_Chi_Minh |
| Occupancy certification | R `service/OccupancyCertificationService.java:112–140`: early final period can certify only once checkout exclusive end has passed; rejects checkoutEnd>today or contract end. Clock defaults to Asia/Ho_Chi_Minh (`:41`). Context clips certified occupancy intervals to billable range |
| Billing settlement cutoff | B `service/SettlementApprovalService.java:69–77`: fetch ACTIVE/certified Rental context, require issued final invoice contextFingerprint unchanged; compute checkoutDate+(used?1:0), then **clamp to context.endDate**. Require equal billableUntilExclusive, within final period, and positive billable range |
| Timezone | These boundary values are LocalDate, not UTC instants. Rental today/certification uses Asia/Ho_Chi_Minh. B `service/RentalMeterService.java:31,276–277` maps local midnight to Instant; utilities use the same boundary helper (`RentalUtilityCharges.java:4,40–43`), requiring the interval already closed. `Invoice.java:23` uses the same business zone for issue dates. No timezone mismatch found in these paths |

## Pricing snapshot and calculation

- R `service/BillingPeriodCreationService.java:124–180` inherits approved historical rent/termsVersion and persists original calendar boundaries; snapshots confirmed applicable fee selection/version/fingerprint. R `ApplicableFeesPricingService.java:116–136` verifies Property policy ID/version at **contract.startDate** when confirming fee selection; it does not freeze every future period's unit prices.
- Rental billing-context response uses the persisted snapshot, certified clipped occupants and context fingerprint (`ContractBillingContextService.java:159–187`); missing historical terms/occupancy is rejected rather than inferred from today's prices.
- B `RentalInvoiceDraftService.java:70–118` gets Rental context and confirmed fees, reads Property policy covering **periodStart**, then saves context/pricingPolicy/fee and utility bases in `billing_rental_context_snapshots`. `PropertyPricingClient.java:39–95` requires exactly one covering VND policy; policy dates are inclusive from/exclusive to.
- Rent: B `RentCalculator.java:13–23`: `round_HALF_UP(rentAmount * billableDays / fullPeriodDays)` in integer VND, rounding once. Full denominator uses persisted period boundaries; last/early partial period uses the clipped exclusive cutoff.
- Non-meter fees: B `RentalInvoiceDraftService.java:142–174`: ROOM_MONTH uses billableDays, PERSON_MONTH sums clipped occupant-days, both divided by fullPeriodDays and rounded HALF_UP. Meter utilities instead use verified opening/closing readings at local-midnight boundaries and quantity*unitPrice, rounded HALF_UP (`RentalUtilityCharges.java:35–68`), not day proration.
- B `RentalInvoiceSources.java:55–87` revalidates context/fee fingerprints, policy ID/version and utility revision before issuing; changed source requires draft replacement. Contract-start fee confirmation versus period-start unit-price policy is a **reference-date distinction**, not proof of an incorrect price. Sáng should confirm this matches the product's price-lock expectation.
- Settlement does not recompute rent from today's terms. B `SettlementApprovalService.java:42–109,129–134` sums issued invoices' `total-paid`, validates final period coverage, uses eligible remaining deposit receipts, and allocates debt first, deductions second. Refund=`max(eligible-outstanding-deductions,0)`; additional=`max(outstanding+deductions-eligible,0)` (`SettlementAmounts.java:7–20`). Approval pins draft version/plan fingerprint and requires confirmation that deductions were not already billed.
- R completion validates financial ACK identities, zero outstanding, exact refund/additional payment evidence, deposit consumed/refunded totals (`RentalFinanceCompletionService.java:171–217`). It does not price the rental again.

## Source divergence to coordinate with Sáng

**Confirmed predicate difference; no live acceptance claimed:** Rental completion
checks **raw** exclusive effectiveEnd against contract end; Billing settlement
approval clamps that raw end to contract end. Example: contract endExclusive=D,
checkoutDate=D, usedRoomOnCheckoutDate=true. Billing's cutoff becomes D after
clamp and can match the last certified context (assuming other guards pass);
Rental completion rejects raw D+1>D. Checkout handover currently permits that
date, so the workflows can disagree after handover. A checkout after contract
end has the same class of divergence.

**Timing point, not independently a proven bug:** checkout today with used=true
has exclusive end tomorrow. Rental completion and early-period certification
wait until the used day has ended; Billing preview has no identical raw-today
predicate but still requires certified context/closed meter boundaries. Do not
claim Billing can execute early merely because one method lacks that predicate.

Agree with Sáng which shared rule is intended: reject out-of-term handover or
consistently clamp effectiveEnd, and whether completion on a used checkout day is
allowed. Any fix must align handover, certification, billing cutoff and completion
without silently changing saved pricing/invoices. **No Backend fix, message to
Sáng, BE regression or actual cross-service/DB test was performed here.**
