import { Component, DestroyRef, computed, effect, inject, signal, untracked } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { ActivatedRoute, RouterLink } from "@angular/router";
import { forkJoin, Observable, Subscription, timeout } from "rxjs";
import { AuthService } from "../../core/auth/auth.service";
import { formatVnd } from "../../shared/vnd-money.directive";
import { auditLabel, cashHandoverLabel, paymentDate } from "./deposit-receipts.presentation";
import { CashHandover, CashItem, PaymentService, ReceiptAudit } from "./payment.service";

@Component({
  standalone: true,
  imports: [RouterLink],
  styleUrl: "./deposit-receipts.component.css",
  template: `
    <main class="payment-page">
      <header class="page-heading">
        <h1>Bàn giao tiền cọc</h1>
        <a routerLink="/payments/deposit-receipts">Quản lý phiếu thu</a>
      </header>
      <button type="button" (click)="reload()" [disabled]="busy()">Tải lại</button>
      @if (busy()) {
        <p role="status">Đang xử lý…</p>
      }
      @if (error()) {
        <p role="alert">{{ error() }}</p>
      }
      @if (message()) { <p role="status">{{ message() }}</p> }
      <label for="cash-search">Tìm mã phiếu hoặc mã bàn giao</label>
      <input id="cash-search" type="search" [value]="search()" (input)="search.set($any($event.target).value)" />
      <section class="panel">
        <h2>Tiền mặt chưa lập bàn giao</h2>
        <p>{{ available().length }} phiếu · {{ money(availableTotal()) }} đ trong phạm vi truy cập</p>
        @for (row of filteredAvailable(); track row.receiptId) {
          <p>
            @if (role() === "STAFF") {
              <input
                type="checkbox"
                [attr.aria-label]="'Chọn phiếu ' + row.receiptId"
                [checked]="selected().includes(row.receiptId)"
                [disabled]="busy()"
                (change)="toggle(row)"
              />
            }
            <a routerLink="/payments/deposit-receipts" [queryParams]="{ holdId: row.holdId }">
              {{ row.receiptCode || row.receiptId }}
            </a> · {{ money(row.amount) }} đ
            @if (role() === "OWNER") { · Người thu {{ row.staffId }} }
            @if (role() === "OWNER") {
              <button type="button" [disabled]="busy()" (click)="history(row.receiptId)">
                Lịch sử phiếu
              </button>
            }
          </p>
        } @empty {
          @if (!busy() && !error()) {
            <p>{{ search() ? "Không tìm thấy phiếu chưa bàn giao phù hợp." : "Không có khoản chờ lập bàn giao." }}</p>
          }
        }
        @if (role() === "STAFF") {
          @if (selected().length) { <p>Đã chọn {{ selected().length }} phiếu · {{ money(selectedTotal()) }} đ</p> }
          <button type="button" [disabled]="busy() || accessDenied() || outcomeUnknown() || !selected().length" (click)="create()">
            Gửi yêu cầu bàn giao
          </button>
        }
      </section>
      <section class="panel">
        <h2>Yêu cầu bàn giao</h2>
        <label for="cash-status">Trạng thái bàn giao</label>
        <select id="cash-status" [value]="handoverStatus()" (change)="handoverStatus.set($any($event.target).value)">
          <option value="">Tất cả</option>
          <option value="PENDING">Chờ đối soát</option>
          <option value="RECEIVED">Đã đối soát</option>
          <option value="REJECTED">Bàn giao bị từ chối</option>
        </select>
        @for (row of filteredHandovers(); track row.handover.id) {
          <article>
            <p>
              {{ money(row.handover.totalAmount) }} đ ·
              {{ handoverLabel(row.handover.status) }} · {{ date(row.handover.handedOverAt) }}
            </p>
            @if (role() === "OWNER") { <p>Người bàn giao {{ row.handover.staffId }}</p> }
            @if (row.handover.status === "PENDING") {
              <p>Chủ trọ đối chiếu số tiền thực nhận. Nếu có chênh lệch, giữ yêu cầu ở trạng thái chờ đối soát.</p>
            }
            @if (row.handover.status === "RECEIVED" && row.handover.reconciledAt) {
              <p>
                Người nhận {{ row.handover.ownerId }} ·
                {{ date(row.handover.reconciledAt) }}
              </p>
            }
            @if (canReconcile(row)) {
              <button type="button" [disabled]="busy() || outcomeUnknown()" (click)="reconcile(row.handover.id)">
                Xác nhận đã nhận đủ tiền
              </button>
            }
            <details [open]="!!search()">
              <summary>{{ row.items.length }} phiếu · Mã bàn giao {{ row.handover.id }}</summary>
              @for (item of row.items; track item.receiptId) {
                <p>
                  <a routerLink="/payments/deposit-receipts" [queryParams]="{ holdId: item.holdId }">
                    {{ item.receiptCode || item.receiptId }}
                  </a> · {{ money(item.amount) }} đ
                  @if (role() === "OWNER") {
                    <button type="button" [disabled]="busy()" (click)="history(item.receiptId)">Lịch sử phiếu</button>
                  }
                </p>
              }
            </details>
          </article>
        } @empty {
          @if (!busy() && !error()) {
            <p>{{ search() || handoverStatus() ? "Không tìm thấy yêu cầu bàn giao phù hợp." : "Chưa có yêu cầu bàn giao." }}</p>
          }
        }
      </section>
      @if (auditId()) {
        <section class="panel">
          <h2>Lịch sử phiếu {{ auditId() }}</h2>
          @for (event of audit(); track $index) {
            <p>
              <span [title]="event.reason">{{ eventLabel(event.reason) }}</span> · {{ event.changedBy }} ·
              {{ date(event.changedAt) }}
            </p>
          } @empty {
            <p>Chưa có sự kiện.</p>
          }
        </section>
      }
    </main>
  `,
})
export class CashReconciliationComponent {
  private readonly auth = inject(AuthService);
  readonly role = this.auth.role;
  private readonly payment = inject(PaymentService);
  private readonly destroyRef = inject(DestroyRef);
  readonly money = formatVnd;
  readonly date = paymentDate;
  readonly eventLabel = auditLabel;
  readonly handoverLabel = cashHandoverLabel;
  readonly busy = signal(false);
  readonly accessDenied = signal(false);
  private requestVersion = 0;
  readonly error = signal("");
  readonly available = signal<CashItem[]>([]);
  readonly handovers = signal<CashHandover[]>([]);
  readonly selected = signal<string[]>([]);
  readonly auditId = signal("");
  readonly audit = signal<ReceiptAudit[]>([]);
  private request?: Subscription;
  private readonly route = inject(ActivatedRoute);
  readonly search = signal(this.route.snapshot.queryParamMap.get("receiptId") ?? "");
  readonly handoverStatus = signal("");
  readonly message = signal("");
  readonly outcomeUnknown = signal(false);
  readonly availableTotal = computed(() => this.available().reduce((total, row) => total + row.amount, 0));
  readonly selectedTotal = computed(() => this.available()
    .filter((row) => this.selected().includes(row.receiptId))
    .reduce((total, row) => total + row.amount, 0));
  readonly filteredAvailable = computed(() => this.available().filter((item) => this.matchesReceipt(item)));
  readonly filteredHandovers = computed(() => {
    const query = this.search().trim().toLowerCase();
    return this.handovers().filter((row) =>
      (!this.handoverStatus() || row.handover.status === this.handoverStatus()) &&
      (!query || row.handover.id.toLowerCase().includes(query) || row.items.some((item) => this.matchesReceipt(item))),
    );
  });

