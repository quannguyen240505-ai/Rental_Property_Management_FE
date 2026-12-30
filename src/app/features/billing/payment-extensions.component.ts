import { DatePipe } from "@angular/common";
import { HttpErrorResponse } from "@angular/common/http";
import { Component, DestroyRef, OnChanges, SimpleChanges, computed, inject, input, output, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormsModule } from "@angular/forms";
import { Observable, Subscription, finalize, forkJoin, of, switchMap } from "rxjs";
import { Invoice, PaymentExtension, PaymentExtensionDetails } from "./billing.models";
import { BillingService } from "./billing.service";

@Component({
  selector: "app-payment-extensions",
  imports: [DatePipe, FormsModule],
  styles: [`
    /* FINANCE_V4_EXTENSION */

    :host {
      display: block;
      margin-block: 24px;
      min-width: 0;
    }

    section {
      box-sizing: border-box;
      padding: 24px;
      border: 1px solid #dbe7e3;
      border-radius: 18px;
      background: #fff;
      box-shadow: 0 4px 20px #0f172a08;
      color: #164e43;
    }

    h3 {
      display: inline-block;
      font-size: 1.15rem;
      font-weight: 750;
      margin: 0 16px 18px 0;
      color: #064e3b;
    }

    dl {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      margin: 18px 0;
      border: 1px solid #dbe7e3;
      border-radius: 14px;
      overflow: hidden;
      background: #f5faf8;
    }

    dt, dd {
      margin: 0;
      padding: 15px 18px;
      border-bottom: 1px solid #dbe7e3;
    }

    dt {
      color: #64748b;
      font-size: .88rem;
      font-weight: 500;
    }

    dd {
      text-align: right;
      font-weight: 750;
      color: #065f46;
      font-variant-numeric: tabular-nums;
    }

    dt:last-of-type,
    dd:last-of-type {
      border-bottom: 0;
    }

    form {
      display: grid;
      gap: 16px;
      margin-top: 22px;
      padding: 20px;
      border-radius: 14px;
      background: #f8faf9;
      border: 1px solid #e2e8e5;
    }

    label {
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: .9rem;
      font-weight: 650;
      color: #334155;
    }

    input, textarea {
      box-sizing: border-box;
      width: 100%;
      padding: 12px 14px;
      border: 1px solid #cbd5d1;
      border-radius: 10px;
      background: #fff;
      color: #164e43;
      font: inherit;
      outline: none;
      transition: border-color .2s, box-shadow .2s;
    }

    input:focus, textarea:focus {
      border-color: #0f766e;
      box-shadow: 0 0 0 3px #0f766e18;
    }

    textarea {
      min-height: 100px;
      resize: vertical;
    }

    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 10px 16px;
      border: 1px solid #b7d6cc;
      border-radius: 10px;
      background: #fff;
      color: #0f766e;
      font: inherit;
      font-size: .88rem;
      font-weight: 650;
      cursor: pointer;
      transition: background .2s;
    }

    button:hover:not(:disabled) {
      background: #ecfdf5;
    }

    button[type="submit"] {
      justify-self: start;
      background: #0f766e;
      color: #fff;
      border-color: #0f766e;
      padding: 12px 22px;
    }

    button[type="submit"]:hover:not(:disabled) {
      background: #115e59;
    }

    button:disabled {
      opacity: .5;
      cursor: not-allowed;
    }

    article {
      margin-top: 12px;
      padding: 16px;
      border: 1px solid #dbe7e3;
      border-radius: 12px;
      background: #f8faf9;
    }

    p {
      line-height: 1.65;
      overflow-wrap: anywhere;
    }

    [role="alert"] {
      padding: 12px 16px;
      border-radius: 10px;
      background: #fef2f2;
      color: #b91c1c;
    }

    @media (max-width: 600px) {
      section {
        padding: 16px;
      }

      dt, dd {
        padding: 12px;
      }

      form {
        padding: 14px;
      }

      button[type="submit"] {
        width: 100%;
      }
    }
  `],
  template: `
    <section aria-label="Gia hạn thanh toán">
      <h3>Gia hạn thanh toán</h3>
      <button type="button" [disabled]="busy()" (click)="refresh()">Cập nhật gia hạn</button>
      @if (error()) { <p role="alert">{{ error() }}</p> }
      @if (busy()) { <p role="status">Đang tải dữ liệu gia hạn…</p> }
      @if (details(); as limits) {
        <dl>
          <dt>Hạn gốc</dt><dd>{{ calendarDate(limits.originalDueDate) }}</dd>
          <dt>Hạn hiện tại</dt><dd>{{ calendarDate(limits.effectiveDueDate) }}</dd>
          <dt>Đã chấp thuận</dt><dd>{{ limits.approvedCount }}</dd>
          <dt>Số lần còn lại</dt><dd>{{ limits.remainingApprovals }}</dd>
          <dt>Hạn tối đa</dt><dd>{{ calendarDate(limits.maxDueDate) }}</dd>
        </dl>
      }
      @if (requestLimitMessage(); as explanation) { <p>{{ explanation }}</p> }
      @if (canRequest()) {
        <form (ngSubmit)="request()">
          <label>Hạn đề nghị
            <input type="date" name="requestedDate" [(ngModel)]="requestedDate"
              [attr.min]="details()?.earliestRequestedDueDate" [attr.max]="details()?.maxDueDate" required />
          </label>
          <label>Lý do xin gia hạn
            <textarea name="reason" [(ngModel)]="reason" maxlength="500" required></textarea>
          </label>
          <button type="submit" [disabled]="busy() || !validRequest()">Gửi yêu cầu</button>
        </form>
      }
      @if (mode() === "owner" && invoice().outstandingAmount > 0 && pending(); as row) {
        <p>Hạn đề nghị: {{ calendarDate(row.requestedDueDate) }}</p>
        <label>Lý do quyết định
          <textarea [(ngModel)]="reviewReason" maxlength="500" required></textarea>
        </label>
        <button type="button" [disabled]="busy() || !reviewReason.trim()" (click)="review(row, 'approve')">Chấp thuận</button>
        <button type="button" [disabled]="busy() || !reviewReason.trim()" (click)="review(row, 'reject')">Từ chối</button>
      }
      @if (history(); as rows) {
        @if (rows.length === 0) { <p>Chưa có yêu cầu gia hạn.</p> }
        @for (row of rows; track row.id) {
          <article>
            <p><strong>{{ labels[row.status] }}</strong> · {{ row.createdAt | date: "dd/MM/yyyy HH:mm" : "+0700" }}</p>
            <p>Hạn trước yêu cầu: {{ calendarDate(row.dueDateBeforeRequest) }} · Hạn đề nghị: {{ calendarDate(row.requestedDueDate) }}</p>
            <p>Lý do: {{ row.reason }}</p>
            @if (row.reviewedAt) {
              <p>{{ row.reviewedAt | date: "dd/MM/yyyy HH:mm" : "+0700" }} ·
                {{ row.status === "CLOSED_PAID" ? "Hóa đơn đã thanh toán đủ." : row.reviewReason }}
              </p>
            }
          </article>
        }
      }
    </section>
  `,
})
export class PaymentExtensionsComponent implements OnChanges {
  readonly invoice = input.required<Invoice>();
  readonly mode = input.required<"tenant" | "owner">();
  readonly invoiceRefreshed = output<Invoice>();
  readonly details = signal<PaymentExtensionDetails | null>(null);
  readonly history = computed(() => this.details()?.history ?? null);
  readonly pending = computed(() => this.history()?.find(row => row.status === "PENDING"));
  readonly requestEligible = computed(() => this.mode() === "tenant" && this.details() !== null
    && !this.pending() && this.invoice().outstandingAmount > 0
    && ["ISSUED", "PARTIALLY_PAID", "OVERDUE"].includes(this.invoice().status));
  readonly requestLimitMessage = computed(() => {
    const details = this.details();
    if (!details || !this.requestEligible()) return "";
    if (details.remainingApprovals === 0) return "Hóa đơn đã đủ số lần gia hạn được chấp thuận.";
    if (!details.earliestRequestedDueDate || !details.maxDueDate ||
        details.earliestRequestedDueDate > details.maxDueDate) return "Không còn ngày hợp lệ để gia hạn.";
    return "";
  });
  readonly canRequest = computed(() => this.requestEligible() && !this.requestLimitMessage());
  readonly busy = signal(false);
  readonly error = signal("");
  readonly labels = {
    PENDING: "Chờ xử lý",
    APPROVED: "Đã chấp thuận",
    REJECTED: "Đã từ chối",
    CLOSED_PAID: "Đã đóng do thanh toán đủ",
  };

