export type RentalContractStatus =
  "DRAFT" | "ACTIVE" | "ENDED" | "COMPLETED" | "CANCELLED";

export interface RentalContract {
  id: string;
  roomId: string;
  tenantProfileId: string;
  holdId?: string | null;
  creationRequestId?: string | null;
  status: RentalContractStatus;
  startDate: string;
  endDate: string;
  rentAmount: number;
  depositRequired: number;
  version?: number | null;
  applicableFees?: string[] | null;
  applicableFeesStatus?: string;
  applicableFeesVersion?: number;
  applicableFeesFingerprint?: string | null;
  applicableFeesPricingSnapshot?: ApplicableFeesPricingSnapshot | null;
}

export interface ApplicableFeePolicyItem {
  chargeCode: string;
  lineType: string;
  description: string;
  unit: string;
  unitPrice: number;
}

export interface ApplicableFeePolicy {
  policyId: string;
  version: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  items: ApplicableFeePolicyItem[];
  changeReason: string | null;
}

export interface ApplicableFeesPricingSnapshot {
  propertyId: string;
  currency: string;
  policy: Omit<ApplicableFeePolicy, "items"> & {
    items: (Omit<ApplicableFeePolicyItem, "unitPrice"> & { unitPrice: string })[];
  };
}

export interface ApplicableFeesPreview {
  contractId: string;
  propertyId: string;
  effectiveDate: string;
  currency: string;
  applicableFees: string[];
  applicableFeesVersion: number;
  applicableFeesFingerprint: string;
  policy: ApplicableFeePolicy;
  applicableFeesPricingSnapshot?: ApplicableFeesPricingSnapshot | null;
}

export interface ConfirmApplicableFeesRequest {
  applicableFees: string[];
  expectedFeesVersion: number;
  expectedFeesFingerprint: string;
  policyId: string;
  policyVersion: number;
}

export interface OccupancyIntervalRecord {
  intervalId: string;
  occupantId: string;
  primary: boolean;
  occupiedFrom: string;
  occupiedToExclusive: string | null;
}

export interface RecordOccupancyRequest {
  occupantId: string;
  primary: boolean;
  occupiedFrom: string;
  occupiedToExclusive: string | null;
}

export interface BillingPeriodRecord {
  contractId: string;
  periodNumber: number;
  periodStart: string;
  periodEndExclusive: string;
  rentAmount: number;
  termsVersion: number;
  occupancyCertified: boolean;
  certificationDateBlock?: string | null;
}

export interface CertifyOccupancyRequest {
  confirmed: boolean;
  certificationNote: string | null;
}

export interface OccupancyCertificationResponse {
  contractId: string;
  periodNumber: number;
  periodStart: string;
  periodEndExclusive: string;
  occupancyCertified: boolean;
}

export interface UpdateDraftContractRequest {
  expectedVersion: number;
  startDate: string;
  endDate: string;
  rentAmount: number;
  depositRequired: number;
}

export interface CancelDraftContractRequest {
  expectedVersion: number;
}

export interface CreateRentalContractRequest {
  holdId?: string | null;
  creationRequestId?: string;
  roomId: string;
  tenantProfileId: string;
  startDate: string;
  endDate: string;
  rentAmount: number;
  depositRequired: number;
}

export interface AppliedDepositReceipt {
  depositId: string;
  receiptId: string | null;
  receiptCode: string | null;
  sourceType: "HOLD" | "TOPUP" | "UNKNOWN";
  appliedAmount: number;
  status: "APPLIED";
}

export interface AppliedDeposits {
  summary: DepositSummary;
  receipts: AppliedDepositReceipt[];
}

export interface DepositSummary {
  contractId: string;
  depositRequired: number;
  depositApplied: number;
  depositRemaining: number;
}

export interface CheckoutRequest {
  checkoutDate: string;
  usedRoomOnCheckoutDate: boolean;
  notes: string | null;
}

export interface CheckoutSettlement {
  id: string;
  contractId: string;
  contractStatus: string;
  checkoutDate: string;
  appliedDeposit: number | null;
  deductionAmount: number | null;
  refundDue: number | null;
  usedRoomOnCheckoutDate: boolean | null;
  notes: string | null;
}
