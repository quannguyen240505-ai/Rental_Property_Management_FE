import { TestBed } from "@angular/core/testing";
import { of, Subject, throwError } from "rxjs";
import { vi } from "vitest";
import { Invoice, PaymentExtension } from "./billing.models";
import { BillingService } from "./billing.service";
import { PaymentExtensionsComponent } from "./payment-extensions.component";

describe("Invoice payment extensions", () => {
  const id = "invoice-1";
  const invoice: Invoice = {
    id, propertyId: "property", roomId: "room", contractId: "contract", tenantUserId: "tenant",
    billingPeriod: "2026-12", issueDate: "2026-12-04", dueDate: "2026-12-09", originalDueDate: "2026-12-09",
    status: "OVERDUE", createdBy: "owner", createdAt: "2026-12-04T00:00:00",
    totalAmount: 100, paidAmount: 0, outstandingAmount: 100, lines: [],
  };
  const pending: PaymentExtension = {
    id: "extension", invoiceId: id, tenantUserId: "tenant", reason: "Chờ lương",
    requestedDueDate: "2026-12-20", dueDateBeforeRequest: "2026-12-09", status: "PENDING",
    createdAt: "2026-12-10T10:00:00Z", reviewedAt: null, reviewedBy: null, reviewReason: null,
  };

  const details = {
    originalDueDate: "2026-12-09", effectiveDueDate: "2026-12-09",
    earliestRequestedDueDate: "2026-12-10", maxDueDate: "2026-12-24",
    approvedCount: 0, remainingApprovals: 2, history: [] as PaymentExtension[],
  };

  function setup(mode: "tenant" | "owner", rows: PaymentExtension[] = []) {
    const api = {
      paymentExtensionDetails: vi.fn().mockReturnValue(of({ ...details, history: rows })),
      invoice: vi.fn().mockReturnValue(of(invoice)),
      requestPaymentExtension: vi.fn().mockReturnValue(of(pending)),
      reviewPaymentExtension: vi.fn(),
    };
    TestBed.configureTestingModule({ providers: [{ provide: BillingService, useValue: api }] });
    const fixture = TestBed.createComponent(PaymentExtensionsComponent);
    fixture.componentRef.setInput("mode", mode);
    fixture.componentRef.setInput("invoice", invoice);
    const refreshed = vi.fn();
    fixture.componentInstance.invoiceRefreshed.subscribe(refreshed);
    fixture.detectChanges();
    return { fixture, api, refreshed, component: fixture.componentInstance, view: fixture.nativeElement as HTMLElement };
  }

  it("sends a tenant request, reloads from the server and disables a second request", () => {
    const { fixture, api, refreshed, component, view } = setup("tenant");
    expect(view.querySelector('input[type="date"]')).not.toBeNull();
    api.paymentExtensionDetails.mockReturnValue(of({ ...details, history: [pending] }));
    component.reason = " Chờ lương ";
    component.requestedDate = pending.requestedDueDate;
    component.request();
    fixture.detectChanges();
    expect(api.requestPaymentExtension).toHaveBeenCalledWith(id, pending.reason, pending.requestedDueDate);
    expect(refreshed).toHaveBeenCalledWith(invoice);
    expect(view.textContent).toContain("Chờ xử lý");
    expect(view.querySelector('input[type="date"]')).toBeNull();
    component.request();
    expect(api.requestPaymentExtension).toHaveBeenCalledTimes(1);
  });

  it.each(["approve", "reject"] as const)("reloads the official invoice and decision after %s", decision => {
    const { fixture, api, refreshed, component, view } = setup("owner", [pending]);
    const approved = decision === "approve";
    const result = approved ? { ...invoice, dueDate: pending.requestedDueDate, status: "ISSUED" } : invoice;
    const resolved = {
      ...pending, status: approved ? "APPROVED" : "REJECTED",
      reviewedAt: "2026-12-10T12:00:00Z", reviewReason: "Đã xem xét",
    };
    api.reviewPaymentExtension.mockReturnValue(of(resolved));
    api.paymentExtensionDetails.mockReturnValue(of({ ...details, history: [resolved] }));
    api.invoice.mockReturnValue(of(result));
    component.reviewReason = "Đã xem xét";
    component.review(pending, decision);
    fixture.detectChanges();
    expect(api.reviewPaymentExtension).toHaveBeenCalledWith(id, pending.id, decision, "Đã xem xét");
    expect(refreshed).toHaveBeenCalledWith(result);
    expect(view.textContent).toContain(approved ? "Đã chấp thuận" : "Đã từ chối");
    expect(view.textContent).not.toContain("Lý do quyết định");
  });

  it("asks for a refresh after a stale decision", () => {
    const { fixture, api, refreshed, component, view } = setup("owner", [pending]);
    api.reviewPaymentExtension.mockReturnValue(throwError(() => ({ status: 409 })));
    component.reviewReason = "Đã xem xét";
    component.review(pending, "approve");
    fixture.detectChanges();
    expect(refreshed).not.toHaveBeenCalled();
    expect(view.querySelector('[role="alert"]')?.textContent).toContain("Hãy cập nhật");
  });

  it("shows backend quota and dates, blocks outside the window and accepts the upper bound", () => {
    const { fixture, api, component, view } = setup("tenant");
    expect(view.textContent).toContain("09/12/2026");
    expect(view.textContent).toContain("24/12/2026");
    expect(view.textContent).toMatch(/Số lần còn lại\s*2/);
    const input = view.querySelector<HTMLInputElement>('input[type="date"]')!;
    expect(input.min).toBe("2026-12-10");
    expect(input.max).toBe("2026-12-24");
    component.reason = "Thỏa thuận";
    for (const invalid of ["2026-12-09", "2026-12-25"]) {
      component.requestedDate = invalid;
      component.request();
    }
    expect(api.requestPaymentExtension).not.toHaveBeenCalled();
    component.requestedDate = "2026-12-24";
    component.request();
    fixture.detectChanges();
    expect(api.requestPaymentExtension).toHaveBeenCalledWith(id, "Thỏa thuận", "2026-12-24");
  });

  it.each([
    [{ approvedCount: 2, remainingApprovals: 0 }, "đủ số lần"],
    [{ earliestRequestedDueDate: "2026-12-25" }, "Không còn ngày hợp lệ"],
  ])("disables a tenant request when the backend window is exhausted", (change, explanation) => {
    const { fixture, component, view } = setup("tenant");
    component.details.set({ ...details, ...change });
    fixture.detectChanges();
    expect(view.querySelector('input[type="date"]')).toBeNull();
    expect(view.textContent).toContain(explanation);
  });

  it("retries the same decision after a lost response", () => {
    const { api, component } = setup("owner", [pending]);
    api.reviewPaymentExtension.mockReturnValueOnce(throwError(() => ({ status: 503 })))
      .mockReturnValueOnce(of({ ...pending, status: "APPROVED" }));
    component.reviewReason = "Agreed";
    component.review(pending, "approve");
    component.review(pending, "approve");
    expect(api.reviewPaymentExtension.mock.calls).toEqual([
      [id, pending.id, "approve", "Agreed"], [id, pending.id, "approve", "Agreed"],
    ]);
  });

  it("refreshes the limits when the same invoice changes its effective date", () => {
    const { fixture, api, view } = setup("tenant");
    const effectiveDueDate = "2026-12-20";
    api.paymentExtensionDetails.mockReturnValue(of({
      ...details, effectiveDueDate, earliestRequestedDueDate: "2026-12-21", approvedCount: 1, remainingApprovals: 1,
    }));
    fixture.componentRef.setInput("invoice", { ...invoice, dueDate: effectiveDueDate });
    fixture.detectChanges();
    expect(api.paymentExtensionDetails.mock.calls).toEqual([[id], [id]]);
    expect(view.querySelector<HTMLInputElement>('input[type="date"]')?.min).toBe("2026-12-21");
  });

  it("ignores a write response from the previous invoice", () => {
    const { fixture, api, component, refreshed } = setup("owner", [pending]);
    const response = new Subject<PaymentExtension>();
    api.reviewPaymentExtension.mockReturnValue(response);
    component.reviewReason = "Agreed";
    component.review(pending, "approve");
    api.paymentExtensionDetails.mockReturnValue(of(details));
    fixture.componentRef.setInput("invoice", { ...invoice, id: "other-invoice" });
    fixture.detectChanges();
    response.next({ ...pending, status: "APPROVED" });
    expect(api.paymentExtensionDetails.mock.calls).toEqual([[id], ["other-invoice"]]);
    expect(refreshed).not.toHaveBeenCalled();
    expect(component.reviewReason).toBe("");
    expect(component.history()).toEqual([]);
  });
});
