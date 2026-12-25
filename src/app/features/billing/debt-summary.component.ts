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
  template: `
    <section class="debt">
      <div class="dashboard-head">
        <div>
          <span class="eyebrow">FINANCE OVERVIEW</span>
          <h2>Tổng quan tài chính</h2>
          <p>Theo dõi hóa đơn và tình hình thu tiền</p>
        </div>
        <button type="button" (click)="load()" [disabled]="busy()">
          {{ busy() ? "Đang tải..." : "Cập nhật công nợ" }}
        </button>
      </div>

      @if (summary(); as s) {
        <div class="values">
          <article class="metric issued">
            <span class="metric-icon">01</span>
            <span>Tổng đã phát hành</span>
            <strong>{{ money(s.totalAmount) }} đ</strong>
            <small>Giá trị hóa đơn</small>
          </article>

          <article class="metric paid">
            <span class="metric-icon">02</span>
            <span>Đã thanh toán</span>
            <strong>{{ money(s.paidAmount) }} đ</strong>
            <small>Doanh thu đã thu</small>
          </article>

          <article class="metric outstanding">
            <span class="metric-icon">03</span>
            <span>Còn phải thu</span>
            <strong>{{ money(s.outstandingAmount) }} đ</strong>
            <small>Công nợ hiện tại</small>
          </article>

          <article class="metric overdue">
            <span class="metric-icon">04</span>
            <span>Đã quá hạn</span>
            <strong>{{ money(s.overdueAmount) }} đ</strong>
            <small>Cần theo dõi</small>
          </article>
        </div>

        <div class="progress-panel">
          <div class="progress-head">
            <b>Tiến độ thu tiền</b>
            <strong>{{ collectionRate(s) }}%</strong>
          </div>
          <div class="track" role="progressbar"
            aria-label="Tiến độ thu tiền"
            [attr.aria-valuenow]="collectionRate(s)"
            aria-valuemin="0" aria-valuemax="100">
            <div class="fill"
              [style.width.%]="collectionRate(s)">
            </div>
          </div>
          <small>
            Đã thu {{ money(s.paidAmount) }} đ
            / {{ money(s.totalAmount) }} đ
          </small>
        </div>
      }

      @if (error()) {
        <p role="alert">{{ error() }}</p>
      }
    </section>
  `,
  styles: [`
    :host {
      display: block;
    }

    .debt {
      margin: 24px 0;
      padding: 26px;
      background: white;
      border: 1px solid #dbe5e4;
      border-radius: 20px;
      box-shadow: 0 6px 24px #0f172a08;
    }

    .dashboard-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 16px;
      margin-bottom: 24px;
    }

    .eyebrow {
      color: #0f766e;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 2px;
    }

    h2 {
      margin: 6px 0;
      font-size: 1.55rem;
      color: #0f172a;
    }

    p {
      color: #64748b;
      margin: 6px 0;
    }

    .values {
      display: grid;
      grid-template-columns: repeat(4,minmax(0,1fr));
      gap: 16px;
    }

    .metric {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 20px;
      border-radius: 16px;
      border: 1px solid currentColor;
      min-width: 0;
    }

    .issued {
      background: #eff6ff;
      color: #1d4ed8;
      border-color: #dbeafe;
    }

    .paid {
      background: #ecfdf5;
      color: #047857;
      border-color: #a7f3d0;
    }

    .outstanding {
      background: #fffbeb;
      color: #b45309;
      border-color: #fde68a;
    }

    .overdue {
      background: #fef2f2;
      color: #b91c1c;
      border-color: #fecaca;
    }

    .metric-icon {
      width: 36px;
      height: 36px;
      display: grid;
      place-items: center;
      background: #ffffffbb;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 800;
    }

    .metric strong {
      font-size: clamp(1.1rem,1.6vw,1.65rem);
      font-weight: 800;
      overflow-wrap: anywhere;
      font-variant-numeric: tabular-nums;
    }

    .metric small {
      font-size: 12px;
    }

    .progress-panel {
      background: #f8fafc;
      padding: 20px;
      border-radius: 14px;
      margin-top: 20px;
    }

    .progress-head {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      color: #0f766e;
      margin-bottom: 14px;
    }

    .track {
      height: 12px;
      border-radius: 20px;
      background: #e2e8f0;
      overflow: hidden;
      margin-bottom: 12px;
    }

    .fill {
      height: 100%;
      background: linear-gradient(90deg,#0f766e,#34d399);
      border-radius: 20px;
      transition: width .4s ease;
    }

    button {
      background: #0f766e;
      color: white;
      border: 0;
      border-radius: 10px;
      padding: 12px 18px;
      font-weight: 600;
      cursor: pointer;
    }

    button:disabled {
      opacity: .5;
      cursor: not-allowed;
    }

    [role="alert"] {
      color: #b91c1c;
    }

    @media(max-width:1000px) {
      .values {
        grid-template-columns: repeat(2,minmax(0,1fr));
      }
    }

    @media(max-width:480px) {
      .values {
        grid-template-columns: 1fr;
      }

      .debt {
        padding: 16px;
      }
    }
  `],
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

  collectionRate(s: DebtSummary): number {
    const total = Number(s.totalAmount);
    const paid = Number(s.paidAmount);

    if (!Number.isFinite(total) ||
        !Number.isFinite(paid) ||
        total <= 0) return 0;

    return Math.min(100, Math.max(0,
      Math.round(paid / total * 1000) / 10));
  }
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
