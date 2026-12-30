import { Component, DestroyRef, InjectionToken, OnInit, computed, effect, inject, input, output, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { catchError, exhaustMap, finalize, map, of, take, takeWhile, throwError, timeout, timer } from "rxjs";
import * as QRCode from "qrcode";
import { BillingService } from "./billing.service";
import { Invoice, OnlinePaymentTransaction } from "./billing.models";
import { formatVnd } from "../../shared/vnd-money.directive";

export const PAYMENT_QR_RENDERER = new InjectionToken<
  (payload: string, options: QRCode.QRCodeToDataURLOptions) => Promise<string>
>("Payment QR renderer", {
  providedIn: "root",
  factory: () => (payload, options) => QRCode.toDataURL(payload, options),
});

const prefix = "tenant-online-payment:";
const activeInvoiceKey = prefix + "active-invoice";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const payable = new Set(["ISSUED", "PARTIALLY_PAID", "OVERDUE"]);
const statuses = new Set(["PENDING", "SUCCESS", "FAILED", "CANCELLED", "TIMEOUT"]);

interface Attempt {
  key: string;
  amount: number;
  transactionId?: string;
}

export function resumeOnlineInvoice(): string | null {
  try {
    const id = sessionStorage.getItem(activeInvoiceKey);
    return id && uuid.test(id) ? id : null;
  } catch {
    return null;
  }
}

@Component({
  selector: "app-tenant-online-payment",
  standalone: true,
  template: `
    @if (eligible() || attempt()) {
      <div class="checkout">
        @if (!attempt() && eligible()) {
          <button type="button" (click)="start()">Thanh toán online {{ money(invoice().outstandingAmount) }} đ</button>
        }
        @if (transaction(); as tx) {
          <p role="status">{{ statusText() }}</p>
          @if (qrImageUrl(); as imageUrl) {
            <div class="payment-qr">
              <img
                [src]="imageUrl"
                alt="M&#227; QR thanh to&#225;n payOS"
                width="240"
                height="240"
              />
              <p>Qu&#233;t m&#227; b&#7857;ng &#7913;ng d&#7909;ng ng&#226;n h&#224;ng.</p>
            </div>
          }
          @if (checkoutUrl(); as url) {
            <a [href]="url" rel="noopener noreferrer">Mở trang thanh toán</a>
          }
          @if ((tx.status === "FAILED" || tx.status === "CANCELLED") && eligible()) {
            <button type="button" [disabled]="busy()" (click)="start()">Thử giao dịch mới</button>
          }
        } @else if (attempt() && busy()) {
          <p role="status">Đang kiểm tra giao dịch thanh toán…</p>
        }
        @if (message()) {
          <p role="status">{{ message() }}</p>
        }
        @if (attempt(); as current) {
          @if (!busy() && (!transaction() || canPoll(transaction()!))) {
            <button type="button" (click)="retry()">
              {{ current.transactionId ? "Kiểm tra trạng thái" : "Kiểm tra lại yêu cầu thanh toán" }}
            </button>
          }
        }
      </div>
    }
  `,
  styles: [`
/* FINANCE_V2 */
:host .checkout {
    padding: 26px;
    margin: 24px 0;
    background: linear-gradient(145deg,#ecfdf5,#fff);
    border: 1px solid #99d6c5;
    border-radius: 20px;
    box-shadow: 0 8px 30px #065f4610;
}

:host .checkout::before {
    content: "VietQR | payOS";
    display: block;
    font-size: 1.3rem;
    font-weight: 800;
    color: #065f46;
    margin-bottom: 20px;
}

:host .payment-qr {
    background: white;
    border: 1px solid #dbe5e4;
    padding: 24px;
    border-radius: 18px;
    max-width: 340px;
    margin: 20px auto;
    box-shadow: 0 8px 24px #0f172a0d;
}

:host .payment-qr img {
    display: block;
    width: 240px;
    max-width: 100%;
    height: auto;
    aspect-ratio: 1;
}

:host .checkout button,
:host .checkout a {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: #0f766e;
    color: white;
    border: 0;
    border-radius: 12px;
    padding: 14px 22px;
    font-weight: 700;
    text-decoration: none;
}

:host .checkout button:disabled {
    opacity: .5;
}

:host .checkout p {
    line-height: 1.6;
}

    .checkout { margin-block: 1rem; }
    .payment-qr {
      display: flex;
      flex-direction: column;
      align-items: center;
      margin-block: 1rem;
      text-align: center;
    }
    .payment-qr img {
      display: block;
      width: 240px;
      max-width: 100%;
      height: auto;
      background: white;
      border: 1px solid #dce5e2;
      border-radius: 8px;
    }
    p { margin-block: .5rem; }
    a, button { display: inline-block; margin: .25rem .75rem .25rem 0; }
    a { color: #075c49; }
    button { padding: .65rem 1rem; border-radius: 8px; border: 1px solid #a6ccc2;
      background: white; color: #114f43; cursor: pointer; }
    button:disabled { cursor: default; opacity: .65; }
  `],
})
export class TenantOnlinePaymentComponent implements OnInit {
  readonly invoice = input.required<Invoice>();
  readonly applied = output<string>();
  readonly transaction = signal<OnlinePaymentTransaction | null>(null);
  readonly attempt = signal<Attempt | null>(null);
  readonly message = signal("");
  readonly busy = signal(false);
  readonly money = formatVnd;

  private readonly api = inject(BillingService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly renderQr = inject(PAYMENT_QR_RENDERER);
  private storageKey = "";

  readonly eligible = computed(() => {
    const invoice = this.invoice();
    return payable.has(invoice.status) && Number.isSafeInteger(invoice.outstandingAmount) && invoice.outstandingAmount > 0;
  });

  readonly checkoutUrl = computed(() => {
    const tx = this.transaction();
    if (tx?.status !== "PENDING" || !this.eligible() || tx.amount !== this.invoice().outstandingAmount || !tx.checkoutUrl) {
      return null;
    }
    try {
      const url = new URL(tx.checkoutUrl);
      return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
    } catch {
      return null;
    }
  });

  readonly qrPayload = computed(() => {
    const tx = this.transaction();

    if (
      tx?.status !== "PENDING" ||
      !this.eligible() ||
      tx.amount !== this.invoice().outstandingAmount ||
      typeof tx.qrPayload !== "string" ||
      !tx.qrPayload.trim() ||
      tx.qrPayload.length > 4096
    ) {
      return null;
    }

    return tx.qrPayload;
  });

  private readonly renderedQr = signal<{
    payload: string;
    url: string;
  } | null>(null);

  readonly qrImageUrl = computed(() => {
    const payload = this.qrPayload();
    const rendered = this.renderedQr();

    return payload && rendered?.payload === payload
      ? rendered.url
      : null;
  });

  readonly statusText = computed(() => {
    const tx = this.transaction();
    switch (tx?.status) {
      case "PENDING": return this.checkoutUrl() || this.qrImageUrl()
        ? "Đang chờ thanh toán hoặc xác minh."
        : "Đang chờ đối soát. Chưa có link thanh toán khả dụng.";
      case "TIMEOUT": return "Đang chờ đối soát. Vui lòng giữ nguyên giao dịch.";
      case "SUCCESS": return tx.billingApplied
        ? "Thanh toán hoàn tất."
        : "Đã xác minh thanh toán, đang cập nhật công nợ.";
      case "FAILED": return "Thanh toán thất bại. Kiểm tra lịch sử trước khi thử lại.";
      case "CANCELLED": return "Giao dịch đã hủy. Kiểm tra lịch sử trước khi thử lại.";
      default: return "";
    }
  });

  constructor() {
    effect(onCleanup => {
      const payload = this.qrPayload();
      let active = true;

      onCleanup(() => {
        active = false;
      });

      this.renderedQr.set(null);

      if (!payload) return;

      void this.renderQr(payload, {
        width: 240,
        margin: 4,
        errorCorrectionLevel: "M"
      })
        .then(url => {
          if (
            active &&
            !this.destroyRef.destroyed &&
            this.qrPayload() === payload
          ) {
            this.renderedQr.set({ payload, url });
          }
        })
        .catch(() => {
          // Keep the existing HTTPS checkout fallback.
        });
    });
  }

  ngOnInit() {
    const invoice = this.invoice();
    this.storageKey = prefix + invoice.tenantUserId + ":" + invoice.id;
    try {
      const saved = JSON.parse(sessionStorage.getItem(this.storageKey) ?? "null") as Attempt | null;
      if (saved && uuid.test(saved.key) && Number.isSafeInteger(saved.amount) && saved.amount > 0 &&
          (saved.transactionId === undefined || uuid.test(saved.transactionId))) {
        this.attempt.set(saved);
        if (saved.transactionId) this.poll(saved, 0);
        else this.message.set("Chưa xác định kết quả yêu cầu trước. Kiểm tra lại để dùng cùng mã giao dịch.");
      }
    } catch {
      // An invalid local cache is never evidence of payment.
    }
  }

  start() {
    const existing = this.attempt();
    const status = this.transaction()?.status;
    if (this.busy() || !this.eligible() || (existing && status !== "FAILED" && status !== "CANCELLED")) return;
    try {
      const attempt = { key: crypto.randomUUID(), amount: this.invoice().outstandingAmount };
      this.save(attempt);
      this.transaction.set(null);
      this.submit(attempt);
    } catch {
      this.message.set("Không thể lưu phiên thanh toán. Vui lòng thử lại khi trình duyệt cho phép lưu phiên.");
    }
  }

  retry() {
    const attempt = this.attempt();
    if (!attempt || this.busy()) return;
    if (attempt.transactionId) this.poll(attempt, 0);
    else this.submit(attempt);
  }

  canPoll(tx: OnlinePaymentTransaction): boolean {
    return tx.status === "PENDING" || tx.status === "TIMEOUT" || (tx.status === "SUCCESS" && !tx.billingApplied);
  }

  private save(attempt: Attempt) {
    sessionStorage.setItem(activeInvoiceKey, this.invoice().id);
    sessionStorage.setItem(this.storageKey, JSON.stringify(attempt));
    this.attempt.set(attempt);
  }

  private submit(attempt: Attempt) {
    this.busy.set(true);
    this.message.set("");
    this.api.startOnlinePayment({ invoiceId: this.invoice().id, amount: attempt.amount }, attempt.key)
      .pipe(timeout(12000), map(tx => this.validate(tx, attempt)), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: tx => {
          const linked = { ...attempt, transactionId: tx.id };
          try { this.save(linked); } catch { this.attempt.set(linked); }
          this.show(tx);
          if (this.canPoll(tx)) this.poll(linked, 3000);
          else this.busy.set(false);
        },
        error: e => {
          this.busy.set(false);
          this.showError(e?.status);
        },
      });
  }

  private poll(attempt: Attempt, initialDelay: number) {
    if (!attempt.transactionId) return;
    const id = attempt.transactionId;
    this.busy.set(true);
    this.message.set("");
    timer(initialDelay, 3000).pipe(
      exhaustMap(() => this.api.onlinePayment(id).pipe(
        timeout(8000),
        map(tx => this.validate(tx, attempt)),
        catchError(error => error?.status === 0 || error?.status === 503 || error?.name === "TimeoutError"
          ? of(null)
          : throwError(() => error)),
      )),
      take(20),
      takeWhile(tx => !tx || this.canPoll(tx), true),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.busy.set(false)),
    ).subscribe({
      next: tx => {
        if (tx) {
          this.message.set("");
          this.show(tx);
        } else {
          this.message.set("Chưa tải được trạng thái. Đang thử kiểm tra lại giao dịch hiện có.");
        }
      },
      error: e => this.showError(e?.status),
      complete: () => {
        if (this.destroyRef.destroyed) return;
        const tx = this.transaction();
        if (!tx || this.canPoll(tx)) this.message.set("Đã dừng kiểm tra tự động. Bạn có thể kiểm tra lại giao dịch này.");
      },
    });
  }

  private validate(tx: OnlinePaymentTransaction, attempt: Attempt): OnlinePaymentTransaction {
    if (!tx || !uuid.test(tx.id) || (attempt.transactionId && tx.id !== attempt.transactionId) ||
        tx.invoiceId !== this.invoice().id || tx.amount !== attempt.amount || tx.currency !== "VND" ||
        !statuses.has(tx.status) || typeof tx.billingApplied !== "boolean" ||
        (tx.billingApplied && tx.status !== "SUCCESS")) {
      throw new Error("Invalid online payment response");
    }
    return tx;
  }

  private show(tx: OnlinePaymentTransaction) {
    this.transaction.set(tx);
    if (tx.status === "SUCCESS" && tx.billingApplied) this.applied.emit(tx.invoiceId);
  }

  private showError(status?: number) {
    if (status === 503) this.message.set("Thanh toán online chưa khả dụng. Vui lòng kiểm tra lại sau.");
    else if (status === 409) this.message.set("Hóa đơn đã thay đổi hoặc có giao dịch đang xử lý. Tải lại hóa đơn hoặc liên hệ chủ trọ.");
    else if (status === 401 || status === 403 || status === 404) {
      this.message.set("Không thể truy cập giao dịch. Kiểm tra phiên đăng nhập hoặc liên hệ chủ trọ.");
    } else this.message.set("Chưa xác định được trạng thái. Vui lòng kiểm tra lại giao dịch hiện có.");
  }
}
