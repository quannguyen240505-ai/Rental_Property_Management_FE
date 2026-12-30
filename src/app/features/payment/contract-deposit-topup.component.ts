import { PendingMoneyRequest } from "../../shared/pending-money-request";
import { CommonModule } from "@angular/common";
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
import { PaymentService, ContractDepositTopup } from "./payment.service";
import { RentalService } from "../rental/rental.service";
import { DepositSummary } from "../rental/rental.model";
import { VndMoneyDirective, formatVnd } from "../../shared/vnd-money.directive";

@Component({
  selector: "app-contract-deposit-topup",
  standalone: true,
  imports: [CommonModule, FormsModule, VndMoneyDirective],
  template: `
    <section class="topup-card">
      <h2>Thu thêm tiền cọc hợp đồng</h2>
      <p>
        Ghi nhận khoản tiền mới đã nhận. Mỗi khoản có phiếu riêng; xác minh và
        áp dụng vào hợp đồng ở các bước bên dưới.
      </p>
      <form #form="ngForm" (ngSubmit)="collect()">
        <label
          >Số tiền thu thêm (đ)
          <input
            name="amount"
            type="text"
            inputmode="numeric"
            vndMoney
            required
            [(ngModel)]="amount"
            [disabled]="busy()"
          />
        </label>
        <label
          >Hình thức
          <select name="method" [(ngModel)]="paymentMethod" [disabled]="busy()">
            <option value="CASH">Tiền mặt</option>
            <option value="BANK_TRANSFER">Chuyển khoản</option>
          </select>
        </label>
        <label
          >Link minh chứng (không bắt buộc)
          <input
            name="evidence"
            maxlength="500"
            [(ngModel)]="evidenceUrl"
            [disabled]="busy()"
          />
        </label>
        <button
          type="submit"
          [disabled]="busy() || form.invalid || !validAmount()"
        >
          Ghi nhận khoản thu thêm
        </button>
      </form>
      <button type="button" (click)="load()" [disabled]="busy()">
        Tải lại các khoản thu
      </button>
      @if (error()) {
        <p role="alert">{{ error() }}</p>
      }
      @if (message()) {
        <p role="status">{{ message() }}</p>
      }
      @if (loading()) {
        <p>Đang tải các khoản thu thêm…</p>
      }
      @for (receipt of receipts(); track receipt.id) {
        <div class="topup-receipt">
          <strong>{{ money(receipt.amount) }} đ</strong>
          <span>{{
            receipt.paymentMethod === "CASH" ? "Tiền mặt" : "Chuyển khoản"
          }}</span>
          <span>{{
            receipt.status === "OWNER_VERIFIED"
              ? "OWNER đã xác minh"
              : "Chờ OWNER xác minh"
          }}</span>
          @if (receipt.status === "REPORTED") {
            <button type="button" (click)="verify(receipt)" [disabled]="busy()">
              Xác nhận đã nhận tiền
            </button>
          } @else {
            <button type="button" (click)="apply(receipt)" [disabled]="busy()">
              Áp dụng vào tiền cọc
            </button>
          }
        </div>
      } @empty {
        @if (!loading() && !error()) {
          <p>Chưa ghi nhận khoản thu thêm.</p>
        }
      }
    </section>
  `,
  styles: [
    `
      .topup-card {
        padding: 24px;
        border: 1px solid #cce5df;
        border-radius: 16px;
        background: white;
        margin: 20px 0;
        color: #114f43;
      }
      form {
        display: flex;
        flex-wrap: wrap;
        gap: 16px;
        align-items: end;
        margin: 16px 0;
      }
      label {
        display: grid;
        gap: 8px;
        flex: 1 1 200px;
      }
      input,
      select {
        padding: 12px;
        border: 1px solid #91bfb3;
        border-radius: 8px;
        width: 100%;
        box-sizing: border-box;
      }
      button {
        padding: 12px 16px;
        border: 0;
        border-radius: 8px;
        background: #126b5d;
        color: white;
        cursor: pointer;
      }
      button:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .topup-receipt {
        display: flex;
        gap: 16px;
        align-items: center;
        flex-wrap: wrap;
        border-top: 1px solid #d6e8e2;
        padding: 16px 0;
      }
      [role="alert"] {
        color: #ad2639;
      }
      [role="status"] {
        color: #126b5d;
      }
    `,
  ],
})
export class ContractDepositTopupComponent implements OnChanges {
  @Input({ required: true }) contractId = "";
  @Output() depositApplied = new EventEmitter<DepositSummary>();
  private payment = inject(PaymentService);
  private rental = inject(RentalService);
  private destroyRef = inject(DestroyRef);
  readonly receipts = signal<ContractDepositTopup[]>([]);
  readonly busy = signal(false);
  readonly loading = signal(false);
  readonly error = signal("");
  readonly message = signal("");
  readonly money = formatVnd;
  amount: number | null = null;
  paymentMethod: "CASH" | "BANK_TRANSFER" = "CASH";
  evidenceUrl = "";
  private retry: PendingMoneyRequest<{
    amount: number;
    paymentMethod: "CASH" | "BANK_TRANSFER";
    evidenceUrl: string | null;
  }> | null = null;

