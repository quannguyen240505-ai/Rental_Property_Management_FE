export type RentalContractStatus =
  "DRAFT" | "ACTIVE" | "ENDED" | "COMPLETED" | "CANCELLED";

export interface RentalContract {
  id: string;
  roomId: string;
  tenantProfileId: string;
  holdId?: string | null;
  status: RentalContractStatus;
  startDate: string;
  endDate: string;
  rentAmount: number;
  depositRequired: number;
}

export interface CreateRentalContractRequest {
  holdId?: string | null;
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
