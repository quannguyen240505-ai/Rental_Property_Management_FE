import { Injectable, inject } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import {
  Invoice,
  InvoiceRequest,
  MeterReading,
  MeterReadingRequest,
} from "./billing.models";

export interface DebtSummary {
  invoiceCount: number;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  overdueAmount: number;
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
  manualPayment(
    id: string,
    body: {
      amount: number;
      paymentMethod: "CASH" | "BANK_TRANSFER";
      reference: string;
      idempotencyKey: string;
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
  private readonly http = inject(HttpClient);
  createReading(body: MeterReadingRequest) {
    return this.http.post<MeterReading>("/api/meter-readings", body);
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
  issue(id: string) {
    return this.http.post<Invoice>(
      `/api/invoices/${encodeURIComponent(id)}/issue`,
      {},
    );
  }
}
