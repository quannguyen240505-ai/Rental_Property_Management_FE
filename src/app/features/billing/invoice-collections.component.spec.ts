import { TestBed } from "@angular/core/testing";
import { of, Subject, throwError } from "rxjs";
import { describe, expect, it, vi } from "vitest";
import { BillingService } from "./billing.service";
import { InvoiceCollectionsComponent } from "./invoice-collections.component";
import { Invoice, InvoiceCashHandover, PaymentCollection } from "./billing.models";

describe("Invoice collections", () => {
  const invoiceId = "11111111-1111-4111-8111-111111111111";
  const staffId = "22222222-2222-4222-8222-222222222222";
  const invoice = {
    id: invoiceId, propertyId: invoiceId, roomId: invoiceId, contractId: invoiceId,
    tenantUserId: staffId, billingPeriod: "2026-12", status: "ISSUED", issueDate: "2026-12-01",
    dueDate: "2026-12-10", totalAmount: 1000, paidAmount: 0, outstandingAmount: 1000,
    createdBy: staffId, createdAt: "2026-12-01T00:00:00Z", lines: [],
  } as Invoice;
  const receipt: PaymentCollection = {
    id: "33333333-3333-4333-8333-333333333333", invoiceId, propertyId: invoiceId, staffUserId: staffId,
    amount: 400, paymentMethod: "CASH", approvalId: null, reference: "cash-ref", idempotencyKey: "collection-key",
    recordedAt: "2026-12-02T00:00:00Z", status: "RECONCILIATION_REQUIRED", discrepancyCode: "ONLINE_RESERVATION_ACTIVE",
    verificationDiscrepancyCode: "ONLINE_RESERVATION_ACTIVE", verifiedBy: null, verifiedAt: null,
    paymentApplicationId: null, verificationIdempotencyKey: null,
  };

  function setup(role: "OWNER" | "STAFF", apiOverrides: Record<string, unknown> = {}) {
    sessionStorage.clear();
    const api = {
      recordStaffCollection: vi.fn().mockReturnValue(of(receipt)),
      paymentCollections: vi.fn().mockReturnValue(of([receipt])),
      verifyCollection: vi.fn().mockReturnValue(of({
        collectionId: receipt.id, invoiceId, status: "APPLIED", paymentApplicationId: "application-1",
        discrepancyCode: null, verifiedBy: staffId, verifiedAt: "2026-12-03T00:00:00Z", idempotencyKey: "verify-key",
      })),
      requestCashHandover: vi.fn().mockReturnValue(of({ id: "h1", collectionId: receipt.id, invoiceId,
        propertyId: invoiceId, staffUserId: staffId, amount: 400, collectionReference: "cash-ref", reference: "bag-1",
        requestIdempotencyKey: "request-key", handedOverAt: "2026-12-02T00:00:00Z", status: "PENDING_OWNER_CONFIRMATION",
        confirmedBy: null, confirmedAt: null, confirmationIdempotencyKey: null })),
      cashHandover: vi.fn().mockReturnValue(throwError(() => ({ status: 404 }))),
      confirmCashHandover: vi.fn(), invoice: vi.fn().mockReturnValue(of(invoice)),
      ...apiOverrides,
    };
    TestBed.configureTestingModule({ imports: [InvoiceCollectionsComponent], providers: [{ provide: BillingService, useValue: api }] });
    const fixture = TestBed.createComponent(InvoiceCollectionsComponent);
    fixture.componentRef.setInput("invoice", invoice);
    fixture.componentRef.setInput("role", role);
    fixture.componentRef.setInput("actorId", staffId);
    fixture.detectChanges();
    return { component: fixture.componentInstance, fixture, api };
  }

  it("sends STAFF intake with one stable idempotency key after an uncertain response", () => {
    const { component, api } = setup("STAFF", {
      recordStaffCollection: vi.fn()
        .mockReturnValueOnce(throwError(() => ({ status: 0 })))
        .mockReturnValueOnce(of(receipt)),
    });
    component.amount = 400; component.paymentMethod = "CASH"; component.reference = " cash-ref ";
    component.record();
    const first = (api.recordStaffCollection as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(first).toMatchObject({ amount: 400, paymentMethod: "CASH", reference: "cash-ref" });
    expect(first.idempotencyKey).toBeTruthy();
    component.record();
    const second = (api.recordStaffCollection as ReturnType<typeof vi.fn>).mock.calls[1][1];
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(component.staffCollections()).toEqual([receipt]);
    expect(component.invoiceStatus()).toBe("Đã phát hành");
  });

  it("keeps intake discrepancies separate and does not claim a ledger was applied", () => {
    const { component, fixture } = setup("STAFF");
    component.staffCollections.set([receipt]); fixture.detectChanges();
    expect(component.collectionLabel(receipt.status)).toBe("Cần đối soát");
    expect(component.discrepancyLabel(receipt.verificationDiscrepancyCode!)).toContain("giao dịch online");
    expect(fixture.nativeElement.textContent).toContain("không giảm công nợ");
    expect(fixture.nativeElement.textContent).not.toContain("Ledger đã áp dụng");
    expect(fixture.nativeElement.querySelector("button[aria-label='Xác minh collection']")).toBeNull();
  });

  it("loads OWNER collection and keeps the collection status separate from invoice status", () => {
    const blocked = { ...receipt, verificationDiscrepancyCode: "ACTUAL_RECEIPT_TIME_UNPROVEN" };
    const { component, fixture, api } = setup("OWNER", { paymentCollections: vi.fn().mockReturnValue(of([blocked])) });
    expect(api.paymentCollections).toHaveBeenCalledWith(invoiceId);
    expect(component.collections()).toEqual([blocked]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("Cần đối soát");
    expect(fixture.nativeElement.textContent).toContain("Đã phát hành");
    expect(fixture.nativeElement.textContent).toContain("RECONCILIATION_REQUIRED");
    expect(fixture.nativeElement.textContent).toContain("Chưa có bằng chứng xác minh thời điểm thực nhận");
    expect(fixture.nativeElement.textContent).toContain("Khoản thu chưa được áp dụng vào hóa đơn");
  });

  it("loads STAFF history and existing cash handover from the server when the invoice is reopened", () => {
    const handover = { id: "h1", collectionId: receipt.id, invoiceId, propertyId: invoiceId,
      staffUserId: staffId, amount: 400, collectionReference: "cash-ref", reference: "bag-1",
      requestIdempotencyKey: "request-key", handedOverAt: "2026-12-02T00:00:00Z",
      status: "PENDING_OWNER_CONFIRMATION", confirmedBy: null, confirmedAt: null, confirmationIdempotencyKey: null };
    const { component, api } = setup("STAFF", { cashHandover: vi.fn().mockReturnValue(of(handover)) });
    expect(api.paymentCollections).toHaveBeenCalledWith(invoiceId);
    expect(component.staffCollections()).toEqual([receipt]);
    expect(api.cashHandover).toHaveBeenCalledWith(invoiceId, receipt.id);
    expect(component.handovers()[receipt.id]).toEqual(handover);
    expect(component.validHandover(receipt)).toBe(false);
  });

  it("reloads collection history after intake and does not rely on the mutation response as history", () => {
    const { component, api } = setup("STAFF", { paymentCollections: vi.fn()
      .mockReturnValueOnce(of([receipt])).mockReturnValueOnce(of([{ ...receipt, reference: "server-authoritative" }])) });
    component.amount = 400; component.reference = "cash-ref"; component.record();
    expect(api.paymentCollections).toHaveBeenCalledTimes(2);
    expect(component.staffCollections()[0].reference).toBe("server-authoritative");
  });

  it("does not apply an older STAFF history response after switching account", () => {
    const stale = new Subject<PaymentCollection[]>();
    const other: PaymentCollection = { ...receipt, id: "44444444-4444-4444-8444-444444444444",
      staffUserId: "55555555-5555-4555-8555-555555555555", reference: "other-staff" };
    const { component, fixture, api } = setup("STAFF", { paymentCollections: vi.fn()
      .mockReturnValueOnce(stale).mockReturnValueOnce(of([other])) });
    fixture.componentRef.setInput("actorId", other.staffUserId);
    fixture.detectChanges();
    stale.next([receipt]);
    expect(api.paymentCollections).toHaveBeenCalledTimes(2);
    expect(component.staffCollections()).toEqual([other]);
  });

  it("refreshes authoritative invoice after OWNER verification applies a ledger", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const { component, api } = setup("OWNER");
    component.collections.set([{ ...receipt, status: "PENDING_OWNER_VERIFICATION", verificationDiscrepancyCode: null }]);
    component.verify({ ...receipt, status: "PENDING_OWNER_VERIFICATION", verificationDiscrepancyCode: null });
    expect(api.verifyCollection).toHaveBeenCalledWith(invoiceId, receipt.id, expect.any(String));
    expect(api.invoice).toHaveBeenCalledWith(invoiceId);
    expect(component.message()).toContain("Đang tải lại công nợ");
    confirm.mockRestore();
  });

  it("scopes separate pending money keys by operation, actor, role, and invoice", () => {
    const first = setup("STAFF");
    first.component.amount = 400; first.component.reference = "cash-ref"; first.component.record();
    const collectionKey = (first.api.recordStaffCollection as ReturnType<typeof vi.fn>).mock.calls[0][1].idempotencyKey;
    first.component.setHandoverReference(receipt.id, "bag-1"); first.component.requestHandover(receipt);
    const handoverKey = (first.api.requestCashHandover as ReturnType<typeof vi.fn>).mock.calls[0][3];
    expect(handoverKey).not.toBe(collectionKey);
    expect(first.api.cashHandover).toHaveBeenCalledTimes(3); // open, refresh after intake, and refresh after request
    first.fixture.destroy();
  });

  it("reloads authoritative handover after OWNER confirmation", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const pending: InvoiceCashHandover = { id: "h1", collectionId: receipt.id, invoiceId, propertyId: invoiceId,
      staffUserId: staffId, amount: 400, collectionReference: "cash-ref", reference: "bag-1",
      requestIdempotencyKey: "request-key", handedOverAt: "2026-12-02T00:00:00Z",
      status: "PENDING_OWNER_CONFIRMATION", confirmedBy: null, confirmedAt: null, confirmationIdempotencyKey: null };
    const confirmed: InvoiceCashHandover = { ...pending, status: "CONFIRMED", confirmedBy: "66666666-6666-4666-8666-666666666666",
      confirmedAt: "2026-12-03T00:00:00Z", confirmationIdempotencyKey: "confirm-key" };
    const { component, api } = setup("OWNER", {
      cashHandover: vi.fn().mockReturnValueOnce(of(pending)).mockReturnValueOnce(of(confirmed)),
      confirmCashHandover: vi.fn().mockReturnValue(of(confirmed)),
    });
    component.confirmHandover(receipt, pending);
    expect(api.confirmCashHandover).toHaveBeenCalledOnce();
    expect(api.cashHandover).toHaveBeenCalledTimes(2);
    expect(component.handovers()[receipt.id]).toEqual(confirmed);
    confirm.mockRestore();
  });
});
