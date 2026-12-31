export interface Deduction { description: string; evidenceReference: string; amount: number; }
export interface Draft {
  settlementId: string; contractId: string; checkoutId: string; status: string; draftVersion: number;
  recordedOutstandingAmount: number; rentalAvailableAmount: number; pendingDeductionAmount: number;
  deductions: Deduction[]; readiness: string;
}
export interface Plan {
  settlementId: string; contractId: string; checkoutId: string; finalInvoiceId: string; draftVersion: number;
  outstandingAmount: number; deductionAmount: number; eligibleDepositAmount: number;
  debtOffsetAmount: number; deductionOffsetAmount: number; refundDueAmount: number; additionalDueAmount: number;
  blockedReceipts: { sourceReceiptId: string; amount: number; reason: string }[];
  deductions: Deduction[];
}
export interface Preview { plan: Plan; planFingerprint: string; approvalAllowed: boolean; }
export interface Execution { plan: Plan; status: string; execution: { stage: string; holdAckId: string | null } | null; }
export interface Ledger { settlementId: string; checkoutId: string; contractId: string; settlementStatus: string; outstandingAmount: number; depositApplyAckId: string | null; ledgerFinalized: boolean; cancellationFenced: boolean; }
export interface ConfirmationEvidence extends Confirmation { id: string; }
export interface PaymentProof {
  settlementId: string; checkoutId: string; contractId: string;
  refundPaidAmount: number; additionalPaidAmount: number;
  refundStatus: string; additionalPaymentStatus: string;
  refundEvidenceFinalized: boolean; additionalPaymentEvidenceFinalized: boolean;
  cancellationFenced: boolean; pendingFinancialOperations: boolean;
  refundEvidenceReferences?: string[]; paymentEvidenceReferences?: string[];
  refundProof?: ConfirmationEvidence | null; additionalPaymentProof?: ConfirmationEvidence | null;
}
export interface Progress { billing: Ledger; payment: PaymentProof | null; }
export interface Confirmation { operationId: string; obligation: 'REFUND' | 'ADDITIONAL'; amount: number; method: 'CASH' | 'BANK_TRANSFER'; evidenceReference: string; actualAt: string; }
export type SettlementIdentity = Pick<Plan, 'settlementId' | 'checkoutId' | 'contractId'>;
export interface PendingConfirmation { identity: SettlementIdentity; request: Confirmation; }

export function sameSettlement(a: SettlementIdentity, b: SettlementIdentity): boolean {
  return a.settlementId === b.settlementId && a.checkoutId === b.checkoutId && a.contractId === b.contractId;
}

export function confirmationOutcome(pending: PendingConfirmation, proof: PaymentProof | null) {
  if (!proof || !sameSettlement(proof, pending.identity) || proof.cancellationFenced !== false || proof.pendingFinancialOperations !== false) return 'unresolved';
  const request = pending.request;
  const refund = request.obligation === 'REFUND';
  const status = refund ? proof.refundStatus : proof.additionalPaymentStatus;
  const paid = refund ? proof.refundPaidAmount : proof.additionalPaidAmount;
  const finalized = refund ? proof.refundEvidenceFinalized : proof.additionalPaymentEvidenceFinalized;
  const references = refund ? proof.refundEvidenceReferences : proof.paymentEvidenceReferences;
  const evidence = refund ? proof.refundProof : proof.additionalPaymentProof;
  if (status !== 'CONFIRMED' || finalized !== true || paid !== request.amount || !evidence ||
      !evidence.id?.trim() || references?.length !== 1 || references[0] !== evidence.id ||
      !evidence.operationId?.trim() || evidence.obligation !== request.obligation || evidence.amount !== paid ||
      !evidence.evidenceReference?.trim() || !['CASH', 'BANK_TRANSFER'].includes(evidence.method) ||
      !Number.isFinite(Date.parse(evidence.actualAt))) return 'unresolved';
  if (evidence.operationId !== request.operationId) return 'other-operation';
  return evidence.evidenceReference === request.evidenceReference && evidence.method === request.method &&
    evidence.actualAt.replace(/\.0+Z$/, 'Z') === request.actualAt.replace(/\.0+Z$/, 'Z') ? 'matched' : 'unresolved';
}
export interface Terminal { kind: string; rentalAckId: string | null; finishedAt: string | null; }
export const validVnd = (n: number) => Number.isSafeInteger(n) && n >= 0;
export function actualTime(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(value + ':00+07:00');
  return Number.isFinite(date.getTime()) && date.getTime() <= Date.now() && date.getUTCFullYear() >= 2000 ? date.toISOString() : null;
}
export function pendingObligation(p: Plan, proof: PaymentProof | null): 'REFUND' | 'ADDITIONAL' | null {
  if (!proof || proof.settlementId !== p.settlementId || proof.checkoutId !== p.checkoutId || proof.contractId !== p.contractId || proof.cancellationFenced !== false || proof.pendingFinancialOperations !== false) return null;
  if (validVnd(p.refundDueAmount) && p.refundDueAmount > 0 && proof.refundStatus === 'PENDING' && proof.refundPaidAmount === 0 && proof.refundEvidenceFinalized === false) return 'REFUND';
  if (validVnd(p.additionalDueAmount) && p.additionalDueAmount > 0 && proof.additionalPaymentStatus === 'PENDING' && proof.additionalPaidAmount === 0 && proof.additionalPaymentEvidenceFinalized === false) return 'ADDITIONAL';
  return null;
}
