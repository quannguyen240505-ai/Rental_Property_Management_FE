import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { RentalService } from '../rental/rental.service';
import { ContractSelection } from '../../shared/contract-picker.component';
import { BillingService } from './billing.service';
import { SettlementComponent } from './settlement.component';
import { PaymentProof, Plan } from './settlement.models';
import { SettlementService } from './settlement.service';

describe('Settlement confirmation recovery', () => {
  const identity = { settlementId: 'settlement', checkoutId: 'checkout', contractId: 'contract' };
  const plan = { ...identity, refundDueAmount: 5000, additionalDueAmount: 0 } as Plan;
  const state = { plan, status: 'PROCESSING', execution: { stage: 'HELD', holdAckId: 'hold' } };
  const unpaid: PaymentProof = {
    ...identity, refundStatus: 'PENDING', additionalPaymentStatus: 'NOT_REQUIRED',
    refundPaidAmount: 0, additionalPaidAmount: 0, refundEvidenceFinalized: false,
    additionalPaymentEvidenceFinalized: true, cancellationFenced: false, pendingFinancialOperations: false,
  };

  function submitWithLostResponse() {
    const api = {
      draft: vi.fn().mockReturnValue(of({ ...identity, status: 'PROCESSING', deductions: [] })),
      execution: vi.fn().mockReturnValue(of(state)),
      progress: vi.fn(),
      confirm: vi.fn().mockReturnValue(throwError(() => ({ status: 0 }))),
    };
    TestBed.configureTestingModule({ providers: [
      { provide: SettlementService, useValue: api },
      { provide: BillingService, useValue: {} },
      { provide: AuthService, useValue: { role: () => 'OWNER', userId: () => 'owner' } },
      { provide: RentalService, useValue: { getSettlement: () => of({ id: identity.checkoutId, contractId: identity.contractId }) } },
    ] });
    const component = TestBed.runInInjectionContext(() => new SettlementComponent());
    component.selected = { contract: { id: identity.contractId } } as ContractSelection;
    component.state.set(state);
    component.proof.set(unpaid);
    component.method = 'CASH';
    component.reference = 'refund-receipt';
    component.receivedAt = '2025-03-01T10:00';
    component.actualConfirmed = true;
    component.confirmPayment();
    const pending = component.retry!;
    expect(api.confirm).toHaveBeenCalledWith(identity.settlementId, pending.request);
    const confirmed: PaymentProof = {
      ...unpaid, refundStatus: 'CONFIRMED', refundPaidAmount: 5000, refundEvidenceFinalized: true,
      refundEvidenceReferences: ['proof'], refundProof: { ...pending.request, id: 'proof', actualAt: '2025-03-01T03:00:00Z' },
    };
    const refresh = (proof: PaymentProof) => {
      api.progress.mockReturnValue(of({ billing: identity, payment: proof }));
      component.refresh();
      expect(api.confirm).toHaveBeenCalledTimes(1);
    };
    return { component, api, pending, confirmed, refresh };
  }

  it('keeps the pending request when GET progress fails', () => {
    const { component, api, pending } = submitWithLostResponse();
    api.progress.mockReturnValue(throwError(() => ({ status: 503 })));
    component.refresh();
    expect(component.retry).toBe(pending);
    expect(component.reference).toBe('refund-receipt');
    expect(component.error()).toContain('Chưa tải được');
    expect(api.confirm).toHaveBeenCalledTimes(1);
  });

  it('keeps the request after a mismatched settlement identity', () => {
    const { component, pending, confirmed, refresh } = submitWithLostResponse();
    refresh({ ...confirmed, checkoutId: 'other-checkout' });
    expect(component.retry).toBe(pending);
    expect(component.proof()).toBeNull();
  });

  it.each(['missing', 'amount', 'reference', 'id'] as const)('keeps the request when confirmed evidence has a %s mismatch', (mismatch) => {
    const { component, pending, confirmed, refresh } = submitWithLostResponse();
    const proof = confirmed.refundProof!;
    const altered = {
      missing: { ...confirmed, refundProof: null },
      amount: { ...confirmed, refundPaidAmount: 4999 },
      reference: { ...confirmed, refundProof: { ...proof, evidenceReference: 'other' } },
      id: { ...confirmed, refundEvidenceReferences: ['other'] },
    };
    refresh(altered[mismatch]);
    expect(component.retry).toBe(pending);
    expect(component.notice()).toContain('Chưa đủ bằng chứng');
  });

  it('recovers a lost confirmation response using exact proof without posting again', () => {
    const { component, confirmed, refresh } = submitWithLostResponse();
    refresh(confirmed);
    expect(component.retry).toBeNull();
    expect(component.reference).toBe('');
    expect(component.notice()).toContain('khớp với yêu cầu trước');
  });

  it('reports a different operation as such even when the amount matches', () => {
    const { component, confirmed, refresh } = submitWithLostResponse();
    refresh({ ...confirmed, refundProof: { ...confirmed.refundProof!, operationId: 'another-operation' } });
    expect(component.retry).toBeNull();
    expect(component.notice()).toContain('một yêu cầu khác');
  });
});
