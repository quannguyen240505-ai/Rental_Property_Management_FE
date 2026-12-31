import { DatePipe, DecimalPipe } from "@angular/common";
import { HttpErrorResponse } from "@angular/common/http";
import { Component, DestroyRef, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, inject, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormsModule } from "@angular/forms";
import { Observable, Subscription, catchError, finalize, forkJoin, of, throwError } from "rxjs";
import { PendingMoneyRequest } from "../../shared/pending-money-request";
import { formatVnd } from "../../shared/vnd-money.directive";
import { BillingService } from "./billing.service";
import { CollectionVerificationResult, Invoice, InvoiceCashHandover, PaymentCollection } from "./billing.models";

type Role = "OWNER" | "STAFF";
type CollectionBody = { amount: number; paymentMethod: "CASH" | "BANK_TRANSFER"; reference: string; approvalId?: string };

@Component({
  selector: "app-invoice-collections",
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule],
  template: `
    <section class="collections" aria-labelledby="collection-heading">
      <h3 id="collection-heading">Khoản thu tại chỗ và bàn giao tiền mặt</h3>
      <p class="notice">Khoản thu STAFF ghi nhận chỉ là bằng chứng tiền đã nhận; thao tác này không giảm công nợ. Công nợ chỉ thay đổi sau khi OWNER xác minh và Billing áp dụng ledger.</p>
      @if (!actorId) { <p role="alert">Phiên đăng nhập thiếu danh tính người dùng. Hãy đăng nhập lại trước khi thao tác tài chính.</p> }
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
      @if (message()) { <p class="success" role="status">{{ message() }}</p> }
      @if (busy()) { <p role="status" aria-live="polite">Đang xử lý…</p> }

      @if (isStaff()) {
        <form (ngSubmit)="record()" aria-label="Ghi nhận khoản tiền STAFF đã thực nhận">
          <label>Số tiền thực nhận (₫)
            <input name="amount" type="number" inputmode="numeric" min="1" step="1" required
              [(ngModel)]="amount" [disabled]="busy() || hasPendingCollection() || !actorId" />
          </label>
          <label>Phương thức
            <select name="method" required [(ngModel)]="paymentMethod"
              [disabled]="busy() || hasPendingCollection() || !actorId">
              <option value="CASH">Tiền mặt</option><option value="BANK_TRANSFER">Chuyển khoản</option>
            </select>
          </label>
          <label>Reference / mã chứng từ
            <input name="reference" maxlength="100" required [(ngModel)]="reference"
              [disabled]="busy() || hasPendingCollection() || !actorId" />
          </label>
          <label>Approval ID (nếu đã được OWNER phê duyệt)
            <input name="approvalId" maxlength="36" [(ngModel)]="approvalId"
              [disabled]="busy() || hasPendingCollection() || !actorId" />
          </label>
          @if (hasPendingCollection()) {
            <p class="notice" role="status">Kết quả lần gửi trước chưa xác định. Nội dung và idempotency key được giữ nguyên; hãy gửi lại đúng yêu cầu này.</p>
          }
          <button type="submit" [disabled]="busy() || !validCollection() || !actorId">
            {{ hasPendingCollection() ? "Gửi lại yêu cầu đã lưu" : "Ghi nhận tiền đã thực nhận" }}
          </button>
        </form>
        <div class="toolbar"><button type="button" [disabled]="loading() || busy()" (click)="reloadStaff()">Tải lại collection của tôi</button></div>
        @if (loading()) { <p role="status">Đang tải collection…</p> }
        @if (!loading() && staffCollections().length === 0 && !error()) { <p>Hóa đơn chưa có collection của bạn.</p> }
      }

      @if (isOwner()) {
        <div class="toolbar"><button type="button" [disabled]="loading() || busy()" (click)="reloadOwner()">Tải lại collection</button></div>
        @if (loading()) { <p role="status">Đang tải collection…</p> }
        @if (!loading() && collections().length === 0 && !error()) { <p>Hóa đơn chưa có collection.</p> }
      }

      @for (row of visibleCollections(); track row.id) {
        <article class="receipt" [attr.aria-labelledby]="'receipt-' + row.id">
          <header><h4 [id]="'receipt-' + row.id">{{ money(row.amount) }} ₫ · {{ row.paymentMethod === "CASH" ? "Tiền mặt" : "Chuyển khoản" }}</h4>
            <span class="pill">Xác minh: {{ collectionLabel(row.status) }}</span></header>
          <dl>
            <dt>Collection</dt><dd>Đã lưu bằng chứng thực nhận</dd>
            <dt>Verification status</dt><dd>{{ collectionLabel(row.status) }}</dd>
            <dt>Người thu (Auth UUID)</dt><dd>{{ row.staffUserId }}</dd>
            <dt>Reference</dt><dd>{{ row.reference }}</dd>
            <dt>Billing ghi nhận lúc</dt><dd>{{ row.recordedAt | date:"dd/MM/yyyy HH:mm:ss":"UTC" }} UTC</dd>
            @if (row.approvalId) { <dt>Approval ID</dt><dd>{{ row.approvalId }}</dd> }
            <dt>Trạng thái hóa đơn</dt><dd>{{ invoiceStatus() }}</dd>
            @if (row.discrepancyCode) { <dt>Sai lệch lúc ghi nhận</dt><dd>{{ discrepancyLabel(row.discrepancyCode) }}</dd> }
            @if (row.verificationDiscrepancyCode) { <dt>Kết quả xác minh</dt><dd>{{ discrepancyLabel(row.verificationDiscrepancyCode) }}</dd> }
            @if (row.verifiedAt) { <dt>OWNER xác minh lúc</dt><dd>{{ row.verifiedAt | date:"dd/MM/yyyy HH:mm:ss":"UTC" }} UTC</dd> }
            @if (row.paymentApplicationId) { <dt>Ledger application</dt><dd>{{ row.paymentApplicationId }}</dd> }
          </dl>

          @if (isOwner() && row.status === "PENDING_OWNER_VERIFICATION") {
            <button type="button" [disabled]="busy() || !actorId" (click)="verify(row)">Xác minh collection</button>
          }
          @if (row.status === "RECONCILIATION_REQUIRED") {
            <p class="notice">
              <strong>Cần đối soát</strong> @if (isOwner()) { <code>RECONCILIATION_REQUIRED</code> }
              · {{ discrepancyLabel(row.verificationDiscrepancyCode ?? row.discrepancyCode ?? "UNKNOWN") }}.
              Khoản thu chưa được áp dụng vào hóa đơn. Công nợ và phê duyệt chưa thay đổi.
            </p>
          }
          @if (row.status === "APPLIED") {
            <p class="success">Ledger đã áp dụng {{ row.paymentApplicationId }}. Trạng thái hóa đơn được tải lại từ Billing.</p>
          }

          <section class="handover" aria-label="Trạng thái bàn giao tiền mặt">
            <h5>Bàn giao tiền mặt</h5>
            @if (row.paymentMethod !== "CASH") { <p>Collection chuyển khoản không có quy trình bàn giao tiền mặt.</p> }
            @else if (handoverLoading()[row.id]) { <p role="status">Đang tải trạng thái bàn giao…</p> }
            @else if (handovers()[row.id]; as handover) {
              <p>Trạng thái bàn giao: <strong>{{ handoverLabel(handover.status) }}</strong></p>
              <p>Reference bàn giao: {{ handover.reference }} · {{ handover.amount | number }} ₫</p>
              <p>STAFF bàn giao {{ handover.staffUserId }} lúc {{ handover.handedOverAt | date:"dd/MM/yyyy HH:mm:ss":"UTC" }} UTC</p>
              @if (handover.confirmedAt) { <p>OWNER {{ handover.confirmedBy }} xác nhận lúc {{ handover.confirmedAt | date:"dd/MM/yyyy HH:mm:ss":"UTC" }} UTC</p> }
              @if (isOwner() && handover.status === "PENDING_OWNER_CONFIRMATION") {
                <button type="button" [disabled]="busy() || !actorId" (click)="confirmHandover(row, handover)">Xác nhận đã nhận tiền</button>
              }
            } @else if (isStaff() && row.paymentMethod === "CASH") {
              <label>Reference bàn giao
                <input [name]="'handover-reference-' + row.id" maxlength="100"
                  [value]="handoverReference(row)" [disabled]="busy() || !actorId || handoverRequestPending(row)"
                  (input)="setHandoverReference(row.id, $any($event.target).value)" />
              </label>
              <button type="button" [disabled]="busy() || !validHandover(row) || !actorId"
                (click)="requestHandover(row)">Yêu cầu bàn giao toàn bộ collection</button>
            } @else if (isOwner()) { <p>Chưa có chứng từ bàn giao.</p> }
          </section>
        </article>
      }
    </section>
  `,
  styles: [`
    :host { display:block; color:#172b39; }
    .collections { margin-block:1.25rem; padding:1rem; border:1px solid #dce5e7; border-radius:12px; background:#fff; }
    form { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr)); gap:12px; align-items:end; }
    label { display:grid; gap:6px; min-width:0; font-size:.9rem; font-weight:600; }
    input,select,button { width:100%; min-height:44px; padding:10px 12px; border:1px solid #b8c9ce; border-radius:7px; background:#fff; color:#234a52; font:inherit; box-sizing:border-box; }
    button { cursor:pointer; font-weight:650; }
    button:disabled { opacity:.5; cursor:not-allowed; }
    .receipt { margin-block:14px; padding:14px; border:1px solid #dce5e7; border-radius:10px; overflow-wrap:anywhere; }
    .receipt header,.toolbar { display:flex; gap:10px; justify-content:space-between; align-items:center; flex-wrap:wrap; }
    h4 { margin:0; font-size:1rem; }
    h5 { margin:14px 0 8px; }
    dl { display:grid; grid-template-columns:minmax(130px, .7fr) minmax(0,1.3fr); gap:6px 12px; }
    dt { color:#526370; } dd { margin:0; min-width:0; overflow-wrap:anywhere; }
    .pill { display:inline-block; padding:4px 9px; border-radius:999px; background:#eef5f4; color:#176b60; font-size:.82rem; font-weight:700; }
    .handover { margin-top:14px; padding-top:8px; border-top:1px solid #e2eaec; }
    .notice { color:#72511a; background:#fff8e7; padding:10px; border-radius:7px; }
    .muted { color:#526370; font-size:.9rem; }
    .error { color:#9b251f; background:#fff1f0; padding:10px; border-radius:7px; }
    .success { color:#17633e; background:#e8f6ef; padding:10px; border-radius:7px; }
    @media(max-width:480px) { .collections { padding:12px; } dl { grid-template-columns:1fr; gap:2px; } dd { margin-bottom:8px; } }
  `],
})
export class InvoiceCollectionsComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) invoice!: Invoice;
  @Input({ required: true }) role: Role | null = null;
  @Input({ required: true }) actorId: string | null = null;
  @Output() invoiceRefreshed = new EventEmitter<Invoice>();

  readonly collections = signal<PaymentCollection[]>([]);
  readonly staffCollections = signal<PaymentCollection[]>([]);
  readonly handovers = signal<Record<string, InvoiceCashHandover | null>>({});
  readonly handoverLoading = signal<Record<string, boolean>>({});
  readonly handoverReferences = signal<Record<string, string>>({});
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal("");
  readonly message = signal("");
  readonly money = formatVnd;
  amount: number | null = null;
  paymentMethod: CollectionBody["paymentMethod"] = "CASH";
  reference = "";
  approvalId = "";
  private operation?: Subscription;
  private read?: Subscription;
  private generation = 0;
  private readonly keys = new Map<string, PendingMoneyRequest<object>>();
  private readonly api = inject(BillingService);
  private readonly destroyRef = inject(DestroyRef);

  ngOnChanges(changes: SimpleChanges) {
    if (!changes["invoice"] && !changes["actorId"] && !changes["role"]) return;
    const contextChanged = !!changes["actorId"] || !!changes["role"] ||
      changes["invoice"]?.previousValue?.id !== this.invoice?.id;
    if (contextChanged) {
      this.generation++;
      this.operation?.unsubscribe();
      this.read?.unsubscribe();
      this.keys.clear();
      this.collections.set([]);
      this.staffCollections.set([]);
      this.handovers.set({});
      this.handoverLoading.set({});
      this.handoverReferences.set({});
      this.loading.set(false);
      this.busy.set(false);
      this.error.set("");
      this.message.set("");
      this.amount = null;
      this.reference = "";
      this.approvalId = "";
      this.paymentMethod = "CASH";
      const pending = this.pending<CollectionBody>("collection").pending();
      if (pending) {
        this.amount = pending.amount;
        this.paymentMethod = pending.paymentMethod;
        this.reference = pending.reference;
        this.approvalId = pending.approvalId ?? "";
      }
    }
    if (this.isOwner()) this.reloadOwner();
    else if (this.isStaff()) this.reloadStaff();
  }

  ngOnDestroy() {
    this.generation++;
    this.operation?.unsubscribe();
    this.read?.unsubscribe();
  }

  isOwner() { return this.role === "OWNER"; }
  isStaff() { return this.role === "STAFF"; }
  visibleCollections() { return this.isOwner() ? this.collections() : this.staffCollections(); }
  hasPendingCollection() { return !!this.pending<CollectionBody>("collection").pending(); }

  validCollection() {
    if (this.hasPendingCollection()) return true;
    const approval = this.approvalId.trim();
    return Number.isSafeInteger(this.amount) && (this.amount ?? 0) > 0 &&
      !!this.reference.trim() && this.reference.trim().length <= 100 &&
      (!approval || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(approval));
  }

  record() {
    if (!this.isStaff() || !this.actorId || this.busy() || !this.validCollection()) return;
    const pending = this.pending<CollectionBody>("collection");
    let request;
    try {
      request = pending.prepare({
        amount: this.amount!, paymentMethod: this.paymentMethod, reference: this.reference.trim(),
        ...(this.approvalId.trim() ? { approvalId: this.approvalId.trim() } : {}),
      });
    } catch (failure) { this.error.set(failure instanceof Error ? failure.message : "Không tạo được yêu cầu thu."); return; }
    this.run(this.api.recordStaffCollection(this.invoice.id, request), "collection", result => {
      pending.complete();
      this.amount = null; this.reference = ""; this.approvalId = ""; this.paymentMethod = "CASH";
      this.message.set("Đã lưu bằng chứng khoản thu. Công nợ chưa thay đổi cho đến khi OWNER xác minh và áp dụng ledger.");
      this.refreshInvoice(result.invoiceId);
      this.reloadStaff();
    });
  }

  reloadOwner() {
    if (!this.isOwner() || !this.actorId || this.loading()) return;
    const id = this.invoice.id;
    const generation = this.generation;
    this.loading.set(true); this.error.set("");
    this.read?.unsubscribe();
    this.read = this.api.paymentCollections(id).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => {
      if (generation === this.generation) this.loading.set(false);
    })).subscribe({
      next: rows => {
        if (generation !== this.generation || id !== this.invoice.id) return;
        this.collections.set(rows);
        rows.forEach(row => this.loadHandover(row, generation));
      },
      error: e => { if (generation === this.generation) this.error.set(this.apiError(e, "history")); },
    });
  }

  reloadStaff() {
    if (!this.isStaff() || !this.actorId) return;
    const id = this.invoice.id;
    const generation = this.generation;
    this.loading.set(true); this.error.set("");
    this.read?.unsubscribe();
    this.read = this.api.paymentCollections(id).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => {
      if (generation === this.generation) this.loading.set(false);
    })).subscribe({
      next: rows => {
        if (generation !== this.generation || id !== this.invoice.id) return;
        this.staffCollections.set(rows);
        this.handovers.set({});
        this.handoverLoading.set({});
        rows.forEach(row => this.loadHandover(row, generation));
      },
      error: e => { if (generation === this.generation) this.error.set(this.apiError(e, "history")); },
    });
  }

  verify(row: PaymentCollection) {
    if (!this.isOwner() || !this.actorId || row.status !== "PENDING_OWNER_VERIFICATION" || this.busy()) return;
    if (!window.confirm(`Xác minh collection ${this.money(row.amount)} ₫? Billing sẽ chỉ áp dụng ledger nếu đủ điều kiện.`)) return;
    const pending = this.pending<{ }>(`verification:${row.id}`);
    let request;
    try { request = pending.prepare({}); }
    catch (failure) { this.error.set(failure instanceof Error ? failure.message : "Không tạo được khóa xác minh."); return; }
    this.run(this.api.verifyCollection(this.invoice.id, row.id, request.idempotencyKey), "verification", result => {
      pending.complete();
      this.message.set(this.verificationMessage(result));
      this.refreshAuthoritative(this.invoice.id);
    });
  }

  requestHandover(row: PaymentCollection) {
    if (!this.isStaff() || !this.actorId || row.paymentMethod !== "CASH" || this.busy() || !this.validHandover(row)) return;
    const keyName = `handover-request:${row.id}`;
    const pending = this.pending<{ reference: string }>(keyName);
    let request;
    try { request = pending.prepare({ reference: (pending.pending()?.reference ?? this.handoverReferences()[row.id]).trim() }); }
    catch (failure) { this.error.set(failure instanceof Error ? failure.message : "Không tạo được yêu cầu bàn giao."); return; }
    this.run(this.api.requestCashHandover(this.invoice.id, row.id, request.reference, request.idempotencyKey), "handover", result => {
      pending.complete();
      this.setHandover(row.id, result);
      this.loadHandover(row, this.generation);
      this.message.set("Đã lưu yêu cầu bàn giao; trạng thái này không xác nhận thanh toán hóa đơn.");
    });
  }

  validHandover(row: PaymentCollection) {
    const saved = this.pending<{ reference: string }>(`handover-request:${row.id}`).pending();
    return !!saved || (!!this.handoverReferences()[row.id]?.trim() &&
      this.handoverReferences()[row.id].trim().length <= 100 && !this.handovers()[row.id]);
  }

  handoverReference(row: PaymentCollection) {
    return this.pending<{ reference: string }>(`handover-request:${row.id}`).pending()?.reference ??
      this.handoverReferences()[row.id] ?? "";
  }

  handoverRequestPending(row: PaymentCollection) {
    return !!this.pending<{ reference: string }>(`handover-request:${row.id}`).pending();
  }

  confirmHandover(row: PaymentCollection, handover: InvoiceCashHandover) {
    if (!this.isOwner() || !this.actorId || handover.status !== "PENDING_OWNER_CONFIRMATION" || this.busy()) return;
    if (!window.confirm(`Xác nhận đã nhận bàn giao ${this.money(handover.amount)} ₫ từ STAFF? Việc này không thay đổi công nợ.`)) return;
    const pending = this.pending<{}>(`handover-confirm:${row.id}`);
    let request;
    try { request = pending.prepare({}); }
    catch (failure) { this.error.set(failure instanceof Error ? failure.message : "Không tạo được khóa xác nhận."); return; }
    this.run(this.api.confirmCashHandover(this.invoice.id, row.id, request.idempotencyKey), "handover", result => {
      pending.complete(); this.setHandover(row.id, result); this.loadHandover(row, this.generation);
      this.message.set("Đã xác nhận bàn giao tiền mặt. Hóa đơn vẫn giữ trạng thái thanh toán do Billing quyết định riêng.");
    });
  }

  setHandoverReference(collectionId: string, value: string) {
    this.handoverReferences.update(current => ({ ...current, [collectionId]: value }));
  }

  collectionLabel(status: PaymentCollection["status"]) {
    return status === "PENDING_OWNER_VERIFICATION" ? "Chờ OWNER xác minh" :
      status === "APPLIED" ? "Đã áp dụng ledger" : "Cần đối soát";
  }
  handoverLabel(status: InvoiceCashHandover["status"]) {
    return status === "CONFIRMED" ? "OWNER đã xác nhận bàn giao" : "Chờ OWNER xác nhận bàn giao";
  }
  invoiceStatus() {
    const labels: Record<string, string> = { ISSUED: "Đã phát hành", PARTIALLY_PAID: "Đã thanh toán một phần", PAID: "Đã thanh toán", OVERDUE: "Quá hạn", DRAFT: "Nháp", CANCELLED: "Đã hủy" };
    return labels[this.invoice.status] ?? this.invoice.status;
  }
  discrepancyLabel(code: string) {
    const labels: Record<string, string> = {
      ONLINE_RESERVATION_ACTIVE: "Đang có giao dịch online giữ khoản tiền này",
      ACTUAL_RECEIPT_TIME_UNPROVEN: "Chưa có bằng chứng xác minh thời điểm thực nhận",
      PARTIAL_PAYMENT_APPROVAL_REQUIRED: "Khoản thu từng phần chưa có approval phù hợp",
      PARTIAL_PAYMENT_APPROVAL_NOT_APPLICABLE: "Approval không áp dụng cho khoản thu này",
      INVOICE_ALREADY_SETTLED: "Hóa đơn đã tất toán trước khi xác minh",
      PAYMENT_EXCEEDS_OUTSTANDING_AMOUNT: "Số thu vượt dư nợ tại thời điểm xác minh",
      PAYMENT_REFERENCE_ALREADY_RECORDED: "Reference đã được ghi nhận trước đó",
    };
    return labels[code] ?? code;
  }

  private verificationMessage(result: CollectionVerificationResult) {
    if (result.status === "APPLIED") return `Đã áp dụng ledger ${result.paymentApplicationId ?? ""}. Đang tải lại công nợ từ Billing.`;
    return `Cần đối soát: ${this.discrepancyLabel(result.discrepancyCode ?? "UNKNOWN")}. Chưa áp dụng ledger và chưa tiêu thụ approval.`;
  }

  private refreshInvoice(id: string) {
    const generation = this.generation;
    this.api.invoice(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: invoice => { if (generation === this.generation && invoice.id === this.invoice.id) this.invoiceRefreshed.emit(invoice); },
      error: e => { if (generation === this.generation) this.error.set(this.apiError(e, "read")); },
    });
  }

  private refreshAuthoritative(id: string) {
    const generation = this.generation;
    forkJoin({ invoice: this.api.invoice(id), rows: this.api.paymentCollections(id) })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: result => {
          if (generation !== this.generation || id !== this.invoice.id) return;
          this.invoiceRefreshed.emit(result.invoice);
          this.collections.set(result.rows);
          result.rows.forEach(row => this.loadHandover(row, generation));
        },
        error: e => { if (generation === this.generation) this.error.set(this.apiError(e, "refresh")); },
      });
  }

  private loadHandover(row: PaymentCollection, generation = this.generation) {
    if (row.paymentMethod !== "CASH" || !this.actorId || this.handoverLoading()[row.id]) return;
    this.handoverLoading.update(current => ({ ...current, [row.id]: true }));
    this.api.cashHandover(this.invoice.id, row.id).pipe(
      catchError(error => error.status === 404 ? of(null) : throwError(() => error)),
      finalize(() => { if (generation === this.generation) this.handoverLoading.update(current => ({ ...current, [row.id]: false })); }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: handover => { if (generation === this.generation) this.setHandover(row.id, handover); },
      error: e => { if (generation === this.generation) this.error.set(this.apiError(e, "handover-read")); },
    });
  }

  private setHandover(id: string, handover: InvoiceCashHandover | null) {
    this.handovers.update(current => ({ ...current, [id]: handover }));
  }

  private pending<T extends object>(operation: string) {
    const scope = `billing:${this.role ?? "unknown"}:${this.actorId ?? "no-user"}:${this.invoice?.id ?? "no-invoice"}:${operation}`;
    if (!this.keys.has(scope)) this.keys.set(scope, new PendingMoneyRequest<T>(scope));
    return this.keys.get(scope)! as PendingMoneyRequest<T>;
  }

  private run<T>(source: Observable<T>, operation: "collection" | "verification" | "handover", next: (value: T) => void) {
    if (this.busy() || !this.actorId) return;
    const generation = this.generation;
    const invoiceId = this.invoice.id;
    this.error.set(""); this.message.set(""); this.busy.set(true);
    this.operation?.unsubscribe();
    this.operation = source.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => {
      if (generation === this.generation) this.busy.set(false);
    })).subscribe({
      next: value => { if (generation === this.generation && invoiceId === this.invoice.id) next(value); },
      error: (e: HttpErrorResponse) => {
        if (generation !== this.generation || invoiceId !== this.invoice.id) return;
        if (e.status === 400) {
          const key = operation === "collection" ? "collection" : null;
          if (key) this.pending(key).complete();
        }
        this.error.set(this.apiError(e, operation));
        if (e.status === 409 && this.isOwner()) this.reloadOwner();
      },
    });
  }

  private apiError(e: HttpErrorResponse, context: string) {
    if (e.status === 0) return "Không kết nối được Billing. Yêu cầu và idempotency key được giữ để gửi lại an toàn.";
    if (e.status === 400) return "Dữ liệu không hợp lệ. Kiểm tra số tiền, reference, approval ID và yêu cầu.";
    if (e.status === 401) return "Phiên đăng nhập hết hạn hoặc không hợp lệ. Đăng nhập lại rồi tải dữ liệu authoritative.";
    if (e.status === 403) return "Không có quyền hoặc STAFF không còn được phân công property này.";
    if (e.status === 404) return context === "handover-read" ? "Chưa có handover cho collection này." : "Không tìm thấy hóa đơn hoặc collection.";
    if (e.status === 409) return "Dữ liệu đã đổi hoặc idempotency key xung đột. Tải lại trạng thái authoritative trước khi quyết định tiếp.";
    if (e.status === 503) return "Billing/Auth tạm thời không khả dụng. Giữ nguyên yêu cầu và idempotency key để thử lại.";
    return `Không hoàn tất được thao tác (HTTP ${e.status}). Tải lại trạng thái trước khi gửi yêu cầu khác.`;
  }
}
