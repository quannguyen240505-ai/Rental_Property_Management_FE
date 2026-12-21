import { DatePipe } from "@angular/common";
import { Component, effect, inject, input, signal } from "@angular/core";
import { formatVnd } from "../../shared/vnd-money.directive";
import { BillingService, PaymentHistoryEntry } from "./billing.service";

@Component({
  selector: "app-payment-history",
  standalone: true,
  imports: [DatePipe],
  template: `
    <section>
      <h3>Lịch sử thanh toán</h3>
      @if (loading()) {
        <p role="status">Đang tải lịch sử thanh toán…</p>
      } @else if (error()) {
        <p role="alert">Không tải được lịch sử thanh toán.</p>
        <button type="button" (click)="retry()">Thử lại</button>
      } @else if (entries().length === 0) {
        <p>Chưa có khoản thanh toán nào được ghi nhận.</p>
      } @else {
        <div class="history-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Số tiền</th>
                <th scope="col">Hình thức</th>
                <th scope="col">Thời gian ghi nhận</th>
                @if (showReference()) { <th scope="col">Mã tham chiếu</th> }
              </tr>
            </thead>
            <tbody>
              @for (entry of entries(); track entry.id) {
                <tr>
                  <td>{{ money(entry.amount) }} đ</td>
                  <td>{{ paymentLabel(entry.paymentMethod) }}</td>
                  <td>{{ entry.appliedAt | date: "dd/MM/yyyy HH:mm" }}</td>
                  @if (showReference()) { <td>{{ entry.reference || "—" }}</td> }
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
  styles: [`
    /* FINANCE_V4_HISTORY */

    :host {
      display: block;
      min-width: 0;
    }

    section {
      margin-block: 24px;
      padding: 24px;
      border: 1px solid #dbe7e3;
      border-radius: 18px;
      background: #fff;
      box-shadow: 0 4px 20px #0f172a08;
    }

    h3 {
      margin: 0 0 20px;
      font-size: 1.15rem;
      font-weight: 750;
      color: #064e3b;
    }

    section > p {
      margin: 0;
      padding: 32px 20px;
      text-align: center;
      line-height: 1.7;
      border: 1px dashed #cbded6;
      border-radius: 14px;
      background: #f5faf8;
      color: #64748b;
    }

    .history-scroll {
      overflow-x: auto;
      border: 1px solid #dbe7e3;
      border-radius: 12px;
    }

    table {
      width: 100%;
      min-width: 440px;
      border-collapse: collapse;
      font-size: .9rem;
    }

    th, td {
      text-align: left;
      padding: 15px 16px;
      border-bottom: 1px solid #e2ebe7;
    }

    th {
      background: #ecf7f2;
      color: #065f46;
      font-weight: 700;
      white-space: nowrap;
    }

    td {
      color: #334155;
    }

    td:first-child {
      font-weight: 750;
      color: #047857;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }

    tbody tr:last-child td {
      border-bottom: 0;
    }

    tbody tr:hover {
      background: #f8faf9;
    }

    button {
      margin-top: 14px;
      padding: 10px 18px;
      border: 1px solid #b7d6cc;
      border-radius: 10px;
      background: #fff;
      color: #0f766e;
      font: inherit;
      font-weight: 650;
      cursor: pointer;
    }

    button:hover {
      background: #ecfdf5;
    }

    [role="alert"] {
      background: #fef2f2;
      color: #b91c1c;
      border-color: #fecaca;
    }

    @media (max-width: 600px) {
      section {
        padding: 16px;
      }

      th, td {
        padding: 12px;
      }
    }
  `],
})
export class PaymentHistoryComponent {
  readonly invoiceId = input.required<string>();
  readonly refresh = input(0);
  readonly showReference = input(false);
  readonly entries = signal<PaymentHistoryEntry[]>([]);
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly money = formatVnd;
  private readonly api = inject(BillingService);
  private readonly attempt = signal(0);

  constructor() {
    effect((onCleanup) => {
      const id = this.invoiceId();
      this.refresh();
      this.attempt();
      this.entries.set([]);
      this.error.set(false);
      this.loading.set(true);
      const request = this.api.paymentHistory(id).subscribe({
        next: (entries) => {
          this.entries.set(entries);
          this.loading.set(false);
        },
        error: () => {
          this.error.set(true);
          this.loading.set(false);
        },
      });
      onCleanup(() => request.unsubscribe());
    });
  }

  retry() {
    this.attempt.update((value) => value + 1);
  }

  paymentLabel(method: PaymentHistoryEntry["paymentMethod"]) {
    if (method === "CASH") return "Tiền mặt";
    if (method === "BANK_TRANSFER") return "Chuyển khoản";
    if (method === "PAYMENT_SERVICE") return "Thanh toán online";
    if (method === "SETTLEMENT_DEPOSIT") return "Khấu trừ tiền cọc";
    if (method === "SETTLEMENT_ADDITIONAL") return "Thanh toán bổ sung khi quyết toán";
    return "Chưa có thông tin";
  }
}
