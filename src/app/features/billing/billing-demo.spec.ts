import { TestBed } from "@angular/core/testing";
import { of } from "rxjs";
import { vi } from "vitest";
import { BillingComponent } from "./billing.component";
import { AuthService } from "../../core/auth/auth.service";
import { BillingService } from "./billing.service";
import { parseVnd } from "../../shared/vnd-money.directive";
describe("Billing financial regression", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  let c: BillingComponent;
  const api = {
    createInvoice: vi.fn().mockReturnValue(of({ id, status: "DRAFT" })),
  };
  beforeEach(() => {
    api.createInvoice.mockClear();
    TestBed.configureTestingModule({
      providers: [
        { provide: BillingService, useValue: api },
        { provide: AuthService, useValue: { role: () => "OWNER" } },
      ],
    }).overrideComponent(BillingComponent, { set: { template: "" } });
    c = TestBed.createComponent(BillingComponent).componentInstance;
  });
  it("calculates screenshot example as 2,550,000 VND and sends the same integer amounts", () => {
    c.draft = {
      propertyId: id,
      roomId: id,
      contractId: id,
      tenantUserId: id,
      billingPeriod: "2026-12",
      dueDate: "2026-12-10",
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
