import { actualTime, pendingObligation, validVnd, Plan, PaymentProof } from './settlement.models';
describe('Settlement UI guards', () => {
  const p = {settlementId:'s',contractId:'c',checkoutId:'x',refundDueAmount:100,additionalDueAmount:0} as Plan;
  const proof = {settlementId:'s',contractId:'c',checkoutId:'x',refundStatus:'PENDING',refundPaidAmount:0,refundEvidenceFinalized:false,cancellationFenced:false,pendingFinancialOperations:false} as PaymentProof;
  it('requires a matching, unfenced Payment response before confirmation', () => {
    expect(pendingObligation(p, null)).toBeNull();
    expect(pendingObligation(p, {...proof, checkoutId:'other'})).toBeNull();
    expect(pendingObligation(p, {...proof, cancellationFenced:true})).toBeNull();
    expect(pendingObligation(p, proof)).toBe('REFUND');
    expect(pendingObligation(p, {...proof, refundStatus:'CONFIRMED'})).toBeNull();
  });
  it('accepts whole VND only', () => { expect(validVnd(100)).toBe(true); expect(validVnd(-1)).toBe(false); expect(validVnd(0.5)).toBe(false); expect(validVnd(Number.MAX_SAFE_INTEGER + 1)).toBe(false); });
  it('uses Vietnam business time, not verification time', () => { expect(actualTime('2025-03-01T10:00')).toBe('2025-03-01T03:00:00.000Z'); expect(actualTime('')).toBeNull(); expect(actualTime('2999-01-01T00:00')).toBeNull(); });
});