  reason = "";
  requestedDate = "";
  reviewReason = "";
  private readonly api = inject(BillingService);
  private readonly destroyRef = inject(DestroyRef);
  private operation?: Subscription;

  ngOnChanges(changes: SimpleChanges) {
    const change = changes["invoice"];
    if (!change) return;
    if (change.previousValue?.id !== this.invoice().id) {
      this.operation?.unsubscribe();
      this.details.set(null);
      this.reason = this.requestedDate = this.reviewReason = "";
      this.loadHistory();
    } else if (change.previousValue.status !== this.invoice().status ||
        change.previousValue.dueDate !== this.invoice().dueDate ||
        change.previousValue.originalDueDate !== this.invoice().originalDueDate) {
      this.operation?.unsubscribe();
      this.loadHistory();
    }
  }

  request() {
    if (this.busy() || !this.validRequest()) return;
    this.refresh(this.api.requestPaymentExtension(this.invoice().id, this.reason.trim(), this.requestedDate));
  }

  validRequest() {
    const limits = this.details();
    const reason = this.reason.trim();
    return this.canRequest() && !!reason && reason.length <= 500 &&
      /^\d{4}-\d{2}-\d{2}$/.test(this.requestedDate) &&
      !!limits?.earliestRequestedDueDate && !!limits.maxDueDate &&
      this.requestedDate >= limits.earliestRequestedDueDate && this.requestedDate <= limits.maxDueDate;
  }

