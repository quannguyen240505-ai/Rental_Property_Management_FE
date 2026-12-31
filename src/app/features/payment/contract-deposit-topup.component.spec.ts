import { TestBed } from "@angular/core/testing";
import { of, Subject, throwError } from "rxjs";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { ContractDepositTopupComponent } from "./contract-deposit-topup.component";
import { PaymentService, ContractDepositTopup } from "./payment.service";
import { RentalService } from "../rental/rental.service";

describe("Contract deposit top-up flow", () => {
  let component: ContractDepositTopupComponent;
  let payment: any;
  let rental: any;
  const reported: ContractDepositTopup = {
    id: "receipt",
    contractId: "contract",
    amount: 1000000,
    paymentMethod: "CASH",
    evidenceUrl: null,
    idempotencyKey: "retry-key",
    status: "REPORTED",
  };
  beforeEach(async () => {
    sessionStorage.clear();
    payment = {
      topups: vi.fn().mockReturnValue(of([])),
      collectTopup: vi.fn().mockReturnValue(of(reported)),
      verifyTopup: vi
        .fn()
        .mockReturnValue(of({ ...reported, status: "OWNER_VERIFIED" })),
    };
    rental = {
      applyTopup: vi
        .fn()
        .mockReturnValue(
          of({
            contractId: "contract",
            depositRequired: 2000000,
            depositApplied: 2000000,
            depositRemaining: 0,
          }),
        ),
    };
    await TestBed.configureTestingModule({
      imports: [ContractDepositTopupComponent],
      providers: [
        { provide: PaymentService, useValue: payment },
        { provide: RentalService, useValue: rental },
      ],
    }).compileComponents();
    component = TestBed.createComponent(
      ContractDepositTopupComponent,
    ).componentInstance;
    component.contractId = "contract";
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });
  it("totals the verified receipts separately from reported money", () => {
    const verified = { ...reported, status: "OWNER_VERIFIED", id: "verified", amount: 5000 };
    expect(component.verifiedAmount()).toBeNull();
    payment.topups.mockReturnValue(of([reported, verified]));
    component.load();
    expect(component.verifiedAmount()).toBe(5000);
    expect(rental.applyTopup).not.toHaveBeenCalled();
    payment.topups.mockReturnValue(throwError(() => ({ status: 503 })));
    component.load();
    expect(component.verifiedAmount()).toBeNull();
  });

  it("does not submit fractional, negative, zero or unsafe VND", () => {
    for (const n of [0, -1, 1.8, NaN, Number.MAX_SAFE_INTEGER + 1]) {
      component.amount = n;
      component.collect();
    }
    expect(payment.collectTopup).not.toHaveBeenCalled();
  });
  it("collects reported money without implicitly verifying or applying it", () => {
    component.amount = 1000000;
    component.collect();
    expect(payment.collectTopup.mock.calls[0][1].amount).toBe(1000000);
    expect(payment.verifyTopup).not.toHaveBeenCalled();
    expect(rental.applyTopup).not.toHaveBeenCalled();
    expect(component.receipts()).toEqual([reported]);
  });
  it("reuses the same key after a lost response", () => {
    payment.collectTopup.mockReturnValue(throwError(() => ({ status: 503 })));
    component.amount = 1000000;
    component.collect();
    component.collect();
    expect(payment.collectTopup.mock.calls[0][1].idempotencyKey).toBe(
      payment.collectTopup.mock.calls[1][1].idempotencyKey,
    );
  });
  it("does not retry a changed amount with an uncertain original collection", () => {
    payment.collectTopup.mockReturnValue(throwError(() => ({ status: 503 })));
    component.amount = 500000;
    component.collect();
    component.amount = 1000000;
    component.collect();
    expect(payment.collectTopup).toHaveBeenCalledTimes(1);
    expect(component.error()).toContain("chưa được xác nhận");
  });
  it("prevents double clicking while collection is pending", () => {
    payment.collectTopup.mockReturnValue(new Subject());
    component.amount = 1000000;
    component.collect();
    component.collect();
    expect(payment.collectTopup).toHaveBeenCalledTimes(1);
  });
  it("requires an explicit owner confirmation for verification", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    component.verify(reported);
    expect(payment.verifyTopup).not.toHaveBeenCalled();
  });
  it("waits for customer confirmation before verifying a cash top-up", () => {
    component.verify(reported);
    expect(payment.verifyTopup).not.toHaveBeenCalled();
    component.verify({ ...reported, customerConfirmedAt: "2026-12-31T02:30:00" });
    expect(payment.verifyTopup).toHaveBeenCalledExactlyOnceWith("contract", "receipt");
  });
  it("requests a fresh balance and leaves the receipt unconfirmed after an apply timeout", () => {
    const receipt = { ...reported, status: "OWNER_VERIFIED" as const };
    const reload = vi.spyOn(component.depositRefreshRequested, "emit");
    rental.applyTopup.mockReturnValue(throwError(() => ({ status: 503 })));
    component.apply(receipt);
    expect(reload).toHaveBeenCalledOnce();
    expect(component.isApplied(receipt)).toBe(false);
    expect(rental.applyTopup).toHaveBeenCalledOnce();
  });

  it("updates deposit from Rental authoritative summary after applying a verified receipt", () => {
    const emit = vi.spyOn(component.depositApplied, "emit");
    component.apply({ ...reported, status: "OWNER_VERIFIED" });
    expect(rental.applyTopup).toHaveBeenCalledWith("contract", "receipt");
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ depositRemaining: 0, depositApplied: 2000000 }),
    );
    const receipt = { ...reported, status: "OWNER_VERIFIED" as const };
    expect(component.isApplied(receipt)).toBe(false);
  });

  it("locks a persisted receipt on a fresh instance even when metadata is unknown", () => {
    const receipt = { ...reported, status: "OWNER_VERIFIED" as const };
    component.appliedReceipts = [{ depositId: "row", receiptId: receipt.id, receiptCode: receipt.id,
      sourceType: "UNKNOWN", appliedAmount: receipt.amount, status: "APPLIED" }];
    expect(component.isApplied(receipt)).toBe(true);
    component.apply(receipt);
    expect(rental.applyTopup).not.toHaveBeenCalled();
    expect(component.isApplied({ ...receipt, id: "another-receipt" })).toBe(false);
  });
});
