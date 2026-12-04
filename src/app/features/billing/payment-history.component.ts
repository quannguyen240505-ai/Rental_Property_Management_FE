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
    section { margin-block: 1.25rem; }
    .history-scroll { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: .6rem; border-bottom: 1px solid #d8ebe7; }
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
    return "Chưa có thông tin";
  }
}
