import { Injectable } from "@angular/core";
import { defer, from, Observable, of } from "rxjs";

export interface ReceiptIntent {
  version: 1;
  intentId: string;
  principalId: string;
  holdId: string;
  propertyId: string;
  roomId: string;
  customerId: string;
  amount: number;
  paymentMethod: "CASH" | "BANK_TRANSFER";
  evidenceHash: string | null;
}
export const RECEIPT_INTENT_PREFIX = "rental:receipt-reconciliation:v1:";
export const principalUuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/** No raw evidence/token is retained. Uses the browser's established SHA-256. */
export function evidenceFingerprint(
  value: string | null,
): Observable<string | null> {
  if (value === null) return of(null);
  return defer(() =>
    from(
      crypto.subtle
        .digest("SHA-256", new TextEncoder().encode(value))
        .then((buffer) =>
          Array.from(new Uint8Array(buffer), (byte) =>
            byte.toString(16).padStart(2, "0"),
          ).join(""),
        ),
    ),
  );
}

@Injectable({ providedIn: "root" })
export class ReceiptIntentStore {
  private readonly memory = new Map<string, Map<string, ReceiptIntent>>();
  private prefix(principalId: string) {
    return RECEIPT_INTENT_PREFIX + principalId + ":";
  }
  private key(intent: ReceiptIntent) {
    return this.prefix(intent.principalId) + intent.intentId;
  }
  private cache(principalId: string) {
    let cached = this.memory.get(principalId);
    if (!cached) {
      cached = new Map();
      this.memory.set(principalId, cached);
    }
    return cached;
  }
  private valid(
    value: any,
    principalId: string,
    key: string,
  ): value is ReceiptIntent {
    const fields = [
      "version",
      "intentId",
      "principalId",
      "holdId",
      "propertyId",
      "roomId",
      "customerId",
      "amount",
      "paymentMethod",
      "evidenceHash",
    ];
    return (
      !!value &&
      typeof value === "object" &&
      Object.keys(value).length === fields.length &&
      fields.every((field) => Object.hasOwn(value, field)) &&
      value.version === 1 &&
      value.principalId === principalId &&
      principalUuid(value.intentId) &&
      principalUuid(value.holdId) &&
      key === this.prefix(principalId) + value.intentId &&
      [value.propertyId, value.roomId, value.customerId].every(
        (id) => typeof id === "string" && id.length > 0 && id.length <= 100,
      ) &&
      Number.isSafeInteger(value.amount) &&
      value.amount > 0 &&
      ["CASH", "BANK_TRANSFER"].includes(value.paymentMethod) &&
      (value.evidenceHash === null ||
        (typeof value.evidenceHash === "string" &&
          /^[a-f0-9]{64}$/.test(value.evidenceHash)))
    );
  }
  read(principalId: string): {
    intent: ReceiptIntent | null;
    blocked: boolean;
  } {
    if (!principalUuid(principalId)) return { intent: null, blocked: true };
    const cached = this.cache(principalId),
      seen = new Set<string>();
    let blocked = false;
    try {
      // Enumerate names, but read/parse only this principal's records.
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(this.prefix(principalId))) continue;
        try {
          const value = JSON.parse(localStorage.getItem(key) ?? "null");
          if (!this.valid(value, principalId, key)) {
            blocked = true;
            continue;
          }
          seen.add(value.intentId);
          const previous = cached.get(value.intentId);
          if (previous && JSON.stringify(previous) !== JSON.stringify(value)) {
            blocked = true;
            continue;
          }
          cached.set(value.intentId, value);
        } catch {
          blocked = true;
        }
      }
      if ([...cached.keys()].some((id) => !seen.has(id))) blocked = true;
    } catch {
      blocked = true;
    }
    return {
      intent:
        [...cached.values()].sort((a, b) =>
          a.intentId.localeCompare(b.intentId),
        )[0] ?? null,
      blocked,
    };
  }
  reserve(data: Omit<ReceiptIntent, "version" | "intentId">): ReceiptIntent {
    const current = this.read(data.principalId);
    if (current.blocked || current.intent)
      throw new Error("RECEIPT_INTENT_UNRESOLVED_OR_UNAVAILABLE");
    const intent: ReceiptIntent = {
      version: 1,
      intentId: crypto.randomUUID(),
      ...data,
    };
    const key = this.key(intent),
      raw = JSON.stringify(intent);
    if (!this.valid(intent, data.principalId, key))
      throw new Error("INVALID_RECEIPT_INTENT");
    localStorage.setItem(key, raw);
    this.cache(data.principalId).set(intent.intentId, intent);
    if (localStorage.getItem(key) !== raw)
      throw new Error("RECEIPT_INTENT_NOT_DURABLE");
    return intent;
  }
  resolve(intent: ReceiptIntent): boolean {
    try {
      const key = this.key(intent),
        raw = localStorage.getItem(key);
      if (raw === null) return false;
      const current = JSON.parse(raw);
      if (
        !this.valid(current, intent.principalId, key) ||
        JSON.stringify(current) !== JSON.stringify(intent)
      )
        return false;
      localStorage.removeItem(key);
      if (localStorage.getItem(key) !== null) return false;
      this.cache(intent.principalId).delete(intent.intentId);
      return true;
    } catch {
      return false;
    }
  }
}
