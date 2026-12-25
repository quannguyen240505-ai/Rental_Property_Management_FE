import { beforeEach, describe, expect, it } from "vitest";
import { PendingMoneyRequest } from "./pending-money-request";

describe("Financial retry identity", () => {
  beforeEach(() => sessionStorage.clear());
  it("persists a key before sending and recovers the exact payload after reload", () => {
    const body = { amount: 1000000, reference: "BANK-1" };
    const first = new PendingMoneyRequest<typeof body>("invoice-1").prepare(
      body,
    );
    expect(
      new PendingMoneyRequest<typeof body>("invoice-1").prepare(body),
    ).toEqual(first);
  });
  it("refuses changing the amount or reference while the previous outcome is uncertain", () => {
    const r = new PendingMoneyRequest<{ amount: number; reference: string }>(
      "invoice-1",
    );
    r.prepare({ amount: 1000000, reference: "BANK-1" });
    expect(() => r.prepare({ amount: 500000, reference: "BANK-1" })).toThrow();
    expect(() => r.prepare({ amount: 1000000, reference: "BANK-2" })).toThrow();
  });
  it("uses a new key only after a confirmed successful response", () => {
    const r = new PendingMoneyRequest<{ amount: number }>("invoice-1");
    const first = r.prepare({ amount: 1000000 });
    r.complete();
    expect(r.prepare({ amount: 1000000 }).idempotencyKey).not.toBe(
      first.idempotencyKey,
    );
  });
});