  ngOnChanges() {
    this.retry = new PendingMoneyRequest("contract-topup:" + this.contractId);
    const pending = this.retry.pending();
    if (pending) {
      this.amount = pending.amount;
      this.paymentMethod = pending.paymentMethod;
      this.evidenceUrl = pending.evidenceUrl || "";
    }

    this.load();
  }
  validAmount() {
    return (
      this.amount != null &&
      Number.isSafeInteger(this.amount) &&
      this.amount > 0
    );
  }
  load() {
    if (!this.contractId || this.busy() || this.loading()) return;
    this.loading.set(true);
    this.error.set("");
    this.payment
      .topups(this.contractId)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (rows) => {
          this.receipts.set(rows);
          const pending = this.retry?.pending();
          if (
            pending &&
            rows.some((r) => r.idempotencyKey === pending.idempotencyKey)
          ) {
            this.retry!.complete();
            this.amount = null;
            this.message.set(
              "Đã tìm thấy phiếu của yêu cầu trước. Không cần thu lại.",
            );
          }
        },
        error: (e) => this.error.set(this.reason(e)),
      });
  }
  collect() {
    if (!this.validAmount() || this.busy() || this.loading()) return;
    if (
      !window.confirm(
        `Bạn đã thực nhận ${this.money(this.amount!)} đ tiền cọc bổ sung cho hợp đồng này?`,
      )
    )
      return;
    let payload;
    this.retry ??= new PendingMoneyRequest("contract-topup:" + this.contractId);
    try {
      payload = this.retry.prepare({
        amount: this.amount!,
        paymentMethod: this.paymentMethod,
        evidenceUrl: this.evidenceUrl.trim() || null,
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
    this.payment
      .collectTopup(this.contractId, payload)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (r) => {
          this.receipts.update((rows) => [
            ...rows.filter((x) => x.id !== r.id),
            r,
          ]);
          this.retry!.complete();
          this.amount = null;
          this.message.set(
            "Đã ghi nhận. Xác nhận tiền thực nhận rồi áp dụng phiếu vào hợp đồng.",
          );
        },
        error: (e) => this.error.set(this.reason(e)),
      });
  }
  verify(r: ContractDepositTopup) {
    if (
      this.busy() ||
      this.loading() ||
      !window.confirm(
        `Xác minh đã nhận đủ ${this.money(r.amount)} đ của khoản thu này?`,
      )
    )
      return;
    this.busy.set(true);
    this.error.set("");
    this.message.set("");
    this.payment
      .verifyTopup(this.contractId, r.id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (verified) => {
          this.receipts.update((rows) =>
            rows.map((x) => (x.id === verified.id ? verified : x)),
          );
          this.message.set("Đã xác minh tiền thực nhận.");
        },
        error: (e) => this.error.set(this.reason(e)),
      });
  }
  apply(r: ContractDepositTopup) {
    if (
      this.busy() ||
      this.loading() ||
      !window.confirm(
        `Áp dụng ${this.money(r.amount)} đ vào tiền cọc hợp đồng này?`,
      )
    )
      return;
    this.busy.set(true);
    this.error.set("");
    this.message.set("");
    this.rental
      .applyTopup(this.contractId, r.id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (summary) => {
          this.depositApplied.emit(summary);
          this.message.set(
            "Đã cập nhật tiền cọc từ Rental. Gửi lại cùng phiếu không cộng tiền lần hai.",
          );
        },
        error: (e) => this.error.set(this.reason(e)),
      });
  }
  private reason(e: any): string {
    const code = e.error?.code || e.error?.detail || e.error?.message;
    if (code === "TOPUP_EXCEEDS_UNCOLLECTED_DEPOSIT")
      return "Khoản thu vượt phần cọc chưa thu. Kiểm tra cả phiếu giữ phòng và các khoản đã thu nhưng chưa áp dụng.";
    if (e.status === 401) return "Phiên đăng nhập đã hết hạn.";
    if (e.status === 403)
      return "Chỉ OWNER được thu và xác minh khoản cọc bổ sung.";
    if (e.status === 0 || e.status === 503)
      return "Không kết nối được Payment, Rental hoặc Property. Giữ nguyên thông tin để gửi lại an toàn.";
    return (
      code ||
      "Chưa thực hiện được. Kiểm tra trạng thái hợp đồng và phòng rồi tải lại."
    );
  }
}
