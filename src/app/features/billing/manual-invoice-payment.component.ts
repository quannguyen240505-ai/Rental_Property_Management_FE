import {
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  inject,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { finalize, Subscription } from "rxjs";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { BillingService, PartialPaymentApproval } from "./billing.service";
import { Invoice } from "./billing.models";
import { VndMoneyDirective, formatVnd } from "../../shared/vnd-money.directive";
import { PendingMoneyRequest } from "../../shared/pending-money-request";

type PaymentBody = {
  amount: number;
  paymentMethod: "CASH" | "BANK_TRANSFER";
  reference: string;
  approvalId?: string;
};
type ApprovalBody = { amount: number; reason: string };
@Component({
  selector: "app-manual-invoice-payment",
  standalone: true,
  imports: [FormsModule, VndMoneyDirective],
  template: `
    <section>
      <h3>Ghi nhận thanh toán đã nhận</h3>
      <p>
        Tổng hóa đơn {{ money(invoice.totalAmount) }} đ · Đã thanh toán
        {{ money(invoice.paidAmount) }} đ · Còn lại
        {{ money(invoice.outstandingAmount) }} đ
      </p>
      <p>
        Chỉ ghi nhận tiền mặt hoặc chuyển khoản đã kiểm tra thực tế. Không phải
        thanh toán qua cổng trực tuyến.
      </p>
      <h4>Phê duyệt thanh toán từng phần</h4>
      @if (payable()) {
        <p>Ghi nhận thỏa thuận trước khi thu tiền. Phê duyệt chưa cập nhật công nợ.</p>
        <form (ngSubmit)="approve()">
          <label>Số tiền được phép thu (đ)
            <input name="approvalAmount" vndMoney type="text" inputmode="numeric"
              [(ngModel)]="approvalAmount" [disabled]="approving()" required />
          </label>
          <label>Lý do phê duyệt
            <input name="approvalReason" [(ngModel)]="approvalReason" maxlength="500"
              [disabled]="approving()" required />
          </label>
          <button type="submit" [disabled]="approving() || !validApproval()">Ghi nhận phê duyệt</button>
        </form>
      }
      @if (approvalError()) { <p role="alert">{{ approvalError() }}</p> }
      @if (approvalMessage()) { <p role="status">{{ approvalMessage() }}</p> }
      <ul aria-label="Lịch sử phê duyệt">
        @for (approval of approvals(); track approval.id) {
          <li>{{ money(approval.amount) }} đ · {{ approval.reason }} ·
            {{ approval.approvedAt }} UTC · {{ approval.approvedBy }} ·
            {{ approval.status === "USED" ? "Đã sử dụng" : "Chưa sử dụng" }}
            @if (approval.applicationId) { · Giao dịch {{ approval.applicationId }} }
          </li>
        } @empty { <li>Chưa có phê duyệt để hiển thị.</li> }
      </ul>
      @if (payable()) {
      <h4>Xác nhận đã thực nhận tiền</h4>
      <form #form="ngForm" (ngSubmit)="submit()">
        <label>Phê duyệt cho khoản thu từng phần
          <select name="approval" [ngModel]="approvalId" (ngModelChange)="selectApproval($event)" [disabled]="busy()">
            <option value="">Không dùng phê duyệt</option>
            @for (approval of selectableApprovals(); track approval.id) {
              <option [value]="approval.id">{{ money(approval.amount) }} đ · {{ approval.reason }}</option>
            }
            @if (approvalId && !hasSelectableApproval()) {
              <option [value]="approvalId">Phê duyệt của yêu cầu trước</option>
            }
          </select>
        </label>
        <label
          >Số tiền (đ)<input
            name="amount"
            vndMoney
            type="text"
            inputmode="numeric"
            required
            [(ngModel)]="amount"
            [disabled]="busy()"
        /></label>
        <label
          >Hình thức<select
            name="method"
            [(ngModel)]="paymentMethod"
            [disabled]="busy()"
          >
            <option value="CASH">Tiền mặt</option>
            <option value="BANK_TRANSFER">Chuyển khoản</option>
          </select></label
        >
        <label
          >Mã phiếu tiền mặt / mã giao dịch ngân hàng<input
            name="reference"
            required
            maxlength="100"
            [(ngModel)]="reference"
            [disabled]="busy()"
        /></label>
        <button type="submit" [disabled]="busy() || form.invalid || !valid()">
          {{ busy() ? "Đang ghi nhận…" : "Xác nhận đã thu tiền" }}
        </button>
      </form>
      @if (!approvalId && amount !== null && amount > 0 && amount < invoice.outstandingAmount) {
        <p>Khoản thu từng phần sẽ được lưu để đối soát. Công nợ chưa thay đổi.</p>
      }
      }
      @if (error()) {
        <p role="alert">{{ error() }}</p>
      }
      @if (message()) {
        <p role="status">{{ message() }}</p>
      }
    </section>
  `,
  styles: [
    `
      section {
        margin-top: 24px;
        padding: 20px;
        border: 1px solid #b9d8d0;
        border-radius: 12px;
      }
      form {
        display: flex;
        gap: 16px;
        flex-wrap: wrap;
        align-items: end;
      }
      label {
        display: grid;
        gap: 8px;
        flex: 1 1 180px;
      }
      input,
      select {
        padding: 12px;
        border: 1px solid #a6ccc2;
        border-radius: 8px;
        max-width: 100%;
        box-sizing: border-box;
      }
      button {
        padding: 12px;
        border: 0;
        border-radius: 8px;
        background: #126b5d;
        color: white;
      }
      button:disabled {
        opacity: 0.5;
      }
      [role="alert"] {
        color: #ad2639;
      }
    `,
  ],
})
export class ManualInvoicePaymentComponent implements OnChanges {
  @Input({ required: true }) invoice!: Invoice;
  @Output() paymentRecorded = new EventEmitter<Invoice>();
  private api = inject(BillingService);
  private destroyRef = inject(DestroyRef);
  private retry: PendingMoneyRequest<PaymentBody> | null = null;
  private approvalRetry?: PendingMoneyRequest<ApprovalBody>;
  private request?: Subscription;
  private approvalWrite?: Subscription;
  private approvalRead?: Subscription;
  private invoiceId = "";
  readonly money = formatVnd;
  amount: number | null = null;
  paymentMethod: "CASH" | "BANK_TRANSFER" = "CASH";
  reference = "";
  approvalId = "";
  approvalAmount: number | null = null;
  approvalReason = "";
  readonly approvals = signal<PartialPaymentApproval[]>([]);
  readonly approving = signal(false);
  readonly approvalError = signal("");
  readonly approvalMessage = signal("");
  readonly busy = signal(false);
  readonly error = signal("");
  readonly message = signal("");
  ngOnChanges() {
    if (this.invoice?.id && this.invoice.id !== this.invoiceId) {
      this.request?.unsubscribe();
      this.approvalWrite?.unsubscribe();
      this.approvalRead?.unsubscribe();
      this.error.set("");
      this.message.set("");
      this.approvalError.set("");
      this.approvalMessage.set("");
      this.approvals.set([]);
      this.invoiceId = this.invoice.id;
      this.approvalRetry = new PendingMoneyRequest<ApprovalBody>("partial-approval:" + this.invoiceId);
      const pendingApproval = this.approvalRetry.pending();
      this.approvalAmount = pendingApproval?.amount ?? null;
      this.approvalReason = pendingApproval?.reason ?? "";
      this.reloadApprovals();
      this.retry = new PendingMoneyRequest<PaymentBody>(
        "invoice:" + this.invoice.id,
      );
      const pending = this.retry.pending();
      this.approvalId = pending?.approvalId ?? "";
      if (pending) {
        this.amount = pending.amount;
        this.paymentMethod = pending.paymentMethod;
        this.reference = pending.reference;
        this.busy.set(true);
        this.request = this.api
          .manualPaymentResult(this.invoice.id, pending.idempotencyKey)
          .pipe(
            takeUntilDestroyed(this.destroyRef),
            finalize(() => this.busy.set(false)),
          )
          .subscribe({
            next: (invoice) => {
              this.retry!.complete();
              this.amount = null;
              this.reference = "";
              this.approvalId = "";
              this.message.set(
                "Đã tìm thấy thanh toán của yêu cầu trước. Không thu lại.",
              );
              this.reloadApprovals();
              this.paymentRecorded.emit(invoice);
            },
            error: (e) => {
              if (e.status !== 404) this.showError(e);
            },
          });
      } else {
        this.amount = this.invoice.outstandingAmount;
        this.paymentMethod = "CASH";
        this.reference = "";
      }
    }
  }
  payable() {
    return this.invoice.outstandingAmount > 0 &&
      ["ISSUED", "PARTIALLY_PAID", "OVERDUE"].includes(this.invoice.status);
  }
  selectableApprovals() {
    return this.approvals().filter((row) => row.status === "AVAILABLE" && row.amount <= this.invoice.outstandingAmount);
  }
  selectApproval(id: string) {
    this.approvalId = id;
    this.amount = this.selectableApprovals().find((row) => row.id === id)?.amount ?? this.invoice.outstandingAmount;
  }
  validApproval() {
    if (this.approvalRetry?.pending()) return this.payable();
    return this.payable() && this.approvalAmount !== null && Number.isSafeInteger(this.approvalAmount) &&
      this.approvalAmount > 0 && this.approvalAmount < this.invoice.outstandingAmount &&
      !!this.approvalReason.trim() && this.approvalReason.trim().length <= 500;
  }
  approve() {
    const retry = this.approvalRetry;
    if (!retry || this.approving() || !this.validApproval()) return;
    let pending;
    try {
      pending = retry.prepare({ amount: this.approvalAmount!, reason: this.approvalReason.trim() });
    } catch (error) {
      this.approvalError.set(error instanceof Error ? error.message : "Không lưu được khóa phê duyệt.");
      return;
    }
    const { idempotencyKey, ...body } = pending;
    this.approving.set(true);
    this.approvalError.set("");
    this.approvalMessage.set("");
    this.approvalWrite = this.api.approvePartialPayment(this.invoiceId, idempotencyKey, body)
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.approving.set(false)))
      .subscribe({
        next: () => {
          retry.complete();
          this.approvalAmount = null;
          this.approvalReason = "";
          this.approvalMessage.set("Đã lưu phê duyệt. Công nợ chưa thay đổi.");
          this.reloadApprovals();
        },
        error: (error) => {
          if ([400, 403, 404, 409].includes(error.status)) {
            retry.complete();
            this.approvalError.set("Không thể phê duyệt. Kiểm tra quyền, dư nợ và nội dung thỏa thuận.");
          } else {
            this.approvalError.set("Chưa xác nhận được phê duyệt. Giữ thông tin để gửi lại.");
          }
        },
      });
  }
  hasSelectableApproval() {
    return this.selectableApprovals().some((row) => row.id === this.approvalId);
  }
  private reloadApprovals() {
    this.approvalRead?.unsubscribe();
    this.approvalRead = this.api.partialPaymentApprovals(this.invoiceId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => this.approvals.set(rows),
        error: () => {
          this.approvals.set([]);
          this.approvalError.set("Chưa tải được lịch sử phê duyệt.");
        },
      });
  }
  valid() {
    const pending = this.retry?.pending();
    const approvalMatches = !this.approvalId ||
      (pending?.approvalId === this.approvalId && pending.amount === this.amount) ||
      this.selectableApprovals().some((row) => row.id === this.approvalId && row.amount === this.amount);
    return (
      this.amount != null &&
      Number.isSafeInteger(this.amount) &&
      this.amount > 0 &&
      (this.amount <= this.invoice.outstandingAmount || this.amount === pending?.amount) &&
      this.payable() && approvalMatches &&
      !!this.reference.trim() &&
      this.reference.trim().length <= 100
    );
  }
  submit() {
    if (this.busy() || !this.valid() || !this.retry) return;
    if (
      !window.confirm(
        `Đã kiểm tra và nhận ${formatVnd(this.amount!)} đ thanh toán hóa đơn này?`,
      )
    )
      return;
    let body;
    try {
      body = this.retry.prepare({
        amount: this.amount!,
        paymentMethod: this.paymentMethod,
        reference: this.reference.trim(),
        ...(this.approvalId ? { approvalId: this.approvalId } : {}),
      });
    } catch (e) {
      this.error.set(
        e instanceof Error ? e.message : "Không lưu được khóa gửi lại.",
      );
      return;
    }
    this.busy.set(true);
    this.error.set("");
    this.message.set("");
    this.request = this.api
      .manualPayment(this.invoice.id, body)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (invoice) => {
          this.retry!.complete();
          this.amount = null;
          this.reference = "";
          this.approvalId = "";
          this.message.set("Đã cập nhật thanh toán và công nợ.");
          this.reloadApprovals();
          this.paymentRecorded.emit(invoice);
        },
        error: (e) => this.showError(e),
      });
  }

  private showError(response: { status?: number; error?: { message?: string } }) {
    const reason = response.error?.message;
    if (response.status === 409 && reason === "MANUAL_PAYMENT_RECONCILIATION_REQUIRED") {
      this.retry?.complete();
      this.amount = this.invoice.outstandingAmount;
      this.reference = "";
      this.approvalId = "";
      this.error.set("Đã lưu khoản thu để đối soát. Hóa đơn có thể đang chờ thanh toán online hoặc khoản thu chưa đủ điều kiện cập nhật công nợ.");
      return;
    }
    if (response.status === 409) {
      this.error.set("Yêu cầu xung đột với giao dịch đã ghi nhận hoặc trạng thái hóa đơn. Kiểm tra lịch sử thanh toán trước khi tiếp tục.");
      return;
    }
    if (response.status === 403) {
      this.error.set("Bạn không có quyền ghi nhận thanh toán cho khu trọ này.");
      return;
    }
    this.error.set("Chưa xác nhận được kết quả. Giữ nguyên thông tin để gửi lại an toàn.");
  }
}
