import { DatePipe } from "@angular/common";
import { Component, DestroyRef, computed, effect, inject, signal, untracked } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { RouterLink } from "@angular/router";
import { forkJoin, Observable, Subscription } from "rxjs";
import { AuthService } from "../../core/auth/auth.service";
import { formatVnd } from "../../shared/vnd-money.directive";
import { CashHandover, CashItem, CustomerReceipt, PaymentService, ReceiptAudit } from "./payment.service";

@Component({
  standalone: true,
  imports: [DatePipe, RouterLink],
  styleUrl: "./deposit-receipts.component.css",
  template: `
    <main class="payment-page">
      <header class="page-heading">
        @if (personalReceipts()) {
          <h1>Biên nhận tiền cọc</h1>
        } @else {
          <h1>Bàn giao tiền cọc</h1>
          <a routerLink="/payments/deposit-receipts">Quản lý phiếu thu</a>
        }
      </header>
      <button type="button" (click)="reload()" [disabled]="busy()">Tải lại</button>
      @if (busy()) { <p role="status">Đang xử lý…</p> }
      @if (error()) { <p role="alert">{{ error() }}</p> }
      @if (personalReceipts()) {
        <section class="panel">
          @for (row of receipts(); track row.receipt.id) {
            <p>{{ row.receipt.receiptReference }} · {{ money(row.receipt.amount) }} đ ·
              {{ method(row.receipt.paymentMethod) }} · {{ row.receipt.status }}</p>
            @if (row.customerConfirmed) {
              <p>Đã xác nhận giao tiền mặt</p>
            } @else if (role() === "CUSTOMER" && row.receipt.paymentMethod === "CASH" && row.receipt.status !== "CANCELLED") {
              <button type="button" [disabled]="busy()" (click)="confirm(row.receipt.id)">Xác nhận đã giao tiền mặt</button>
            }
          } @empty {
            @if (!busy() && !error()) { <p>Chưa có biên nhận.</p> }
          }
        </section>
      } @else {
        <section class="panel">
          <h2>Tiền mặt chưa lập bàn giao</h2>
          @for (row of available(); track row.receiptId) {
            <p>
              @if (role() === "STAFF") {
                <input type="checkbox" [attr.aria-label]="'Chọn phiếu ' + row.receiptId"
                  [checked]="selected().includes(row.receiptId)" [disabled]="busy()"
                  (change)="toggle(row)" />
              }
              {{ row.receiptId }} · {{ money(row.amount) }} đ · Người thu {{ row.staffId }}
              @if (role() === "OWNER") {
                <button type="button" [disabled]="busy()" (click)="history(row.receiptId)">Lịch sử phiếu</button>
              }
            </p>
          } @empty {
            @if (!busy() && !error()) { <p>Không có khoản chờ lập bàn giao.</p> }
          }
          @if (role() === "STAFF") {
            <button type="button" [disabled]="busy() || !selected().length" (click)="create()">Gửi yêu cầu bàn giao</button>
          }
        </section>
        <section class="panel">
          <h2>Yêu cầu bàn giao</h2>
          @for (row of handovers(); track row.handover.id) {
            <article>
              <p>{{ money(row.handover.totalAmount) }} đ ·
                {{ row.handover.status === "RECEIVED" ? "Đã đối soát" : row.handover.status === "PENDING" ? "Chờ đối soát" : row.handover.status }}
                · {{ row.handover.handedOverAt + "Z" | date:"dd/MM/yyyy HH:mm":"UTC" }} UTC</p>
              <p>Người bàn giao {{ row.handover.staffId }}</p>
              @if (row.handover.reconciledAt) {
                <p>Người nhận {{ row.handover.ownerId }} · {{ row.handover.reconciledAt + "Z" | date:"dd/MM/yyyy HH:mm":"UTC" }} UTC</p>
              }
              @if (role() === "OWNER") {
                @if (row.handover.status === "PENDING") {
                  <button type="button" [disabled]="busy()" (click)="reconcile(row.handover.id)">Xác nhận đã nhận đủ tiền</button>
                }
                @for (item of row.items; track item.receiptId) {
                  <p>{{ item.receiptId }} · {{ money(item.amount) }} đ
                    <button type="button" [disabled]="busy()" (click)="history(item.receiptId)">Lịch sử phiếu</button>
                  </p>
                }
              }
            </article>
          } @empty {
            @if (!busy() && !error()) { <p>Chưa có yêu cầu bàn giao.</p> }
          }
        </section>
        @if (auditId()) {
          <section class="panel">
            <h2>Lịch sử phiếu {{ auditId() }}</h2>
            @for (event of audit(); track $index) {
              <p>{{ event.reason }} · {{ event.changedBy }} · {{ event.changedAt + "Z" | date:"dd/MM/yyyy HH:mm":"UTC" }} UTC</p>
            } @empty { <p>Chưa có sự kiện.</p> }
          </section>
        }
      }
    </main>
  `,
})
export class CashReconciliationComponent {
  private readonly auth = inject(AuthService);
  readonly role = this.auth.role;
  readonly personalReceipts = computed(() => this.role() === "CUSTOMER" || this.role() === "TENANT");
  private readonly payment = inject(PaymentService);
  private readonly destroyRef = inject(DestroyRef);
  readonly money = formatVnd;
  readonly busy = signal(false);
  readonly error = signal("");
  readonly receipts = signal<CustomerReceipt[]>([]);
  readonly available = signal<CashItem[]>([]);
  readonly handovers = signal<CashHandover[]>([]);
  readonly selected = signal<string[]>([]);
  readonly auditId = signal("");
  readonly audit = signal<ReceiptAudit[]>([]);
  private request?: Subscription;

