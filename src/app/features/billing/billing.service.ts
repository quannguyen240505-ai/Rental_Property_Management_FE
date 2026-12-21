import { Injectable, inject } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import {
  Invoice,
  InvoiceRequest,
  PaymentCollection,
  CollectionVerificationResult,
  InvoiceCashHandover,
  MeterReading,
  MeterReadingRequest,
  MeterRoom,
  RentalMeterReading,
  RentalPeriodContext,
  RentalPeriodKey,
  RoomMeter,
  RoomMeterHistory,
  OnlinePaymentRequest,
  OnlinePaymentTransaction,
  PaymentExtension,
  PaymentExtensionDetails,
} from "./billing.models";

export interface DebtSummary {
  invoiceCount: number;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  overdueAmount: number;
}
export interface PaymentHistoryEntry {
  id: string;
  amount: number;
  paymentMethod: "CASH" | "BANK_TRANSFER" | "PAYMENT_SERVICE" | "SETTLEMENT_DEPOSIT" | "SETTLEMENT_ADDITIONAL" | null;
  reference: string | null;
  appliedAt: string;
}
export interface PartialPaymentApproval {
  id: string;
  invoiceId: string;
  propertyId: string;
  approvedBy: string;
  amount: number;
  reason: string;
  approvedAt: string;
  status: "AVAILABLE" | "USED";
  applicationId: string | null;
}
export interface InvoicePage {
  content: Invoice[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}
@Injectable({ providedIn: "root" })
export class BillingService {
  recordStaffCollection(id: string, body: {
    amount: number;
    paymentMethod: "CASH" | "BANK_TRANSFER";
    reference: string;
    idempotencyKey: string;
    approvalId?: string;
  }) {
    return this.http.post<PaymentCollection>(
      `${this.collectionsUrl(id)}`, body,
    );
  }
  paymentCollections(id: string) {
    return this.http.get<PaymentCollection[]>(this.collectionsUrl(id));
  }
  verifyCollection(id: string, collectionId: string, idempotencyKey: string) {
    return this.http.post<CollectionVerificationResult>(
      `${this.collectionsUrl(id)}/${encodeURIComponent(collectionId)}/verify`,
      { idempotencyKey },
    );
  }
  requestCashHandover(id: string, collectionId: string, reference: string, idempotencyKey: string) {
    return this.http.post<InvoiceCashHandover>(
      `${this.collectionsUrl(id)}/${encodeURIComponent(collectionId)}/cash-handover`,
      { reference, idempotencyKey },
    );
  }
  cashHandover(id: string, collectionId: string) {
    return this.http.get<InvoiceCashHandover>(
      `${this.collectionsUrl(id)}/${encodeURIComponent(collectionId)}/cash-handover`,
    );
  }
  confirmCashHandover(id: string, collectionId: string, idempotencyKey: string) {
    return this.http.post<InvoiceCashHandover>(
      `${this.collectionsUrl(id)}/${encodeURIComponent(collectionId)}/cash-handover/confirm`,
      { idempotencyKey },
    );
  }
  private collectionsUrl(id: string) {
    return `/api/invoices/${encodeURIComponent(id)}/payment-collections`;
  }
  paymentExtensionDetails(id: string) {
    return this.http.get<PaymentExtensionDetails>(`${this.extensionsUrl(id)}/details`);
  }
  requestPaymentExtension(id: string, reason: string, requestedDueDate: string) {
    return this.http.post<PaymentExtension>(this.extensionsUrl(id), { reason, requestedDueDate });
  }
  reviewPaymentExtension(id: string, requestId: string, decision: "approve" | "reject", reviewReason: string) {
    return this.http.post<PaymentExtension>(
      `${this.extensionsUrl(id)}/${encodeURIComponent(requestId)}/${decision}`, { reviewReason },
    );
  }
  private extensionsUrl(id: string) {
    return `/api/invoices/${encodeURIComponent(id)}/payment-extensions`;
  }
  paymentHistory(invoiceId: string) {
    return this.http.get<PaymentHistoryEntry[]>(
      `/api/invoices/${encodeURIComponent(invoiceId)}/payment-history`,
    );
  }
  debts(mine = false) {
    return this.http.get<DebtSummary>(mine ? "/api/debts/me" : "/api/debts");
  }
  mine(page = 0) {
    return this.http.get<InvoicePage>("/api/invoices/me", {
      params: { page, size: 20 },
    });
  }
  manualPaymentResult(invoiceId: string, key: string) {
    return this.http.get<Invoice>(
      `/api/invoices/${invoiceId}/manual-payments/${key}`,
    );
  }
  partialPaymentApprovals(invoiceId: string) {
    return this.http.get<PartialPaymentApproval[]>(this.approvalsUrl(invoiceId));
  }
  approvePartialPayment(invoiceId: string, approvalId: string, body: { amount: number; reason: string }) {
    return this.http.put<PartialPaymentApproval>(
      `${this.approvalsUrl(invoiceId)}/${encodeURIComponent(approvalId)}`, body,
    );
  }
  private approvalsUrl(invoiceId: string) {
    return `/api/invoices/${encodeURIComponent(invoiceId)}/partial-payment-approvals`;
  }
  manualPayment(
    id: string,
    body: {
      amount: number;
      paymentMethod: "CASH" | "BANK_TRANSFER";
      reference: string;
      idempotencyKey: string;
      approvalId?: string;
    },
  ) {
    return this.http.post<Invoice>(
      `/api/invoices/${encodeURIComponent(id)}/manual-payments`,
      body,
    );
  }
  list(contractId: string, period: string) {
    return this.http.get<Invoice[]>("/api/invoices", {
      params: { contractId, period },
    });
  }
  listByRoom(roomId: string, period: string) {
    return this.http.get<Invoice[]>("/api/invoices", {
      params: { roomId, period },
    });
  }
  startOnlinePayment(request: OnlinePaymentRequest, idempotencyKey: string) {
    return this.http.post<OnlinePaymentTransaction>("/api/payments/transactions", request, {
      headers: { "Idempotency-Key": idempotencyKey },
    });
  }

