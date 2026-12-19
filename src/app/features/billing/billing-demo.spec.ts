import { TestBed } from "@angular/core/testing";
import { provideHttpClient } from "@angular/common/http";
import { of, throwError } from "rxjs";
import { vi } from "vitest";
import { BillingComponent } from "./billing.component";
import { AuthService } from "../../core/auth/auth.service";
import { BillingService } from "./billing.service";
import type { Invoice, InvoiceRequest } from "./billing.models";
import type { ContractSelection } from "../../shared/contract-picker.component";
import { parseVnd } from "../../shared/vnd-money.directive";
describe("Billing financial regression", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  let c: BillingComponent;
  const role = vi.fn(() => "OWNER");
  const api = {
    createInvoice: vi.fn<(request: InvoiceRequest) => unknown>()
      .mockReturnValue(of({ id, status: "DRAFT" })),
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
    api.createInvoice.mockReset().mockReturnValue(of({ id, status: "DRAFT" }));
    api.list.mockReset();
    api.issue.mockReset();
    api.rentalPeriod.mockReset();
    api.createRentalPeriodDraft.mockReset();
    TestBed.configureTestingModule({
      providers: [
        { provide: BillingService, useValue: api },
        { provide: AuthService, useValue: { role, userId: () => id } },
        provideHttpClient(),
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
    const context = { periodStart: "2026-02-28", periodEndExclusive: "2026-03-31", billableUntilExclusive: "2026-03-15" };
    const draft: Invoice = { ...cancelledInvoice, billingPeriod: null, rentalPeriodNumber: 2, status: "DRAFT" };
    api.rentalPeriod.mockReturnValue(of({ context, invoices: [] }));
    api.createRentalPeriodDraft.mockReturnValue(of(draft));
    api.issue.mockReturnValue(throwError(() => ({ status: 409, error: { message: "RENTAL_DRAFT_SOURCE_CHANGED" } })));

    c.rentalPeriod = key;
    c.loadRentalPeriod();
    expect(c.rentalContext()).toEqual(context);
    c.createRentalDraft();
    expect(api.createRentalPeriodDraft).toHaveBeenCalledWith({ ...key, applicableFees: [] });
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
    const context = { periodStart: "2026-02-01", periodEndExclusive: "2026-03-01", billableUntilExclusive: "2026-03-01" };
    const draft: Invoice = { ...cancelledInvoice, contractId: otherId, roomId: otherId, billingPeriod: null, rentalPeriodNumber: 1, status: "DRAFT" };
    api.rentalPeriod.mockReturnValue(of({ context, invoices: [] }));
    api.createRentalPeriodDraft.mockReturnValue(of(draft));

    c.selectRentalContract(selection(id, id));
    c.loadRentalPeriod();
    c.rentalFeeCodes = "INTERNET_WASTE, PARKING";

    c.selectRentalContract(selection(otherId, otherId));
    c.loadRentalPeriod();
    c.createRentalDraft();

    expect(api.createRentalPeriodDraft).toHaveBeenCalledWith({
      contractId: otherId, roomId: otherId, propertyId: id, periodNumber: 1, applicableFees: [],
    });
    expect(c.rentalFeeCodes).toBe("");
  });

  it("does not carry rental fee codes into a different contract's replacement draft", () => {
    const otherId = "22222222-2222-4222-8222-222222222222";
    const context = { periodStart: "2026-02-01", periodEndExclusive: "2026-03-01", billableUntilExclusive: "2026-03-01" };
    const source: Invoice = { ...cancelledInvoice, contractId: otherId, roomId: otherId, billingPeriod: null, rentalPeriodNumber: 1 };
    const replacement: Invoice = { ...source, id: "replacement", status: "DRAFT", replacesInvoiceId: source.id };
    api.rentalPeriod.mockReturnValueOnce(of({ context, invoices: [] }))
      .mockReturnValueOnce(of({ context, invoices: [source] }));
    api.createRentalPeriodDraft.mockReturnValue(of(replacement));

    c.rentalPeriod = { contractId: id, roomId: id, propertyId: id, periodNumber: 1 };
    c.loadRentalPeriod();
    c.rentalFeeCodes = "INTERNET_WASTE";
    c.prepareReplacement(source);
    c.createRentalDraft();

    expect(api.createRentalPeriodDraft).toHaveBeenCalledWith({
      contractId: otherId, roomId: otherId, propertyId: id, periodNumber: 1,
      replacesInvoiceId: source.id, applicableFees: [],
    });
    expect(c.rentalFeeCodes).toBe("");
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

  it("creates a linked draft while keeping the cancelled history read-only", () => {
    const fixture = TestBed.createComponent(BillingComponent);
    const component = fixture.componentInstance;
    component.tab = "invoice";
    component.invoice.set(cancelledInvoice);
    fixture.detectChanges();
    const view = fixture.nativeElement as HTMLElement;
    expect(view.textContent).toContain("Lý do hủy: Sai số tiền");
    expect(view.textContent).not.toContain("Hủy hóa đơn");

    api.list.mockReturnValue(of([cancelledInvoice]));
    component.prepareReplacement(cancelledInvoice);
    component.draft.lines[0].unitPrice = 150;
    expect(cancelledInvoice.lines[0].unitPrice).toBe(100);
    fixture.detectChanges();
    expect(view.textContent).toContain("Lịch sử hóa đơn cùng kỳ");
    const replacementId = "22222222-2222-4222-8222-222222222222";
    const replacement: Invoice = {
      ...cancelledInvoice, id: replacementId, replacesInvoiceId: id, status: "DRAFT",
      totalAmount: 150, outstandingAmount: 150, cancelledAt: null, cancelledBy: null, cancellationReason: null,
    };
    api.createInvoice.mockReturnValue(of(replacement));
    component.createInvoice();
    fixture.detectChanges();
    expect(api.createInvoice).toHaveBeenCalledWith(expect.objectContaining({
      replacesInvoiceId: id,
      billingPeriod: "2026-12",
      lines: [{ lineType: "RENT", description: "Tiền thuê", quantity: 1, unitPrice: 150 }],
    }));
    expect(component.invoice()?.id).toBe(replacementId);
    expect(view.textContent).toContain("Xem hóa đơn được thay thế");
    expect(view.textContent).toContain("Hạn thanh toán sẽ có sau khi phát hành.");
  });

  it("blocks known active invoices and handles a concurrent replacement conflict", () => {
    c.invoice.set(cancelledInvoice);
    api.list.mockReturnValue(of([cancelledInvoice, { ...cancelledInvoice, status: "DRAFT", id: "active" }]));
    c.prepareReplacement(cancelledInvoice);
    expect(c.draft.replacesInvoiceId).toBeUndefined();
    expect(c.error()).toContain("Kỳ đã có hóa đơn chưa hủy");

    api.list.mockReturnValue(of([cancelledInvoice]));
    c.prepareReplacement(cancelledInvoice);
    api.createInvoice.mockReturnValue(throwError(() => ({ status: 409 })));
    c.createInvoice();
    c.createInvoice();
    expect(api.createInvoice).toHaveBeenCalledTimes(1);
    expect(c.replacementConflict()).toBe(true);
    expect(c.invoice()).toBe(cancelledInvoice);
    expect(c.error()).toContain("Hãy tra cứu lại lịch sử kỳ");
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
      billingPeriod: "2026-12",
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
  it("calculates screenshot example as 2,550,000 VND and sends the same integer amounts", () => {
    c.draft = {
      propertyId: id,
      roomId: id,
      contractId: id,
      tenantUserId: id,
      billingPeriod: "2026-12",
      lines: [
        {
          lineType: "RENT",
          description: "Tiền thuê",
          quantity: 1,
          unitPrice: parseVnd("1.800.000")!,
        },
        {
          lineType: "ELECTRICITY",
          description: "Điện",
          quantity: 150,
          unitPrice: parseVnd("3.500")!,
        },
        {
          lineType: "WATER",
          description: "Nước",
          quantity: 15,
          unitPrice: parseVnd("15.000")!,
        },
      ],
    };
    expect(c.previewTotal()).toBe(2550000);
    c.createInvoice();
    expect(api.createInvoice.mock.calls[0][0]).not.toHaveProperty("dueDate");
    expect(api.createInvoice).toHaveBeenCalledWith(
      expect.objectContaining({
        lines: expect.arrayContaining([
          expect.objectContaining({ unitPrice: 3500 }),
          expect.objectContaining({ unitPrice: 15000 }),
        ]),
      }),
    );
  });
  it("does not show a misleading preview or submit fractional VND", () => {
    c.draft.lines = [
      { lineType: "RENT", description: "Rent", quantity: 1, unitPrice: 1.8 },
    ];
    expect(c.previewTotal()).toBeNull();
    c.createInvoice();
    expect(api.createInvoice).not.toHaveBeenCalled();
  });
  it("rejects fractional-dong products and overflow instead of rounding", () => {
    c.draft.lines = [
      { lineType: "OTHER", description: "Fee", quantity: 0.333, unitPrice: 1 },
    ];
    expect(c.previewTotal()).toBeNull();
    c.draft.lines = [
      {
        lineType: "OTHER",
        description: "Fee",
        quantity: 2,
        unitPrice: Number.MAX_SAFE_INTEGER,
      },
    ];
    expect(c.previewTotal()).toBeNull();
  });
  it("uses tenant user ID, not tenant profile ID, from the selected contract", () => {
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
    expect(c.draft.tenantUserId).toBe("actual-user");
    expect(c.draft.lines[0].unitPrice).toBe(1800000);
  });
});
