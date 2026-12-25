import { signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { provideRouter, Router, UrlTree } from "@angular/router";
import { provideHttpClient, withInterceptors } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { of } from "rxjs";
import { AuthService } from "../../core/auth/auth.service";
import { authInterceptor } from "../../core/auth/auth.interceptor";
import { CashReconciliationComponent } from "./cash-reconciliation.component";
import { customerReceiptGuard } from "./payment.guard";
import { CustomerReceipt, PaymentService } from "./payment.service";

const receipt: CustomerReceipt = {
  receipt: {
    id: "old-receipt", receiptReference: "DC-before-promotion", receiptCode: "DC-before-promotion",
    holdId: "hold", roomId: "room", propertyId: "property", customerId: "same-user",
    amount: 500000, paymentMethod: "CASH", status: "OWNER_VERIFIED",
  },
  customerConfirmed: false,
};

describe("Personal receipt role guard", () => {
  it.each(["CUSTOMER", "TENANT", "OWNER", "STAFF", "UNRECOGNIZED", null])(
    "enforces personal read access for %s", role => {
      TestBed.configureTestingModule({ providers: [provideRouter([]), {
        provide: AuthService, useValue: { role: () => role, isAuthenticated: () => role !== null },
      }] });
      const result = TestBed.runInInjectionContext(() => customerReceiptGuard({} as never, {} as never));
      if (role === "CUSTOMER" || role === "TENANT") expect(result).toBe(true);
      else expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe(role === null ? "/login" : "/profile");
    },
  );
  it("rejects a stale TENANT role without an authenticated session", () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), {
      provide: AuthService, useValue: { role: () => "TENANT", isAuthenticated: () => false },
    }] });
    const result = TestBed.runInInjectionContext(() => customerReceiptGuard({} as never, {} as never));
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe("/login");
  });
});

describe("Personal receipt UI after CUSTOMER to TENANT promotion", () => {
  const role = signal<string | null>("CUSTOMER");
  let api: {
    myReceipts: ReturnType<typeof vi.fn>; confirmCash: ReturnType<typeof vi.fn>;
    availableCash: ReturnType<typeof vi.fn>; handovers: ReturnType<typeof vi.fn>;
    createHandover: ReturnType<typeof vi.fn>; reconcileHandover: ReturnType<typeof vi.fn>;
    receiptHistory: ReturnType<typeof vi.fn>;
  };
  beforeEach(() => {
    role.set("CUSTOMER");
    api = {
      myReceipts: vi.fn().mockReturnValue(of([receipt])), confirmCash: vi.fn().mockReturnValue(of(receipt)),
      availableCash: vi.fn().mockReturnValue(of([])), handovers: vi.fn().mockReturnValue(of([])),
      createHandover: vi.fn(), reconcileHandover: vi.fn(), receiptHistory: vi.fn(),
    };
    TestBed.configureTestingModule({ providers: [provideRouter([]),
      { provide: AuthService, useValue: { role, activeSessionId: () => 1,
        token: () => "receipt-session", userId: () => "same-user" } }, { provide: PaymentService, useValue: api },
    ] });
  });
  function render() {
    const fixture = TestBed.createComponent(CashReconciliationComponent);
    fixture.detectChanges();
    return fixture;
  }
  it("keeps the old receipt after promotion and removes confirm without a write", () => {
    const fixture = render();
    expect(fixture.nativeElement.textContent).toContain("DC-before-promotion");
    expect(fixture.nativeElement.querySelector("section.panel button")).not.toBeNull();
    role.set("TENANT");
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("DC-before-promotion");
    expect(fixture.nativeElement.textContent).toContain("OWNER_VERIFIED");
    expect(fixture.nativeElement.querySelector("section.panel button")).toBeNull();
    expect(fixture.nativeElement.querySelector('a[href="/payments/deposit-receipts"]')).toBeNull();
    fixture.componentInstance.confirm(receipt.receipt.id);
    expect(api.myReceipts).toHaveBeenCalledTimes(2);
    for (const fn of [api.confirmCash, api.availableCash, api.handovers, api.createHandover,
      api.reconcileHandover, api.receiptHistory]) expect(fn).not.toHaveBeenCalled();
  });
  it.each(["REPORTED", "CUSTOMER_CONFIRMED", "OWNER_VERIFIED", "RECONCILED", "TRANSFERRED", "CANCELLED"])(
    "renders historical %s as read-only for TENANT", status => {
      role.set("TENANT");
      api.myReceipts.mockReturnValue(of([{ ...receipt, receipt: { ...receipt.receipt, status } }]));
      const fixture = render();
      expect(fixture.nativeElement.textContent).toContain(status);
      expect(fixture.nativeElement.querySelector("section.panel button")).toBeNull();
      fixture.componentInstance.confirm("forged-receipt");
      expect(api.confirmCash).not.toHaveBeenCalled();
    },
  );
  it("preserves the existing CUSTOMER cash confirmation action", () => {
    const fixture = render();
    fixture.nativeElement.querySelector("section.panel button").click();
    expect(api.confirmCash).toHaveBeenCalledExactlyOnceWith("old-receipt");
    expect(api.myReceipts).toHaveBeenCalledTimes(2);
  });
  it.each(["BANK_TRANSFER", "CANCELLED", "ALREADY_CONFIRMED"])(
    "keeps the existing CUSTOMER non-confirmable UI case %s", kind => {
      api.myReceipts.mockReturnValue(of([{ ...receipt,
        customerConfirmed: kind === "ALREADY_CONFIRMED",
        receipt: { ...receipt.receipt, paymentMethod: kind === "BANK_TRANSFER" ? "BANK_TRANSFER" : "CASH",
          status: kind === "CANCELLED" ? "CANCELLED" : "REPORTED" },
      }]));
      const fixture = render();
      expect(fixture.nativeElement.querySelector("section.panel button")).toBeNull();
      expect(api.confirmCash).not.toHaveBeenCalled();
    },
  );
});

describe("Personal receipt HTTP identity boundary", () => {
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withInterceptors([authInterceptor])),
      provideHttpClientTesting(), { provide: AuthService, useValue: {
        token: () => "fresh-tenant-token", role: () => "TENANT", userId: () => "untrusted-local-id",
      } },
    ] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  it("loads only /me using bearer without client ownership IDs or mutations", () => {
    TestBed.inject(PaymentService).myReceipts().subscribe(rows => expect(rows).toEqual([receipt]));
    const request = http.expectOne("/api/deposit-receipts/me");
    expect(request.request.method).toBe("GET");
    expect(request.request.params.keys()).toEqual([]);
    expect(request.request.body).toBeNull();
    expect(request.request.headers.get("Authorization")).toBe("Bearer fresh-tenant-token");
    expect(request.request.headers.has("X-User-Id")).toBe(false);
    request.flush([receipt]);
  });
});
