export type UtilityType = 'ELECTRICITY' | 'WATER';
export type LineType = 'RENT' | 'ELECTRICITY' | 'WATER' | 'SERVICE_FEE' | 'OTHER';
export type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE' | 'CANCELLED';
export interface MeterReadingRequest {
  propertyId: string; roomId: string; billingPeriod: string; utilityType: UtilityType;
  previousReading: number; currentReading: number; meterReplaced: boolean;
  meterReplacementReason: string | null; evidenceUrl: string | null;
}
export interface MeterReading extends MeterReadingRequest {
  id: string; consumption: number; recordedBy: string; recordedAt: string;
}
export interface InvoiceLineRequest {
  lineType: LineType; description: string; quantity: number; unitPrice: number;
}
export interface InvoiceLine extends InvoiceLineRequest { id: string; amount: number; }
export interface InvoiceRequest {
  propertyId: string; roomId: string; contractId: string; tenantUserId: string;
  billingPeriod: string; lines: InvoiceLineRequest[];
  replacesInvoiceId?: string | null;
}
export interface Invoice extends Omit<InvoiceRequest, 'lines'> {
  id: string; status: InvoiceStatus; issueDate: string | null; dueDate: string | null;
  originalDueDate?: string | null;
  cancelledBy?: string | null; cancelledAt?: string | null; cancellationReason?: string | null;
  totalAmount: number; paidAmount: number; outstandingAmount: number;
  createdBy: string; createdAt: string; lines: InvoiceLine[];
}

export interface PaymentExtension {
  id: string;
  invoiceId: string;
  tenantUserId: string;
  reason: string;
  requestedDueDate: string;
  dueDateBeforeRequest: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CLOSED_PAID";
  createdAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewReason: string | null;
}

export interface PaymentExtensionDetails {
  originalDueDate: string | null;
  effectiveDueDate: string | null;
  maxDueDate: string | null;
  earliestRequestedDueDate: string | null;
  approvedCount: number;
  remainingApprovals: number;
  history: PaymentExtension[];
}

export interface OnlinePaymentRequest {
  invoiceId: string;
  amount: number;
}

export interface OnlinePaymentTransaction {
  id: string;
  invoiceId: string;
  amount: number;
  currency: "VND";
  provider: string;
  status: "PENDING" | "SUCCESS" | "FAILED" | "CANCELLED" | "TIMEOUT";
  checkoutUrl: string | null;
  qrPayload?: string | null;
  billingApplied: boolean;
}