  onlinePayment(id: string) {
    return this.http.get<OnlinePaymentTransaction>("/api/payments/transactions/" + encodeURIComponent(id));
  }

  private readonly http = inject(HttpClient);
  roomMeters(room: MeterRoom, boundaryDate = "") {
    return this.http.get<RoomMeterHistory>("/api/meter-readings/boundaries", {
      params: boundaryDate ? { ...room, boundaryDate } : { ...room },
    });
  }

  registerRoomMeter(body: MeterRoom & Omit<RoomMeter, "id">) {
    return this.http.post<RoomMeter>("/api/meter-readings/meters", body);
  }

  recordRentalMeterReading(body: MeterRoom & {
    meterId: string;
    measuredAt: string;
    value: number;
    replacementSerialNumber?: string;
    replacementInitialValue?: number;
    supersedesId?: string;
    reason?: string;
  }, image: File) {
    const form = new FormData();
    form.append("reading", new Blob([JSON.stringify(body)], { type: "application/json" }));
    form.append("image", image);
    return this.http.post<RentalMeterReading>("/api/meter-readings/boundaries", form);
  }

  decideRentalMeterReading(room: MeterRoom, id: string, action: "VERIFY" | "DISPUTE", reason?: string) {
    return this.http.post<RentalMeterReading>(`/api/meter-readings/boundaries/${encodeURIComponent(id)}/decision`,
      { action, reason }, { params: { ...room } });
  }

  rentalPeriod(key: RentalPeriodKey) {
    return this.http.get<{ context: RentalPeriodContext; invoices: Invoice[] }>("/api/invoices/rental-periods", {
      params: { ...key },
    });
  }

  createRentalPeriodDraft(body: RentalPeriodKey & { replacesInvoiceId?: string; applicableFees: string[] }) {
    return this.http.post<Invoice>("/api/invoices/rental-periods", body);
  }

  createReading(body: MeterReadingRequest) {
    return this.http.post<MeterReading>("/api/meter-readings", body);
  }
  createReadingWithImage(body: MeterReadingRequest, image: File) {
    const form = new FormData();
    form.append("reading", new Blob([JSON.stringify(body)], { type: "application/json" }));
    form.append("image", image);
    return this.http.post<MeterReading>("/api/meter-readings", form, {
      observe: "events",
      reportProgress: true,
    });
  }
  meterEvidence(id: string) {
    return this.http.get(`/api/meter-readings/evidence/${encodeURIComponent(id)}`, {
      responseType: "blob",
    });
  }
  readings(roomId: string, period: string) {
    return this.http.get<MeterReading[]>("/api/meter-readings", {
      params: { roomId, period },
    });
  }
  createInvoice(body: InvoiceRequest) {
    return this.http.post<Invoice>("/api/invoices", body);
  }
  invoice(id: string) {
    return this.http.get<Invoice>(`/api/invoices/${encodeURIComponent(id)}`);
  }
  cancel(id: string, reason: string) {
    return this.http.post<Invoice>("/api/invoices/" + encodeURIComponent(id) + "/cancel", { reason });
  }
  issue(id: string) {
    return this.http.post<Invoice>(
      `/api/invoices/${encodeURIComponent(id)}/issue`,
      {},
    );
  }
}
