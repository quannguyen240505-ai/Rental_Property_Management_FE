import { TestBed } from "@angular/core/testing";
import { Subject, of, throwError } from "rxjs";
import { describe, expect, it, vi } from "vitest";
import { BillingService, PaymentHistoryEntry } from "./billing.service";
import { PaymentHistoryComponent } from "./payment-history.component";

const entry: PaymentHistoryEntry = {
  id: "p1",
  amount: 250000,
  paymentMethod: "CASH",
  reference: "cash-ref",
  appliedAt: "2026-12-04T10:30:00",
};

describe("Payment history", () => {
  function setup(paymentHistory: ReturnType<typeof vi.fn>) {
    TestBed.configureTestingModule({
      providers: [{ provide: BillingService, useValue: { paymentHistory } }],
    });
    const fixture = TestBed.createComponent(PaymentHistoryComponent);
    fixture.componentRef.setInput("invoiceId", "invoice-1");
    fixture.detectChanges();
    return fixture;
  }


  it.each([
    ["CASH", "Tiền mặt"],
    ["BANK_TRANSFER", "Chuyển khoản"],
    ["PAYMENT_SERVICE", "Thanh toán online"],
    ["SETTLEMENT_DEPOSIT", "Khấu trừ tiền cọc"],
    ["SETTLEMENT_ADDITIONAL", "Thanh toán bổ sung khi quyết toán"],
    [null, "Chưa có thông tin"],
  ] as const)("renders payment method %s correctly", (method, label) => {
    const api = vi.fn().mockReturnValue(
      of([{ ...entry, paymentMethod: method }])
    );
    const fixture = setup(api);
    expect(
      fixture.nativeElement.querySelector("tbody").textContent
    ).toContain(label);
  });

  it("renders loading, then reloads for an OWNER after a payment", () => {
    const pending = new Subject<PaymentHistoryEntry[]>();
    const api = vi.fn().mockReturnValueOnce(pending).mockReturnValueOnce(of([entry]));
    const fixture = setup(api);
    expect(fixture.nativeElement.querySelector('[role="status"]')).not.toBeNull();
    pending.next([]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("Chưa có khoản thanh toán");
    fixture.componentRef.setInput("showReference", true);
    fixture.componentRef.setInput("refresh", 1);
    fixture.detectChanges();
    expect(api.mock.calls).toEqual([["invoice-1"], ["invoice-1"]]);
    expect(fixture.nativeElement.querySelector("tbody").textContent).toContain("cash-ref");
  });

  it("offers retry and hides the reference in the tenant view", () => {
    const api = vi.fn().mockReturnValueOnce(throwError(() => new Error())).mockReturnValueOnce(of([entry]));
    const fixture = setup(api);
    expect(fixture.nativeElement.querySelector('[role="alert"]')).not.toBeNull();
    fixture.nativeElement.querySelector("button").click();
    fixture.detectChanges();
    const text = fixture.nativeElement.querySelector("tbody").textContent;
    expect(text).toContain("Tiền mặt");
    expect(text).toContain("250.000");
    expect(text).not.toContain("cash-ref");
  });

  it("cancels a pending request when the selected invoice changes", () => {
    const old = new Subject<PaymentHistoryEntry[]>();
    const api = vi.fn().mockReturnValueOnce(old).mockReturnValueOnce(of([]));
    const fixture = setup(api);
    fixture.componentRef.setInput("invoiceId", "invoice-2");
    fixture.detectChanges();
    old.next([entry]);
    fixture.detectChanges();
    expect(api.mock.calls).toEqual([["invoice-1"], ["invoice-2"]]);
    expect(fixture.nativeElement.querySelector("tbody")).toBeNull();
  });
});
