import { TestBed } from "@angular/core/testing";
import { of, throwError } from "rxjs";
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

  function setup(mode: "tenant" | "owner", rows: PaymentExtension[] = []) {
    const api = {
      paymentExtensions: vi.fn().mockReturnValue(of(rows)),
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
    api.paymentExtensions.mockReturnValue(of([pending]));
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
    api.paymentExtensions.mockReturnValue(of([resolved]));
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
});