  constructor() {
    let previous = this.session();
    this.reload();
    effect(() => {
      const current = this.session();
      if (current === previous) return;
      previous = current;
      untracked(() => {
        this.request?.unsubscribe();
        this.receipts.set([]);
        this.available.set([]);
        this.handovers.set([]);
        this.selected.set([]);
        this.auditId.set("");
        this.audit.set([]);
        this.error.set("");
        this.busy.set(false);
        this.reload();
      });
    });
  }

  private session() {
    return JSON.stringify([this.auth.activeSessionId(), this.auth.token(), this.auth.userId(), this.role()]);
  }

  method(method: string) {
    return method === "CASH" ? "Tiền mặt" : "Chuyển khoản";
  }

  reload() {
    if (this.auth.activeSessionId() === null) return;
    if (this.personalReceipts()) {
      this.run(this.payment.myReceipts(), (rows) => this.receipts.set(rows));
    } else if (this.role() === "STAFF" || this.role() === "OWNER") {
      this.run(forkJoin({ available: this.payment.availableCash(), handovers: this.payment.handovers() }), (data) => {
        this.available.set(data.available);
        this.handovers.set(data.handovers);
        this.selected.set([]);
      });
    }
  }

  toggle(item: CashItem) {
    const selected = this.selected();
    if (selected.includes(item.receiptId)) {
      this.selected.set(selected.filter((id) => id !== item.receiptId));
      return;
    }
    const first = this.available().find((row) => row.receiptId === selected[0]);
    if (selected.length >= 50 || (first && first.propertyId !== item.propertyId)) {
      this.error.set("Chọn tối đa 50 phiếu cùng một khu trọ.");
      return;
    }
    this.error.set("");
    this.selected.set([...selected, item.receiptId]);
  }

  confirm(id: string) {
    if (this.auth.activeSessionId() === null || this.role() !== "CUSTOMER") return;
    this.run(this.payment.confirmCash(id), () => this.reload());
  }

  create() {
    if (this.auth.activeSessionId() === null || this.role() !== "STAFF") return;
    this.run(this.payment.createHandover(this.selected()), () => this.reload());
  }

  reconcile(id: string) {
    if (this.auth.activeSessionId() === null || this.role() !== "OWNER") return;
    this.run(this.payment.reconcileHandover(id), () => this.reload());
  }

  history(id: string) {
    if (this.auth.activeSessionId() === null || this.role() !== "OWNER") return;
    this.run(this.payment.receiptHistory(id), (rows) => {
      this.audit.set(rows);
      this.auditId.set(id);
    });
  }

  private run<T>(request: Observable<T>, next: (result: T) => void) {
    if (this.busy()) return;
    const session = this.session();
    this.busy.set(true);
    this.error.set("");
    this.request = request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result) => {
        if (this.session() !== session || this.auth.activeSessionId() === null) return;
        this.busy.set(false);
        next(result);
      },
      error: (error) => {
        if (this.session() !== session || this.auth.activeSessionId() === null) return;
        this.busy.set(false);
        this.error.set(error.status === 409
          ? "Phiếu hoặc yêu cầu đã đổi trạng thái. Tải lại và kiểm tra."
          : "Không thể hoàn tất yêu cầu. Kiểm tra quyền truy cập hoặc thử lại.");
      },
    });
  }
}
