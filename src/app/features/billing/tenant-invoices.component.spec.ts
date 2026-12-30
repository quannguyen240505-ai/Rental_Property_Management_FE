import { TestBed } from "@angular/core/testing";
import { Subject, of, throwError } from "rxjs";
import { describe, it, expect, vi } from "vitest";
import { TenantInvoicesComponent } from "./tenant-invoices.component";
import { BillingService } from "./billing.service";

describe("Tenant invoices", () => {
  function setup(mine: any) {
    const api = { mine, debts: vi.fn().mockReturnValue(of({})) };
    TestBed.configureTestingModule({
      providers: [{ provide: BillingService, useValue: api }],
    });
    return TestBed.createComponent(TenantInvoicesComponent).componentInstance;
  }
  it("loads a page without a caller supplied tenant identity", () => {
    const mine = vi
      .fn()
      .mockReturnValue(
        of({
          content: [],
          page: 1,
          totalElements: 21,
          totalPages: 2,
          size: 20,
        }),
      );
    const c = setup(mine);
    c.load(1);
    expect(mine).toHaveBeenCalledWith(1);
    expect(c.page()?.totalElements).toBe(21);
  });
  it("blocks concurrent page loads and clears stale invoice details", () => {
    const mine = vi.fn().mockReturnValue(new Subject());
    const c = setup(mine);
    c.selected.set({ id: "old" } as any);
    c.load(0);
    c.load(1);
    expect(mine).toHaveBeenCalledTimes(1);
    expect(c.selected()).toBeNull();
  });
  it("shows forbidden access rather than an empty invoice list", () => {
    const c = setup(
      vi.fn().mockReturnValue(throwError(() => ({ status: 403 }))),
    );
    c.load(0);
    expect(c.error()).toContain("Chỉ người thuê");
    expect(c.page()).toBeNull();
  });
});
