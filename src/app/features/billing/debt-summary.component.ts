import {
  Component,
  DestroyRef,
  Input,
  OnChanges,
  OnInit,
  SimpleChanges,
  inject,
  signal,
} from "@angular/core";
import { finalize } from "rxjs";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { BillingService, DebtSummary } from "./billing.service";
import { formatVnd } from "../../shared/vnd-money.directive";

@Component({
  selector: "app-debt-summary",
  standalone: true,
  template: ` <section class="debt">
    <h2>Công nợ hóa đơn</h2>
    @if (summary(); as s) {
      <div class="values">
        <span
          >Tổng đã phát hành<strong>{{ money(s.totalAmount) }} đ</strong></span
        ><span
          >Đã thanh toán<strong>{{ money(s.paidAmount) }} đ</strong></span
        ><span
          >Còn phải thu<strong>{{ money(s.outstandingAmount) }} đ</strong></span
        ><span
          >Đã quá hạn<strong>{{ money(s.overdueAmount) }} đ</strong></span
        >
      </div>
    }
    @if (error()) {
      <p role="alert">{{ error() }}</p>
    }
    <button type="button" (click)="load()" [disabled]="busy()">
      {{ busy() ? "Đang tải…" : "Cập nhật công nợ" }}
    </button>
  </section>`,
  styles: [
    `
      .debt {
        background: white;
        padding: 24px;
        border: 1px solid #cee3dd;
        border-radius: 16px;
        margin: 20px 0;
      }
      .values {
        display: flex;
        gap: 24px;
        flex-wrap: wrap;
        margin: 16px 0;
      }
      span {
        display: grid;
        gap: 8px;
      }
      strong {
        font-size: 1.25rem;
      }
      button {
        padding: 10px;
        border-radius: 8px;
        border: 1px solid #a6ccc2;
      }
      [role="alert"] {
        color: #ad2639;
      }
    `,
  ],
})
export class DebtSummaryComponent implements OnChanges, OnInit {
  @Input() mine = false;
  @Input() refresh = 0;
  private api = inject(BillingService);
  private destroyRef = inject(DestroyRef);
  readonly summary = signal<DebtSummary | null>(null);
  readonly busy = signal(false);
  readonly error = signal("");
  readonly money = formatVnd;
  private reloadPending = false;
  private initialized = false;
  ngOnInit() {
    if (!this.initialized) this.load();
  }
  ngOnChanges(_changes: SimpleChanges) {
    this.initialized = true;
    this.load();
  }
  load() {
    if (this.destroyRef.destroyed) return;
    if (this.busy()) {
      this.reloadPending = true;
      return;
    }
    this.busy.set(true);
    this.error.set("");
    this.api
      .debts(this.mine)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          this.busy.set(false);
          if (this.reloadPending) {
            this.reloadPending = false;
            this.load();
          }
        }),
      )
      .subscribe({
        next: (s) => this.summary.set(s),
        error: () =>
          this.error.set(
            "Không tải được công nợ từ Billing. Bấm cập nhật để thử lại.",
          ),
      });
  }
}
