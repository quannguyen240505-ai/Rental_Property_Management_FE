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
import { finalize } from "rxjs";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { BillingService } from "./billing.service";
import { Invoice } from "./billing.models";
import { VndMoneyDirective, formatVnd } from "../../shared/vnd-money.directive";
import { PendingMoneyRequest } from "../../shared/pending-money-request";

type PaymentBody = {
  amount: number;
  paymentMethod: "CASH" | "BANK_TRANSFER";
  reference: string;
};
@Component({
  selector: "app-manual-invoice-payment",
  standalone: true,
  imports: [FormsModule, VndMoneyDirective],
  template: `
    <section>
      <h3>Ghi nhận thanh toán đã nhận</h3>
      <p>
        Chỉ ghi nhận tiền mặt hoặc chuyển khoản đã kiểm tra thực tế. Không phải
        thanh toán qua cổng trực tuyến.
      </p>
      <form #form="ngForm" (ngSubmit)="submit()">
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
  private invoiceId = "";
  amount: number | null = null;
  paymentMethod: "CASH" | "BANK_TRANSFER" = "CASH";
  reference = "";
  readonly busy = signal(false);
  readonly error = signal("");
  readonly message = signal("");
  ngOnChanges() {
    if (this.invoice?.id && this.invoice.id !== this.invoiceId) {
      this.invoiceId = this.invoice.id;
      this.retry = new PendingMoneyRequest<PaymentBody>(
        "invoice:" + this.invoice.id,
      );
      const pending = this.retry.pending();
      if (pending) {
        this.amount = pending.amount;
        this.paymentMethod = pending.paymentMethod;
        this.reference = pending.reference;
        this.busy.set(true);
        this.api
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
              this.message.set(
                "Đã tìm thấy thanh toán của yêu cầu trước. Không thu lại.",
              );
              this.paymentRecorded.emit(invoice);
            },
            error: (e) => {
              if (e.status !== 404)
                this.error.set(
                  "Chưa tra cứu được yêu cầu trước. Giữ nguyên thông tin để gửi lại.",
                );
            },
          });
      } else {
        this.amount = null;
        this.reference = "";
      }
      this.error.set("");
      this.message.set("");
    }
  }
  valid() {
    return (
      this.amount != null &&
      Number.isSafeInteger(this.amount) &&
      this.amount > 0 &&
      this.amount <= this.invoice.outstandingAmount &&
      ["ISSUED", "PARTIALLY_PAID", "OVERDUE"].includes(this.invoice.status) &&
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
    this.api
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
          this.message.set("Đã cập nhật thanh toán và công nợ.");
          this.paymentRecorded.emit(invoice);
        },
        error: (e) =>
          this.error.set(
            e.error?.message ||
              "Chưa xác nhận được kết quả. Giữ nguyên thông tin để gửi lại an toàn.",
          ),
      });
  }
}