  private matchesReceipt(item: CashItem): boolean {
    const query = this.search().trim().toLowerCase();
    return !query || (item.receiptCode ?? "").toLowerCase().includes(query) || item.receiptId.toLowerCase().includes(query);
  }

  canReconcile(row: CashHandover): boolean {
    return this.role() === "OWNER" && row.handover.status === "PENDING" &&
      row.handover.staffId !== this.auth.userId();
  }

  constructor() {
    let previous = this.session();
    this.reload();
    effect(() => {
      const current = this.session();
      if (current === previous) return;
      previous = current;
      untracked(() => {
        ++this.requestVersion;
        this.request?.unsubscribe();
        this.clearFinancialData();
        this.accessDenied.set(false);
        this.error.set("");
        this.message.set("");
        this.outcomeUnknown.set(false);
        this.busy.set(false);
        this.reload();
      });
    });
  }

  private clearFinancialData(): void {
    this.available.set([]);
    this.handovers.set([]);
    this.selected.set([]);
    this.auditId.set("");
    this.audit.set([]);
  }

  private session() {
    return JSON.stringify([this.auth.activeSessionId(), this.auth.token(), this.auth.userId(), this.role()]);
  }

  reload() {
    if (this.auth.activeSessionId() === null) return;
    if (this.role() === "STAFF" || this.role() === "OWNER") {
      this.run(
        forkJoin({ available: this.payment.availableCash(), handovers: this.payment.handovers() }),
        (data) => {
          this.accessDenied.set(false);
          if (this.outcomeUnknown()) {
            this.message.set("Đã tải lại danh sách. Đối chiếu trạng thái phiếu trước khi thực hiện lại.");
          }
          this.outcomeUnknown.set(false);
          this.available.set(data.available);
          this.handovers.set(data.handovers);
          this.selected.set([]);
        },
      );
    }
  }

