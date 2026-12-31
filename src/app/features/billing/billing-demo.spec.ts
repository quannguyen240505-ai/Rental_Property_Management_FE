import { TestBed } from "@angular/core/testing";
import { provideHttpClient } from "@angular/common/http";
import { provideRouter } from "@angular/router";
import { of, throwError } from "rxjs";
import { vi } from "vitest";
import { BillingComponent } from "./billing.component";
import { AuthService } from "../../core/auth/auth.service";
import { BillingService } from "./billing.service";
import type { Invoice } from "./billing.models";
import type { ContractSelection } from "../../shared/contract-picker.component";
describe("Billing financial regression", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  let c: BillingComponent;
  const role = vi.fn(() => "OWNER");
  const api = {
    issue: vi.fn(),
    rentalPeriod: vi.fn(),
    createRentalPeriodDraft: vi.fn(),
    list: vi.fn(),
    debts: vi.fn().mockReturnValue(of({})),
    paymentHistory: vi.fn().mockReturnValue(of([])),
    paymentCollections: vi.fn().mockReturnValue(of([])),
    cashHandover: vi.fn().mockReturnValue(of(null)),
    invoice: vi.fn().mockReturnValue(of({})),
    partialPaymentApprovals: vi.fn().mockReturnValue(of([])),
    paymentExtensionDetails: vi.fn().mockReturnValue(of({
      originalDueDate: null, effectiveDueDate: null, earliestRequestedDueDate: null, maxDueDate: null,
      approvedCount: 0, remainingApprovals: 2, history: [],
    })),
  };
  beforeEach(() => {
    role.mockReturnValue("OWNER");
    api.partialPaymentApprovals.mockClear();
    api.list.mockReset();
    api.issue.mockReset();
    api.rentalPeriod.mockReset();
    api.createRentalPeriodDraft.mockReset();
    TestBed.configureTestingModule({
      providers: [
        { provide: BillingService, useValue: api },
        { provide: AuthService, useValue: { role, userId: () => id } },
        provideHttpClient(),
        provideRouter([]),
      ],
    });
    c = TestBed.createComponent(BillingComponent).componentInstance;
  });
  const cancelledInvoice: Invoice = {
    id,
    propertyId: id,
    roomId: id,
    contractId: id,
    tenantUserId: id,
    billingPeriod: "2026-12",
    status: "CANCELLED",
    issueDate: null,
    dueDate: null,
    createdBy: id,
    createdAt: "2026-12-01T00:00:00",
    cancelledAt: "2026-12-02T00:00:00Z",
    cancelledBy: id,
    cancellationReason: "Sai số tiền",
    totalAmount: 100,
    paidAmount: 0,
    outstandingAmount: 0,
    lines: [{ id: "line", lineType: "RENT", description: "Tiền thuê", quantity: 1, unitPrice: 100, amount: 100 }],
  };

  it("creates a rental-period draft and displays the server's stale source error when issuing", () => {
    const key = { contractId: id, roomId: id, propertyId: id, periodNumber: 2 };
    const context = { periodStart: "2026-02-28", periodEndExclusive: "2026-03-31", billableUntilExclusive: "2026-03-15", applicableFees: [], applicableFeesStatus: "CONFIRMED", applicableFeesVersion: 1, applicableFeesFingerprint: "a".repeat(64) };
    const draft: Invoice = { ...cancelledInvoice, billingPeriod: null, rentalPeriodNumber: 2, status: "DRAFT" };
    api.rentalPeriod.mockReturnValue(of({ context, invoices: [] }));
    api.createRentalPeriodDraft.mockReturnValue(of(draft));
    api.issue.mockReturnValue(throwError(() => ({ status: 409, error: { message: "RENTAL_DRAFT_SOURCE_CHANGED" } })));

    c.rentalPeriod = key;
    c.loadRentalPeriod();
    expect(c.rentalContext()).toEqual(context);
    c.createRentalDraft();
    expect(api.createRentalPeriodDraft).toHaveBeenCalledWith({ ...key });
    expect(c.invoice()).toEqual(draft);
    c.confirmIssue = true;
    c.issueInvoice();
    expect(c.error()).toContain("Dữ liệu nguồn đã thay đổi");
    expect(c.invoice()?.status).toBe("DRAFT");
  });

  it("does not carry rental fee codes into a different contract's draft", () => {
    const otherId = "22222222-2222-4222-8222-222222222222";
    const selection = (contractId: string, roomId: string): ContractSelection => ({
      contract: {
        id: contractId, roomId, tenantProfileId: contractId, status: "ACTIVE",
        startDate: "2026-02-01", endDate: "2027-02-01", rentAmount: 1800000, depositRequired: 1000000,
      },
      room: {
        id: roomId, propertyId: id, code: roomId, title: "Room", description: null,
        floorNumber: null, areaM2: null, monthlyRent: 1800000, status: "OCCUPIED",
        published: true, createdAt: "2026-01-01", updatedAt: "2026-01-01",
      },
      tenant: { id: contractId, userId: contractId, fullName: "Tenant", phone: null, email: null },
    });
    const context = { periodStart: "2026-02-01", periodEndExclusive: "2026-03-01", billableUntilExclusive: "2026-03-01", applicableFees: [], applicableFeesStatus: "CONFIRMED", applicableFeesVersion: 1, applicableFeesFingerprint: "a".repeat(64) };
    const draft: Invoice = { ...cancelledInvoice, contractId: otherId, roomId: otherId, billingPeriod: null, rentalPeriodNumber: 1, status: "DRAFT" };
    api.rentalPeriod.mockReturnValueOnce(of({ context: { ...context, applicableFees: ["INTERNET_WASTE", "PARKING"] }, invoices: [] }))
      .mockReturnValueOnce(of({ context, invoices: [] }));
    api.createRentalPeriodDraft.mockReturnValue(of(draft));

    c.selectRentalContract(selection(id, id));
    c.loadRentalPeriod();
    expect(c.rentalContext()?.applicableFees).toEqual(["INTERNET_WASTE", "PARKING"]);

    c.selectRentalContract(selection(otherId, otherId));
    c.loadRentalPeriod();
    c.createRentalDraft();

    expect(api.createRentalPeriodDraft).toHaveBeenCalledWith({
      contractId: otherId, roomId: otherId, propertyId: id, periodNumber: 1,
    });
    expect(c.rentalContext()?.applicableFees).toEqual([]);
  });

  it("does not carry rental fee codes into a different contract's replacement draft", () => {
    const otherId = "22222222-2222-4222-8222-222222222222";
    const context = { periodStart: "2026-02-01", periodEndExclusive: "2026-03-01", billableUntilExclusive: "2026-03-01", applicableFees: [], applicableFeesStatus: "CONFIRMED", applicableFeesVersion: 1, applicableFeesFingerprint: "a".repeat(64) };
    const source: Invoice = { ...cancelledInvoice, contractId: otherId, roomId: otherId, billingPeriod: null, rentalPeriodNumber: 1 };
    const replacement: Invoice = { ...source, id: "replacement", status: "DRAFT", replacesInvoiceId: source.id };
    api.rentalPeriod.mockReturnValueOnce(of({ context: { ...context, applicableFees: ["INTERNET_WASTE"] }, invoices: [] }))
      .mockReturnValueOnce(of({ context, invoices: [source] }));
    api.createRentalPeriodDraft.mockReturnValue(of(replacement));

    c.rentalPeriod = { contractId: id, roomId: id, propertyId: id, periodNumber: 1 };
    c.loadRentalPeriod();
    expect(c.rentalContext()?.applicableFees).toEqual(["INTERNET_WASTE"]);
    c.prepareReplacement(source);
    c.createRentalDraft();

    expect(api.createRentalPeriodDraft).toHaveBeenCalledWith({
      contractId: otherId, roomId: otherId, propertyId: id, periodNumber: 1,
      replacesInvoiceId: source.id,
    });
    expect(c.rentalContext()?.applicableFees).toEqual([]);
  });

  it.each(["OWNER", "STAFF"])("shows approval controls only to OWNER in the billing workspace (%s)", (actor) => {
    role.mockReturnValue(actor);
    const fixture = TestBed.createComponent(BillingComponent);
    fixture.componentInstance.tab = "invoice";
    fixture.componentInstance.invoice.set({
      ...cancelledInvoice, status: "ISSUED", outstandingAmount: 100,
      issueDate: "2026-12-05", dueDate: "2026-12-10",
    });
    fixture.detectChanges();
    expect(!!fixture.nativeElement.querySelector("app-manual-invoice-payment")).toBe(actor === "OWNER");
    expect(api.partialPaymentApprovals).toHaveBeenCalledTimes(actor === "OWNER" ? 1 : 0);
  });

  it("blocks legacy creation and replacement while preserving cancelled invoice history", () => {
    c.invoice.set(cancelledInvoice);
    c.prepareReplacement(cancelledInvoice);


    expect(c.invoice()).toEqual(cancelledInvoice);
  });

  it("displays confirmed fees and blocks unspecified or invalid Rental contexts", () => {
    const fixture = TestBed.createComponent(BillingComponent);
    const component = fixture.componentInstance;
    component.tab = "invoice";
    const context = {
      periodStart: "2026-02-01", periodEndExclusive: "2026-03-01", billableUntilExclusive: "2026-03-01",
      applicableFees: ["INTERNET_WASTE"], applicableFeesStatus: "CONFIRMED" as const,
      applicableFeesVersion: 1, applicableFeesFingerprint: "a".repeat(64),
    };
    component.rentalContext.set(context);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("INTERNET_WASTE");
    expect(component.rentalFeeError()).toBe("");
    component.rentalContext.set({ ...context, applicableFees: null, applicableFeesStatus: "UNSPECIFIED",
      applicableFeesVersion: 0, applicableFeesFingerprint: null });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("OWNER");
    component.createRentalDraft();
    expect(api.createRentalPeriodDraft).not.toHaveBeenCalled();
    for (const applicableFees of [["1FEE"], ["_FEE"], ["parking"], [" PARKING"], ["A".repeat(65)],
        ["PARKING", "PARKING"], Array.from({ length: 101 }, (_, i) => "FEE_" + i)]) {
      component.rentalContext.set({ ...context, applicableFees });
      expect(component.rentalFeeError()).not.toBe("");
      component.createRentalDraft();
    }
    expect(api.createRentalPeriodDraft).not.toHaveBeenCalled();
    component.rentalContext.set({ ...context, applicableFees: ["A".repeat(64)] });
    expect(component.rentalFeeError()).toBe("");
    component.rentalContext.set({ ...context, applicableFeesVersion: 0 });
    component.createRentalDraft();
    expect(api.createRentalPeriodDraft).not.toHaveBeenCalled();
  });

  it("shows missing pricing errors from Billing", () => {
    c.rentalPeriod = { contractId: id, roomId: id, propertyId: id, periodNumber: 1 };
    c.rentalContext.set({
      periodStart: "2026-02-01", periodEndExclusive: "2026-03-01", billableUntilExclusive: "2026-03-01",
      applicableFees: ["INTERNET_WASTE"], applicableFeesStatus: "CONFIRMED",
      applicableFeesVersion: 1, applicableFeesFingerprint: "a".repeat(64),
    });
    api.createRentalPeriodDraft.mockReturnValue(throwError(() => ({
      status: 409, error: { message: "APPLICABLE_FEE_PRICE_MISSING" },
    })));
    c.createRentalDraft();
    expect(c.error()).toContain("Thiếu đơn giá");
    expect(c.invoice()).toBeNull();
  });

  it("shows the backend deadline after issuing and offers no date input", () => {
    const fixture = TestBed.createComponent(BillingComponent);
    const component = fixture.componentInstance;
    component.tab = "invoice";
    const draft: Invoice = {
      id,
      propertyId: id,
      roomId: id,
      contractId: id,
      tenantUserId: id,
      billingPeriod: null,
      rentalPeriodNumber: 2,
      status: "DRAFT",
      issueDate: null,
      dueDate: null,
      createdBy: id,
      createdAt: "2026-12-01T00:00:00",
      totalAmount: 100,
      paidAmount: 0,
      outstandingAmount: 100,
      lines: [],
    };
    component.invoice.set(draft);
    fixture.detectChanges();

    const view = fixture.nativeElement as HTMLElement;
    expect(view.querySelector('input[type="date"]')).toBeNull();
    expect(view.textContent).toContain("Hạn thanh toán sẽ có sau khi phát hành.");

    api.issue.mockReturnValue(of({
      ...draft, status: "ISSUED", issueDate: "2026-12-04", dueDate: "2026-12-09",
    }));
    component.confirmIssue = true;
    component.issueInvoice();
    fixture.detectChanges();

    expect(api.issue).toHaveBeenCalledWith(id);
    expect(view.textContent).toContain("Hạn: 09/12/2026");
  });
  it("keeps historical lookup scoped to the selected contract", () => {
    c.selectContract({
      contract: {
        id,
        roomId: id,
        tenantProfileId: "profile",
        rentAmount: 1800000,
        status: "ACTIVE",
        startDate: "2026-12-01",
        endDate: "2027-12-01",
        depositRequired: 1000000,
      },
      room: { id, propertyId: id, code: "A101" } as never,
      tenant: {
        id: "profile",
        userId: "actual-user",
        fullName: "Nguyễn An",
        phone: null,
        email: null,
      },
    });
    expect(c.historicalFilter.contractId).toBe(id);
    expect(c.historicalFilter.roomId).toBe(id);
    api.list.mockReturnValue(of([cancelledInvoice]));
    c.findInvoices();
    expect(api.list).toHaveBeenCalledWith(id, c.historicalFilter.billingPeriod);
    expect(c.invoice()).toEqual(cancelledInvoice);
  });
});