  calendarDate(value: string | null) {
    return value ? value.split("-").reverse().join("/") : "—";
  }

  review(row: PaymentExtension, decision: "approve" | "reject") {
    if (this.mode() !== "owner" || this.busy() || this.pending()?.id !== row.id || !this.reviewReason.trim()) return;
    this.refresh(this.api.reviewPaymentExtension(this.invoice().id, row.id, decision, this.reviewReason.trim()));
  }

  refresh(action: Observable<unknown> = of(null)) {
    if (this.busy()) return;
    const id = this.invoice().id;
    this.run(action.pipe(switchMap(() => {
      this.reason = this.requestedDate = this.reviewReason = "";
      this.details.set(null);
      return forkJoin({ details: this.api.paymentExtensionDetails(id), invoice: this.api.invoice(id) });
    })), result => {
      this.details.set(result.details);
      this.invoiceRefreshed.emit(result.invoice);
    });
  }

  private loadHistory() {
    this.details.set(null);
    this.run(this.api.paymentExtensionDetails(this.invoice().id), details => this.details.set(details));
  }

  private run<T>(source: Observable<T>, next: (value: T) => void) {
    this.error.set("");
    this.busy.set(true);
    this.operation = source.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.busy.set(false)))
      .subscribe({
        next,
        error: (error: HttpErrorResponse) => {
          if (error.status === 409) this.details.set(null);
          const code = error.error?.message;
          if (code === "EXTENSION_INITIAL_DUE_DATE_MISSING") {
            this.error.set("Thiếu hạn thanh toán gốc. Chưa thể gia hạn hóa đơn này.");
            return;
          }
          if (code === "EXTENSION_APPROVAL_LIMIT_REACHED" || code === "EXTENSION_MAX_DUE_DATE_EXCEEDED") {
            this.error.set(code === "EXTENSION_APPROVAL_LIMIT_REACHED"
              ? "Hóa đơn đã đủ số lần gia hạn. Hãy cập nhật để kiểm tra trạng thái."
              : "Hạn đề nghị vượt hạn tối đa. Hãy cập nhật để kiểm tra trạng thái.");
            return;
          }
          this.error.set(error.status === 400
            ? "Kiểm tra lý do và ngày đề nghị. Hạn đề nghị phải sau hạn hiện tại và còn hiệu lực."
            : error.status === 409
              ? "Hóa đơn hoặc yêu cầu đã thay đổi. Hãy cập nhật trước khi thử lại."
              : error.status === 403
                ? "Bạn không có quyền thực hiện thao tác gia hạn này."
                : "Không tải được kết quả gia hạn. Hãy cập nhật để kiểm tra trạng thái.");
        },
      });
  }
}