  toggle(item: CashItem) {
    if (this.busy() || this.accessDenied() || this.role() !== "STAFF") return;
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

  create() {
    if (this.auth.activeSessionId() === null || this.accessDenied() || this.outcomeUnknown() ||
        !this.selected().length || this.role() !== "STAFF") return;
    this.run(this.payment.createHandover(this.selected()), () => {
      this.message.set("Đã gửi yêu cầu bàn giao. Chủ trọ cần đối chiếu tiền mặt thực nhận.");
      this.reload();
    }, true);
  }

  reconcile(id: string) {
    const row = this.handovers().find((item) => item.handover.id === id);
    if (this.auth.activeSessionId() === null || this.accessDenied() || this.outcomeUnknown() ||
        this.busy() || !row || !this.canReconcile(row)) return;
    if (!window.confirm("Xác nhận đã nhận đủ " + this.money(row.handover.totalAmount) + " đ tiền mặt?")) return;
    this.run(this.payment.reconcileHandover(id), () => {
      this.message.set("Đã xác nhận nhận đủ tiền mặt.");
      this.reload();
    }, true);
  }

  history(id: string) {
    if (this.auth.activeSessionId() === null || this.accessDenied() || this.role() !== "OWNER") return;
    this.run(this.payment.receiptHistory(id), (rows) => {
      this.audit.set(rows);
      this.auditId.set(id);
    });
  }

  private run<T>(request: Observable<T>, next: (result: T) => void, writing = false) {
    if (this.busy()) return;
    const session = this.session();
    const version = ++this.requestVersion;
    const current = () => version === this.requestVersion && session === this.session() && this.auth.activeSessionId() !== null;
    this.busy.set(true);
    this.error.set("");
    if (writing) this.message.set("");
    this.request = request.pipe(timeout(20_000), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result) => {
        if (!current()) return;
        this.busy.set(false);
        next(result);
      },
      error: (error) => {
        if (!current()) return;
        if (error.status === 401 || error.status === 403) {
          ++this.requestVersion;
          this.clearFinancialData();
          this.accessDenied.set(true);
        }
        this.busy.set(false);
        if (writing && (error.status === 0 || error.status === 408 || error.status === 409 ||
            error.status >= 500 || error.name === "TimeoutError")) {
          this.selected.set([]);
          this.outcomeUnknown.set(true);
          this.message.set("Chưa xác nhận được kết quả. Cần tải lại danh sách để đối chiếu.");
          this.reload();
          return;
        }
        this.error.set(
          error.status === 409
            ? "Phiếu hoặc yêu cầu đã đổi trạng thái. Tải lại và kiểm tra."
            : "Không thể hoàn tất yêu cầu. Kiểm tra quyền truy cập hoặc thử lại.",
        );
      },
    });
  }
}
