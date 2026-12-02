import { TestBed } from "@angular/core/testing";
import { Subject, of } from "rxjs";
import { describe, it, expect, vi } from "vitest";
import { DebtSummaryComponent } from "./debt-summary.component";
import { BillingService } from "./billing.service";

describe("Debt refresh after a money write", () => {
  it("queues a refresh while the previous summary is still loading", () => {
    const first = new Subject<any>();
    const api = {
      debts: vi
        .fn()
        .mockReturnValueOnce(first)
        .mockReturnValue(of({ outstandingAmount: 0 })),
    };
    TestBed.configureTestingModule({
      providers: [{ provide: BillingService, useValue: api }],
    });
    const component =
      TestBed.createComponent(DebtSummaryComponent).componentInstance;
    component.load();
    component.load();
    expect(api.debts).toHaveBeenCalledTimes(1);
    first.next({ outstandingAmount: 1000000 });
    first.complete();
    expect(api.debts).toHaveBeenCalledTimes(2);
    expect(component.summary()?.outstandingAmount).toBe(0);
  });
  it("uses the tenant endpoint for personal debt", () => {
    const api = {
      debts: vi.fn().mockReturnValue(of({ outstandingAmount: 1000000 })),
    };
    TestBed.configureTestingModule({
      providers: [{ provide: BillingService, useValue: api }],
    });
    const component =
      TestBed.createComponent(DebtSummaryComponent).componentInstance;
    component.mine = true;
    component.load();
    expect(api.debts).toHaveBeenCalledWith(true);
  });
});
