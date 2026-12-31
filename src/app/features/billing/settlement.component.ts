import { Component, DestroyRef, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, catchError, finalize, map, of, switchMap, throwError } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { ContractPickerComponent, ContractSelection } from '../../shared/contract-picker.component';
import { RentalService } from '../rental/rental.service';
import { CheckoutSettlement } from '../rental/rental.model';
import { BillingService } from './billing.service';
import { Invoice } from './billing.models';
import { formatVnd, VndMoneyDirective } from '../../shared/vnd-money.directive';
import { Deduction, Draft, Execution, Ledger, PaymentProof, PendingConfirmation, Preview, actualTime, confirmationOutcome, pendingObligation, sameSettlement, validVnd } from './settlement.models';
import { SettlementService } from './settlement.service';
@Component({ selector: 'app-settlement', standalone: true, imports: [DatePipe, FormsModule, RouterLink, VndMoneyDirective, ContractPickerComponent], templateUrl: './settlement.component.html', styleUrls: ['./settlement.component.css', './finance-navigation.css'] })
export class SettlementComponent {
  private api = inject(SettlementService);
  private rental = inject(RentalService);
  private billing = inject(BillingService);
  private auth = inject(AuthService);
  private destroy = inject(DestroyRef);
  readonly owner = () => this.auth.role() === 'OWNER' && !!this.auth.userId();
  readonly busy = signal(false); readonly error = signal(''); readonly notice = signal('');
  readonly checkout = signal<CheckoutSettlement | null>(null);
  readonly draft = signal<Draft | null>(null); readonly preview = signal<Preview | null>(null);
  readonly state = signal<Execution | null>(null); readonly ledger = signal<Ledger | null>(null);
  readonly proof = signal<PaymentProof | null>(null); readonly invoices = signal<Invoice[]>([]);
  readonly money = formatVnd;
  selected: ContractSelection | null = null;
  deductions: Deduction[] = []; period = 1; finalInvoiceId = ''; noDuplicate = false;
  reference = ''; receivedAt = ''; method: 'CASH' | 'BANK_TRANSFER' = 'BANK_TRANSFER'; actualConfirmed = false;
  terminalConfirmed = false; draftMissing = false; dirty = false;
  retry: PendingConfirmation | null = null;
  status() { return this.state()?.status ?? this.draft()?.status ?? ''; }
  label(status: string | undefined): string {
    const labels: Record<string, string> = {
      ACTIVE: 'Đang hiệu lực', ENDED: 'Đã kết thúc',
      DRAFT: 'Bản nháp', APPROVED: 'Đã duyệt', PROCESSING: 'Đang xử lý',
      READY_FOR_COMPLETION: 'Đủ điều kiện hoàn tất', COMPLETED: 'Đã hoàn tất', CANCELLED: 'Đã hủy',
      HOLD_PENDING: 'Chờ xác nhận giữ cọc', HELD: 'Đã giữ cọc', NO_DEPOSIT: 'Không có cọc cần giữ',
      NOT_REQUIRED: 'Không phát sinh', PENDING: 'Chờ chứng từ', CONFIRMED: 'Đã xác nhận',
      ISSUED: 'Đã phát hành', PARTIALLY_PAID: 'Đã trả một phần', OVERDUE: 'Quá hạn', PAID: 'Đã thanh toán',
    };
    return status && Object.hasOwn(labels, status) ? labels[status] : 'Chưa có thông tin';
  }
  plan() { return this.state()?.plan ?? this.preview()?.plan ?? null; }
  obligation() { const p = this.state()?.plan; return p && this.status() === 'PROCESSING' ? pendingObligation(p, this.proof()) : null; }
  amount() { const p = this.state()?.plan; return this.obligation() === 'REFUND' ? p?.refundDueAmount ?? 0 : p?.additionalDueAmount ?? 0; }
  resetPreview() { this.preview.set(null); this.noDuplicate = false; }
  editDeductions() { this.dirty = true; this.resetPreview(); }
  select(row: ContractSelection | null) {
    if (this.busy() || !this.owner() || this.retry) return;
    this.selected = row; this.checkout.set(null); this.draft.set(null); this.state.set(null); this.ledger.set(null); this.proof.set(null);
    this.deductions = []; this.draftMissing = false; this.dirty = false; this.resetPreview(); this.invoices.set([]); this.finalInvoiceId = ''; this.period = 1;
    this.clearEvidence(); this.terminalConfirmed = false; this.error.set(''); this.notice.set('');
    if (row) this.refresh();
  }
  private run<T>(request: Observable<T>, done: (value: T) => void) {
    if (this.busy() || !this.owner()) return;
    const actor = this.auth.userId(); this.busy.set(true); this.error.set(''); this.notice.set('');
    request.pipe(takeUntilDestroyed(this.destroy), finalize(() => this.busy.set(false))).subscribe({
      next: value => { if (this.owner() && actor === this.auth.userId()) done(value); },
      error: (e: HttpErrorResponse) => {
        if (!this.owner() || actor !== this.auth.userId()) return;
        const detail = e.error?.message ?? e.error?.detail ?? e.error?.code;
        const hint: Record<number, string> = { 0: 'Mất kết nối. Kiểm tra lại trạng thái trước khi tiếp tục.', 403: 'Không có quyền thực hiện.', 404: 'Không tìm thấy dữ liệu hoặc API chưa tích hợp.', 409: 'Trạng thái đã thay đổi hoặc chưa đủ điều kiện. Tải lại để đối soát.', 503: 'Dịch vụ chưa sẵn sàng hoặc chức năng ghi chưa được bật.' };
        this.error.set((hint[e.status] ?? 'Thao tác chưa thành công.') + (typeof detail === 'string' ? ' (' + detail + ')' : ''));
      }
    });
  }
  refresh() {
    const id = this.selected?.contract.id; if (!id) return;
    this.resetPreview(); this.proof.set(null); this.terminalConfirmed = false;
    this.checkout.set(null); this.draft.set(null); this.state.set(null); this.ledger.set(null); this.draftMissing = false; this.dirty = false;
    this.run(this.rental.getSettlement(id).pipe(switchMap(checkout => {
      if (checkout.contractId !== id || !checkout.id) return throwError(() => new Error('CHECKOUT_IDENTITY_MISMATCH'));
      return this.api.draft(checkout.id).pipe(catchError(e => e.status === 404 ? of(null) : throwError(() => e)),
        switchMap(draft => draft && draft.status !== 'DRAFT' ? this.api.execution(draft.settlementId).pipe(map(state => ({ checkout, draft, state }))) : of({ checkout, draft, state: null })));
    }), switchMap(result => {
      const plan = result.state?.plan;
      if (!plan) return of({ ...result, progress: null, progressFailed: false });
      if (plan.contractId !== id || plan.checkoutId !== result.checkout.id || plan.settlementId !== result.draft?.settlementId) {
        return throwError(() => new Error('SETTLEMENT_IDENTITY_MISMATCH'));
      }
      return this.api.progress(plan.settlementId).pipe(
        map(progress => {
          const { billing, payment } = progress;
          if (!sameSettlement(billing, plan) || (payment && !sameSettlement(payment, plan))) {
            throw new Error('SETTLEMENT_PROGRESS_IDENTITY_MISMATCH');
          }
          return { ...result, progress, progressFailed: false };
        }),
        catchError(() => of({ ...result, progress: null, progressFailed: true })),
      );
    })), result => {
      this.checkout.set(result.checkout); this.draft.set(result.draft); this.state.set(result.state); this.ledger.set(null);
      this.draftMissing = !result.draft; this.deductions = (result.draft?.deductions ?? []).map(x => ({ ...x }));
      this.notice.set(result.draft ? 'Đã tải trạng thái đã lưu.' : 'Chưa tìm thấy bản nháp. Kiểm tra API nếu đã từng lưu.');
      if (result.progressFailed) {
        this.error.set('Chưa tải được sổ quyết toán và chứng từ. Hãy tải lại trạng thái để đối chiếu.');
      }
      if (result.progress) {
        const { billing, payment } = result.progress;
        this.ledger.set(billing);
        this.proof.set(payment);
        if (this.retry) this.reconcileConfirmation(payment);
      }
    });
  }
  save() {
    const c = this.checkout(), d = this.draft();
    if (!c || c.contractStatus !== 'ACTIVE' || (!d && !this.draftMissing) || (d && d.status !== 'DRAFT') || this.state()) return;
    if (this.deductions.length > 50 || this.deductions.some(x => !validVnd(x.amount) || x.amount <= 0 || !x.description.trim() || !x.evidenceReference.trim())) { this.error.set('Kiểm tra số tiền và chứng từ của từng khoản khấu trừ.'); return; }
    this.resetPreview();
    this.run(this.api.save(c.contractId, c.id, d?.draftVersion ?? null, this.deductions.map(x => ({ ...x, description: x.description.trim(), evidenceReference: x.evidenceReference.trim() }))), v => {
      this.draft.set(v); this.draftMissing = false; this.dirty = false; this.deductions = v.deductions.map(x => ({ ...x })); this.notice.set('Đã lưu bản nháp. Chưa cấn trừ hoặc hoàn tiền.');
    });
  }
  loadInvoices() {
    const row = this.selected; if (!row || this.status() !== 'DRAFT' || !Number.isInteger(this.period) || this.period < 1 || this.period > 1200) return;
    this.finalInvoiceId = ''; this.resetPreview();
    this.run(this.billing.rentalPeriod({ contractId: row.contract.id, roomId: row.room.id, propertyId: row.room.propertyId, periodNumber: this.period }), v => {
      this.invoices.set(v.invoices.filter(i => i.contractId === row.contract.id && i.rentalPeriodNumber === this.period && ['ISSUED','PARTIALLY_PAID','OVERDUE','PAID'].includes(i.status)));
      if (!this.invoices().length) this.notice.set('Chưa có hóa đơn cuối kỳ đã phát hành. Quay lại trang Hóa đơn để lập và phát hành.');
    });
  }
  loadPreview() {
    const d = this.draft(); if (!d || d.status !== 'DRAFT' || this.dirty || !this.invoices().some(i => i.id === this.finalInvoiceId)) return;
    this.resetPreview(); this.run(this.api.preview(d.checkoutId, this.finalInvoiceId), v => this.preview.set(v));
  }
  approve() {
    const v = this.preview(); if (!v?.approvalAllowed || !this.noDuplicate || this.dirty || this.status() !== 'DRAFT') return;
    this.run(this.api.approve(v, this.noDuplicate).pipe(switchMap(r => this.api.execution(r.plan.settlementId))), state => { this.state.set(state); this.resetPreview(); this.notice.set('Kế hoạch đã được duyệt. Chưa giữ cọc.'); });
  }
  start() {
    const s = this.state(); if (!s || !(s.status === 'APPROVED' || (s.status === 'PROCESSING' && s.execution?.stage === 'HOLD_PENDING'))) return;
    this.run(this.api.start(s.plan.settlementId), state => { this.state.set(state); this.notice.set('Đã nhận trạng thái giữ cọc từ Backend.'); });
  }
  advance() {
    const s = this.state(); if (!s || s.status !== 'PROCESSING' || !['HELD','NO_DEPOSIT'].includes(s.execution?.stage ?? '')) return;
    this.proof.set(null);
    this.run(this.api.advance(s.plan.settlementId), v => { this.ledger.set(v.billing); this.proof.set(v.payment); this.notice.set('Đã đối soát ledger và nghĩa vụ Payment.'); });
  }
  clearEvidence() { this.reference = ''; this.receivedAt = ''; this.actualConfirmed = false; this.retry = null; }
  private reconcileConfirmation(proof: PaymentProof | null) {
    if (!this.retry) return;
    const outcome = confirmationOutcome(this.retry, proof);
    if (outcome === 'unresolved') {
      this.notice.set('Chưa đủ bằng chứng để xác nhận kết quả của yêu cầu trước.');
      return;
    }
    this.clearEvidence();
    this.notice.set(outcome === 'matched'
      ? 'Đã đối chiếu chứng từ Payment khớp với yêu cầu trước.'
      : 'Payment đã xác nhận chứng từ bằng một yêu cầu khác.');
  }
  confirmPayment() {
    const s = this.state(), obligation = this.obligation(); if (this.busy() || !this.owner() || !s || !obligation || !this.actualConfirmed) return;
    const actualAt = actualTime(this.receivedAt), reference = this.reference.trim(), amount = this.amount();
    if (!actualAt || !reference || reference.length > 255 || !validVnd(amount) || amount <= 0) { this.error.set('Nhập chứng từ và thời điểm thực giao dịch hợp lệ (giờ Việt Nam).'); return; }
    const payload = { obligation, amount, method: this.method, evidenceReference: reference, actualAt };
    const pending = this.retry;
    const previous = pending?.request;
    if (pending && previous && (!sameSettlement(pending.identity, s.plan) || previous.obligation !== obligation || previous.amount !== amount || previous.method !== this.method || previous.evidenceReference !== reference || previous.actualAt !== actualAt)) { this.error.set('Yêu cầu trước chưa rõ kết quả. Đối soát trước khi sửa chứng từ.'); return; }
    this.retry ??= { identity: { settlementId: s.plan.settlementId, checkoutId: s.plan.checkoutId, contractId: s.plan.contractId }, request: { ...payload, operationId: crypto.randomUUID() } };
    this.proof.set(null);
    this.run(this.api.confirm(s.plan.settlementId, this.retry.request), proof => {
      if (proof && sameSettlement(proof, s.plan)) this.proof.set(proof);
      this.reconcileConfirmation(proof);
    });
  }
  finish(command: 'complete' | 'cancel') {
    const s = this.state(); if (!s || !this.terminalConfirmed) return;
    if (command === 'complete' && !['PROCESSING','READY_FOR_COMPLETION'].includes(s.status)) return;
    if (command === 'cancel' && !['APPROVED','PROCESSING','CANCELLED'].includes(s.status)) return;
    this.run(this.api.terminal(s.plan.settlementId, command).pipe(switchMap(result => this.api.execution(s.plan.settlementId).pipe(map(state => ({ result, state }))))), v => {
      this.state.set(v.state); this.proof.set(null); this.terminalConfirmed = false;
      this.notice.set(v.result.finishedAt ? 'Backend đã xác nhận thao tác kết thúc.' : 'Chưa có xác nhận hoàn tất. Tải lại để kiểm tra.');
    });
  }
}
