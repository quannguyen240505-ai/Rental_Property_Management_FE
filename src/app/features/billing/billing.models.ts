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
export interface Invoice extends Omit<InvoiceRequest, 'lines' | 'billingPeriod'> {
  billingPeriod: string | null;
  rentalPeriodNumber?: number | null;
  id: string; status: InvoiceStatus; issueDate: string | null; dueDate: string | null;
  originalDueDate?: string | null;
  cancelledBy?: string | null; cancelledAt?: string | null; cancellationReason?: string | null;
  totalAmount: number; paidAmount: number; outstandingAmount: number;
  createdBy: string; createdAt: string; lines: InvoiceLine[];
}

export interface MeterRoom {
  propertyId: string;
  roomId: string;
}

export interface RoomMeter {
  id: string;
  utilityType: UtilityType;
  serialNumber: string;
  installedAt: string;
}

export interface RentalMeterReading {
  id: string;
  meterId: string;
  replacementMeterId: string | null;
  measuredAt: string;
  recordedAt: string;
  value: number;
  replacementInitialValue: number | null;
  evidenceUrl: string;
  revision: number;
  status: "PENDING" | "VERIFIED" | "DISPUTED";
  reason: string | null;
  disputeReason: string | null;
  current: boolean;
}

export interface RoomMeterHistory {
  meters: RoomMeter[];
  readings: RentalMeterReading[];
}

export interface RentalPeriodKey extends MeterRoom {
  contractId: string;
  periodNumber: number;
}

export interface RentalPeriodContext {
  applicableFees: string[] | null;
  applicableFeesStatus: "UNSPECIFIED" | "CONFIRMED";
  applicableFeesVersion: number;
  applicableFeesFingerprint: string | null;
  periodStart: string;
  periodEndExclusive: string;
  billableUntilExclusive: string;
}

export type CollectionStatus = "PENDING_OWNER_VERIFICATION" | "APPLIED" | "RECONCILIATION_REQUIRED";
export interface PaymentCollection {
  id: string;
  invoiceId: string;
  propertyId: string;
  staffUserId: string;
  amount: number;
  paymentMethod: "CASH" | "BANK_TRANSFER";
  approvalId: string | null;
  reference: string;
  idempotencyKey: string;
  recordedAt: string;
  status: CollectionStatus;
  discrepancyCode: string | null;
  verificationDiscrepancyCode: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  paymentApplicationId: string | null;
  verificationIdempotencyKey: string | null;
}

export interface CollectionVerificationResult {
  collectionId: string;
  invoiceId: string;
  status: "APPLIED" | "RECONCILIATION_REQUIRED";
  paymentApplicationId: string | null;
  discrepancyCode: string | null;
  verifiedBy: string;
  verifiedAt: string;
  idempotencyKey: string;
}

export interface InvoiceCashHandover {
  id: string;
  collectionId: string;
  invoiceId: string;
  propertyId: string;
  staffUserId: string;
  amount: number;
  collectionReference: string;
  reference: string;
  requestIdempotencyKey: string;
  handedOverAt: string;
  status: "PENDING_OWNER_CONFIRMATION" | "CONFIRMED";
  confirmedBy: string | null;
  confirmedAt: string | null;
  confirmationIdempotencyKey: string | null;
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
