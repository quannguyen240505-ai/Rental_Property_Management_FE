import { CommonModule } from "@angular/common";
import { Component, DestroyRef, OnInit, inject, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { finalize } from "rxjs";
import { BillingService, InvoicePage } from "./billing.service";
import { Invoice } from "./billing.models";
import { DebtSummaryComponent } from "./debt-summary.component";
import { PaymentHistoryComponent } from "./payment-history.component";
import { PaymentExtensionsComponent } from "./payment-extensions.component";
import { TenantOnlinePaymentComponent, resumeOnlineInvoice } from "./tenant-online-payment.component";
import { formatVnd } from "../../shared/vnd-money.directive";

@Component({
  selector: "app-tenant-invoices",
  standalone: true,
  imports: [CommonModule, DebtSummaryComponent, PaymentHistoryComponent, PaymentExtensionsComponent, TenantOnlinePaymentComponent],
  template: `<main class="invoices">
    <h1>Hóa đơn của tôi</h1>
    <app-debt-summary [mine]="true" [refresh]="debtRefresh()" />
    @if (error()) {
      <p role="alert">{{ error() }}</p>
    }
    <div class="invoice-toolbar">
      @if (busy()) { <p role="status">Đang tải hóa đơn…</p> }
      @else if (page(); as p) { <p>{{ p.totalElements }} hóa đơn</p> }
      <button type="button" (click)="load(page()?.page || 0)" [disabled]="busy()">Tải lại hóa đơn</button>
    </div>
    @if (page(); as p) {
      <div class="scroll" [attr.aria-busy]="busy()">
        <table>
          <thead>
            <tr>
              <th>Kỳ</th>
              <th>Trạng thái</th>
              <th class="money-cell">Tổng tiền</th>
              <th class="money-cell">Đã trả</th>
              <th class="money-cell">Còn phải trả</th>
              <th class="action-cell">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            @for (i of p.content; track i.id) {
              <tr>
                <td>{{ i.rentalPeriodNumber ? 'thuê ' + i.rentalPeriodNumber : i.billingPeriod }}</td>
                <td><span class="invoice-state" [attr.data-status]="i.status">{{ labels[i.status] || i.status }}</span></td>
                <td class="money-cell">{{ money(i.totalAmount) }} VNĐ</td>
                <td class="money-cell">{{ money(i.paidAmount) }} VNĐ</td>
                <td class="money-cell outstanding">{{ money(i.outstandingAmount) }} VNĐ</td>
                <td class="action-cell">
                  <button type="button" (click)="selected.set(i)">
                    Xem chi tiết
                  </button>
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="6" class="empty-invoices">Chưa có hóa đơn đã phát hành.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <nav aria-label="Trang hóa đơn">
        <button
          type="button"
          [disabled]="busy() || p.page === 0"
          (click)="load(p.page - 1)"
        >
          Trang trước</button
        ><span>Trang {{ p.page + 1 }} / {{ p.totalPages || 1 }}</span
        ><button
          type="button"
          [disabled]="busy() || p.page + 1 >= p.totalPages"
          (click)="load(p.page + 1)"
        >
          Trang sau
        </button>
      </nav>
    }
    @if (selected(); as i) {
      <section>
        <h2>Chi tiết hóa đơn kỳ {{ i.rentalPeriodNumber ? 'thuê ' + i.rentalPeriodNumber : i.billingPeriod }}</h2>
        @if (i.dueDate) {
          <p>Hạn thanh toán: {{ i.dueDate | date: "dd/MM/yyyy" }}</p>
          @if (i.originalDueDate && i.originalDueDate !== i.dueDate) {
            <p>Hạn gốc: {{ i.originalDueDate | date: "dd/MM/yyyy" }}</p>
          }
        }
        <table>
          <thead>
            <tr>
              <th>Khoản thu</th>
              <th>Số lượng</th>
              <th>Đơn giá</th>
              <th>Thành tiền</th>
            </tr>
          </thead>
          <tbody>
            @for (l of i.lines; track l.id) {
              <tr>
                <td>{{ l.description }}</td>
                <td>{{ l.quantity }}</td>
                <td>{{ money(l.unitPrice) }} đ</td>
                <td>{{ money(l.amount) }} đ</td>
              </tr>
            }
          </tbody>
        </table>
        <p>
          Còn phải trả: <strong>{{ money(i.outstandingAmount) }} đ</strong>
        </p>
        @for (invoice of [i]; track invoice.id) {
          <app-tenant-online-payment [invoice]="invoice" (applied)="onPaymentApplied($event)" />
        }
        <app-payment-history [invoiceId]="i.id" [refresh]="historyRefresh()" />
        <app-payment-extensions [invoice]="i" mode="tenant" (invoiceRefreshed)="onExtensionRefreshed($event)" />
        <p>
          Liên hệ chủ trọ để xác nhận tiền mặt hoặc chuyển khoản đã thanh toán.
        </p>
      </section>
    }
  </main>`,
  styles: [
    `
/* FINANCE_V2 */
:host .invoices {
    max-width: 1280px;
}

:host .invoices > h1 {
    padding: 28px;
    border-radius: 18px;
    color: white;
    background: linear-gradient(120deg,#064e3b,#0f766e);
}

:host .invoices section {
    border: 1px solid #dbe5e4;
    border-radius: 18px;
    padding: 24px;
    background: white;
    box-shadow: 0 6px 24px #0f172a08;
}

:host .invoices th {
    background: #ecfdf5;
    color: #065f46;
    font-weight: 700;
}

:host .invoices td {
    padding: 15px 12px;
}

:host .invoices button {
    border-radius: 10px;
    padding: 10px 16px;
    font-weight: 600;
}

      .invoices {
        max-width: 1150px;
        margin: 32px auto;
        padding: 20px;
        color: #114f43;
      }
      .scroll {
        overflow-x: auto;
        border: 1px solid var(--rp-border);
        border-radius: var(--rp-radius-md);
      }
      .invoice-toolbar {
        display: flex; align-items: center; justify-content: space-between; gap: 12px;
        margin: 16px 0 10px;
      }
      .invoice-toolbar p { margin: 0; color: var(--rp-text-muted); }
      .invoice-toolbar button { margin-inline-start: auto; }
      .money-cell, .action-cell { text-align: right; white-space: nowrap; }
      .money-cell { font-variant-numeric: tabular-nums; }
      .outstanding { font-weight: 700; }
      .invoice-state {
        display: inline-block; padding: 3px 9px; border-radius: 999px;
        background: #edf4f1; font-size: .82rem; font-weight: 650;
      }
      .invoice-state[data-status="PAID"] { background: var(--rp-mint-100); color: var(--rp-emerald-950); }
      .invoice-state[data-status="OVERDUE"] { background: #fff0ee; color: #963a31; }
      .invoice-state[data-status="PARTIALLY_PAID"] { background: #fff5e2; color: #785411; }
      .empty-invoices { text-align: center; padding: 24px; color: var(--rp-text-muted); }
      table {
        width: 100%;
        border-collapse: collapse;
        background: white;
      }
      td,
      th {
        padding: 14px;
        text-align: left;
        border-bottom: 1px solid #d6e7e1;
      }
      section {
        padding: 24px;
        background: white;
        margin-top: 24px;
        border-radius: 16px;
      }
      button {
        padding: 10px 16px;
        border-radius: 8px;
        border: 1px solid #a6ccc2;
        background: white;
        color: #114f43;
        cursor: pointer;
      }
      nav {
        display: flex;
        gap: 16px;
        align-items: center;
        margin: 16px 0;
      }
      [role="alert"] {
        color: #ad2639;
      }
    `,
  ],
})
export class TenantInvoicesComponent implements OnInit {
  private api = inject(BillingService);
  private destroyRef = inject(DestroyRef);
  readonly page = signal<InvoicePage | null>(null);
  readonly selected = signal<Invoice | null>(null);
  readonly debtRefresh = signal(0);
  readonly historyRefresh = signal(0);
  readonly error = signal("");
  readonly busy = signal(false);
  readonly money = formatVnd;
  readonly labels: Record<string, string> = {
    ISSUED: "Đã phát hành",
    PARTIALLY_PAID: "Đã trả một phần",
    PAID: "Đã thanh toán",
    OVERDUE: "Quá hạn",
    CANCELLED: "Đã hủy",
  };
  ngOnInit() {
    this.load(0, resumeOnlineInvoice());
  }
  onExtensionRefreshed(invoice: Invoice) {
    this.selected.set(invoice);
    this.page.update(page => page && ({
      ...page, content: page.content.map(row => row.id === invoice.id ? invoice : row),
    }));
    this.debtRefresh.update(n => n + 1);
  }
  onPaymentApplied(invoiceId: string) {
    this.api.invoice(invoiceId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: invoice => {
        if (this.selected()?.id === invoiceId && invoice.id === invoiceId) {
          this.onExtensionRefreshed(invoice);
          this.historyRefresh.update(n => n + 1);
        }
      },
      error: () => this.error.set("Không tải lại được hóa đơn sau thanh toán. Vui lòng tải lại trang."),
    });
  }

  load(page: number, resumeId: string | null = null) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set("");
    this.selected.set(null);
    this.api
      .mine(page)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (p) => {
          this.page.set(p);
          if (!resumeId) return;
          const invoice = p.content.find(row => row.id === resumeId);
          if (invoice) this.selected.set(invoice);
          else this.api.invoice(resumeId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: row => {
              if (!this.selected() && this.page() === p && row.id === resumeId) this.selected.set(row);
            },
            error: () => { /* Billing may no longer expose this invoice to the signed-in tenant. */ },
          });
        },
        error: (e) =>
          this.error.set(
            e.status === 403
              ? "Chỉ người thuê được xem mục này."
              : "Không tải được hóa đơn. Kiểm tra phiên đăng nhập và Billing Service.",
          ),
      });
  }
}
