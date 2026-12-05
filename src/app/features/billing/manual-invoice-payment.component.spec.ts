import { TestBed } from "@angular/core/testing";
import { of, Subject, throwError } from "rxjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ManualInvoicePaymentComponent } from "./manual-invoice-payment.component";
import { BillingService } from "./billing.service";
import { Invoice } from "./billing.models";

describe("Manual invoice money recording", () => {
  let c: ManualInvoicePaymentComponent;
  let api: any;
  const invoice = {
    id: "invoice",
    status: "ISSUED",
    totalAmount: 2550000,
    paidAmount: 0,
    outstandingAmount: 2550000,
  } as Invoice;
  beforeEach(() => {
    sessionStorage.clear();
    api = {
      manualPaymentResult: vi
        .fn()
        .mockReturnValue(throwError(() => ({ status: 404 }))),
      manualPayment: vi.fn().mockReturnValue(
        of({
          ...invoice,
          paidAmount: 2550000,
          outstandingAmount: 0,
          status: "PAID",
        }),
      ),
    };
    TestBed.configureTestingModule({
      imports: [ManualInvoicePaymentComponent],
      providers: [{ provide: BillingService, useValue: api }],
    });
    c = TestBed.createComponent(
      ManualInvoicePaymentComponent,
    ).componentInstance;
    c.invoice = invoice;
    c.ngOnChanges();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    c.reference = "CASH-001";
  });
  it("emits authoritative totals after paying the full outstanding amount", () => {
    const emit = vi.spyOn(c.paymentRecorded, "emit");
    expect(c.amount).toBe(2550000);
    c.submit();
    expect(api.manualPayment).toHaveBeenCalledWith(
      "invoice",
      expect.objectContaining({
        amount: 2550000,
        reference: "CASH-001",
        paymentMethod: "CASH",
      }),
    );
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        outstandingAmount: 0,
        status: "PAID",
      }),
    );
  });
  it("shows reconciliation for a partial receipt without emitting an invoice update", () => {
    api.manualPayment.mockReturnValue(throwError(() => ({
      status: 409,
      error: { message: "MANUAL_PAYMENT_RECONCILIATION_REQUIRED" },
    })));
    const emit = vi.spyOn(c.paymentRecorded, "emit");
    c.amount = 1000000;
    c.submit();
    expect(c.error()).toContain("Đã lưu khoản thu để đối soát");
    expect(c.reference).toBe("");
    expect(emit).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });
  it("ignores the old invoice response after switching to another invoice", () => {
    const oldResponse = new Subject<Invoice>();
    api.manualPayment.mockReturnValue(oldResponse);
    const emit = vi.spyOn(c.paymentRecorded, "emit");
    c.paymentMethod = "BANK_TRANSFER";
    c.submit();
    c.invoice = { ...invoice, id: "other", status: "PARTIALLY_PAID", outstandingAmount: 1000 };
    c.ngOnChanges();
    oldResponse.next({ ...invoice, status: "PAID" });
    expect(emit).not.toHaveBeenCalled();
    expect(c.amount).toBe(1000);
    expect(c.paymentMethod).toBe("CASH");
    expect(c.busy()).toBe(false);
    expect(sessionStorage.length).toBe(1);
  });
  it("blocks overpayment, fractional VND, zero and unsafe integers", () => {
    for (const n of [2550001, 1.8, 0, -1, NaN, Number.MAX_SAFE_INTEGER + 1]) {
      c.amount = n;
      c.submit();
    }
    expect(api.manualPayment).not.toHaveBeenCalled();
  });
  it("cannot record money for a draft invoice", () => {
    c.invoice = { ...invoice, status: "DRAFT" };
    c.amount = 1000000;
    c.submit();
    expect(api.manualPayment).not.toHaveBeenCalled();
  });
  it("requires a confirmation and bank/cash reference", () => {
    c.amount = 1000000;
    c.reference = " ";
    c.submit();
    expect(api.manualPayment).not.toHaveBeenCalled();
    c.reference = "BANK-01";
    vi.spyOn(window, "confirm").mockReturnValue(false);
    c.submit();
    expect(api.manualPayment).not.toHaveBeenCalled();
  });
  it("preserves retry identity across a page reload after a lost response", () => {
    api.manualPayment.mockReturnValue(throwError(() => ({ status: 503 })));
    c.amount = 1000000;
    c.submit();
    const previous = api.manualPayment.mock.calls[0][1];
    const reloaded = TestBed.createComponent(
      ManualInvoicePaymentComponent,
    ).componentInstance;
    reloaded.invoice = invoice;
    reloaded.ngOnChanges();
    reloaded.submit();
    expect(api.manualPayment.mock.calls[1][1]).toEqual(previous);
  });
  it("prevents a second submission while the first is in flight", () => {
    api.manualPayment.mockReturnValue(new Subject());
    c.amount = 1000000;
    c.submit();
    c.submit();
    expect(api.manualPayment).toHaveBeenCalledTimes(1);
  });
  it("reconciles an already applied payment after a lost response without sending money again", () => {
    api.manualPayment.mockReturnValue(throwError(() => ({ status: 503 })));
    c.amount = 1000000;
    c.submit();
    api.manualPaymentResult.mockReturnValue(
      of({
        ...invoice,
        paidAmount: 1000000,
        outstandingAmount: 1550000,
        status: "PARTIALLY_PAID",
      }),
    );
    const reloaded = TestBed.createComponent(
      ManualInvoicePaymentComponent,
    ).componentInstance;
    reloaded.invoice = {
      ...invoice,
      paidAmount: 1000000,
      outstandingAmount: 1550000,
      status: "PARTIALLY_PAID",
    };
    const emit = vi.spyOn(reloaded.paymentRecorded, "emit");
    reloaded.ngOnChanges();
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ paidAmount: 1000000 }),
    );
    expect(reloaded.amount).toBeNull();
    expect(api.manualPayment).toHaveBeenCalledTimes(1);
  });
});
