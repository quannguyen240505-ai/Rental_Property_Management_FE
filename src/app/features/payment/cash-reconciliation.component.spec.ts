import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { vi } from "vitest";
import { AuthService } from "../../core/auth/auth.service";
import { CashReconciliationComponent } from "./cash-reconciliation.component";

describe("Cash reconciliation after authorization is denied", () => {
  const batch = {
    handover: { id: "batch", status: "PENDING", totalAmount: 42000, handedOverAt: "2026-12-30T01:00:00" },
    items: [{ receiptId: "receipt", amount: 42000 }],
  };
  const url = "/api/cash-handovers";

  it("re-reads the status after a timed-out handover and never retries the POST", async () => {
    vi.useFakeTimers();
    try {
      TestBed.configureTestingModule({
        imports: [CashReconciliationComponent],
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          provideRouter([]),
          { provide: AuthService, useValue: {
            role: () => "STAFF", activeSessionId: () => 1, token: () => "qa", userId: () => "staff",
          } },
        ],
      });
      const http = TestBed.inject(HttpTestingController);
      const component = TestBed.createComponent(CashReconciliationComponent).componentInstance;
      const item = { receiptId: "receipt", propertyId: "property", holdId: "hold", staffId: "staff", amount: 42000 };
      http.expectOne(url + "/available").flush([item]);
      http.expectOne(url).flush([]);
      component.toggle(item);
      component.create();
      const post = http.expectOne({ method: "POST", url });
      await vi.advanceTimersByTimeAsync(20_001);
      expect(post.cancelled).toBe(true);
      expect(component.outcomeUnknown()).toBe(true);
      component.create();
      http.expectNone({ method: "POST", url });
      http.expectOne(url + "/available").flush([]);
      http.expectOne({ method: "GET", url }).flush([batch]);
      expect(component.outcomeUnknown()).toBe(false);
      expect(component.selected()).toEqual([]);
      expect(component.handovers()).toEqual([batch]);
      http.verify();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([401, 403])("clears cached financial data on %i and only unlocks after a fresh read", (status) => {
    TestBed.configureTestingModule({
      imports: [CashReconciliationComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: {
          role: () => "OWNER", activeSessionId: () => 1, token: () => "qa", userId: () => "owner",
        } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(CashReconciliationComponent);
    const component = fixture.componentInstance;
    http.expectOne(url + "/available").flush([]);
    http.expectOne(url).flush([batch]);
    component.history("receipt");
    http.expectOne("/api/deposit-receipts/receipt/history").flush([
      { reason: "OWNER_VERIFICATION", changedBy: "owner", changedAt: "2026-12-30T01:15:00" },
    ]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("42.000");
    expect(fixture.nativeElement.textContent).toContain("Chủ trọ xác minh tiền thực nhận");

    component.reload();
    const late = http.expectOne(url + "/available");
    http.expectOne(url).flush({}, { status, statusText: "Denied" });
    expect(late.cancelled).toBe(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain("42.000");
    expect(fixture.nativeElement.textContent).not.toContain("Chủ trọ xác minh tiền thực nhận");
    expect(component.audit()).toEqual([]);
    expect(component.auditId()).toBe("");
    expect(component.selected()).toEqual([]);
    component.reconcile("batch");
    http.expectNone((req) => req.method === "POST");

    component.reload();
    http.expectOne(url + "/available").flush([]);
    http.expectOne(url).flush([batch]);
    expect(component.accessDenied()).toBe(false);
    expect(component.handovers()).toEqual([batch]);
    http.verify();
  });
});
