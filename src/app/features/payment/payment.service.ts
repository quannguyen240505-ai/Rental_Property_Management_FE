import { HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";

export interface DepositReceipt {
  id: string;
  receiptReference: string;
  receiptCode: string;
  holdId: string;
  propertyId: string;
  roomId: string;
  customerId: string;
  collectedBy?: string;
  evidenceUrl?: string | null;
  amount: number;
  paymentMethod: "CASH" | "BANK_TRANSFER";
  status: string;
  createdAt?: string;
  updatedAt?: string;
  customerConfirmedAt?: string | null;
  cashHandoverStatus?: string;
}
export interface CustomerReceipt {
  receipt: DepositReceipt;
  customerConfirmed: boolean;
  contractId?: string;
}
export interface CashItem {
  receiptId: string;
  receiptCode?: string;
  propertyId: string;
  holdId: string;
  staffId: string;
  amount: number;
}
export interface CashHandover {
  handover: {
    id: string;
    propertyId: string;
    staffId: string;
    ownerId: string | null;
    totalAmount: number;
    status: string;
    handedOverAt: string;
    reconciledAt: string | null;
  };
  items: CashItem[];
}
export interface ReceiptAudit {
  changedBy: string;
  reason: string;
  changedAt: string;
}
export interface RentalEligibility {
  receiptId: string;
  receiptReference: string;
  holdId: string;
  propertyId: string;
  roomId: string;
  customerId: string;
  amount: number;
  status: string;
  verified: boolean;
  eligible: boolean;
  reason: string | null;
}
export interface CreateReceipt {
  holdId: string;
  amount: number;
  paymentMethod: "CASH" | "BANK_TRANSFER";
  evidenceUrl: string | null;
}
/** Property collection eligibility; distinct from receipt rental eligibility. */
export interface HoldCollectionEligibility {
  holdId: string;
  propertyId: string;
  roomId: string;
  customerId: string;
  holdStatus: string;
  roomStatus: string;
  expiresAt: string;
  eligible: boolean;
  reason: string | null;
}
export interface ContractDepositTopup {
  id: string;
  contractId: string;
  amount: number;
  paymentMethod: "CASH" | "BANK_TRANSFER";
  evidenceUrl: string | null;
  idempotencyKey: string;
  status: "REPORTED" | "OWNER_VERIFIED";
  customerConfirmedAt?: string | null;
}
export interface CreateTopup {
  amount: number;
  paymentMethod: "CASH" | "BANK_TRANSFER";
  evidenceUrl: string | null;
  idempotencyKey: string;
}
@Injectable({ providedIn: "root" })
export class PaymentService {
  private readonly http = inject(HttpClient);
  myReceipts() {
    return this.http.get<CustomerReceipt[]>("/api/deposit-receipts/me", {
      params: { includeTopups: true },
    });
  }
  confirmCash(id: string) {
    return this.http.post<CustomerReceipt>(`/api/deposit-receipts/${encodeURIComponent(id)}/customer-confirm`, {});
  }
  confirmTopupCash(id: string) {
    return this.http.post<CustomerReceipt>(
      `/api/deposit-receipts/${encodeURIComponent(id)}/topup-customer-confirm`,
      {},
    );
  }
  availableCash() {
    return this.http.get<CashItem[]>("/api/cash-handovers/available");
  }
  handovers() {
    return this.http.get<CashHandover[]>("/api/cash-handovers");
  }
  createHandover(receiptIds: string[]) {
    return this.http.post<CashHandover>("/api/cash-handovers", { receiptIds });
  }
  reconcileHandover(id: string) {
    return this.http.post<CashHandover>(`/api/cash-handovers/${encodeURIComponent(id)}/reconcile`, {});
  }
  receiptHistory(id: string) {
    return this.http.get<ReceiptAudit[]>(`/api/deposit-receipts/${encodeURIComponent(id)}/history`);
  }
  topups(contractId: string) {
    return this.http.get<ContractDepositTopup[]>(
      `/api/payments/contracts/${encodeURIComponent(contractId)}/deposit-topups`,
    );
  }
  collectTopup(contractId: string, request: CreateTopup) {
    return this.http.post<ContractDepositTopup>(
      `/api/payments/contracts/${encodeURIComponent(contractId)}/deposit-topups`,
      request,
    );
  }
  verifyTopup(contractId: string, receiptId: string) {
    return this.http.post<ContractDepositTopup>(
      `/api/payments/contracts/${encodeURIComponent(contractId)}/deposit-topups/${encodeURIComponent(receiptId)}/verify`,
      {},
    );
  }
  byHold(holdId: string) {
    return this.http.get<DepositReceipt[]>("/api/deposit-receipts", {
      params: { holdId },
    });
  }
  approvalReadiness(holdId: string) {
    return this.http.get<unknown>(
      `/api/room-holds/${encodeURIComponent(holdId)}/approval-readiness`,
    );
  }
  holdEligibility(holdId: string) {
    return this.http.get<HoldCollectionEligibility>(
      `/api/room-holds/${encodeURIComponent(holdId)}/deposit-eligibility`,
    );
  }
  create(body: CreateReceipt) {
    return this.http.post<DepositReceipt>("/api/deposit-receipts", body);
  }
  verify(id: string) {
    return this.http.post<DepositReceipt>(
      `/api/deposit-receipts/${encodeURIComponent(id)}/verify`,
      {},
    );
  }
  eligibility(id: string) {
    return this.http.get<RentalEligibility>(
      `/api/deposit-receipts/${encodeURIComponent(id)}/rental-eligibility`,
    );
  }
}
