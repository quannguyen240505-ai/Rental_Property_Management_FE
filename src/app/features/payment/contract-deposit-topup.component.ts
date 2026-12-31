import { PendingMoneyRequest } from "../../shared/pending-money-request";
import { CommonModule } from "@angular/common";
import {
  Component,
  computed,
  DestroyRef,
  EventEmitter,
  Input,
  OnChanges,
  SimpleChanges,
  Output,
  inject,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { finalize } from "rxjs";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { PaymentService, ContractDepositTopup } from "./payment.service";
import { RentalService } from "../rental/rental.service";
import { AppliedDepositReceipt, DepositSummary } from "../rental/rental.model";
import { VndMoneyDirective, formatVnd } from "../../shared/vnd-money.directive";

@Component({
  selector: "app-contract-deposit-topup",
  standalone: true,
  imports: [CommonModule, FormsModule, VndMoneyDirective],
  templateUrl: "./contract-deposit-topup.component.html",
  styleUrls: ["../rental/contract-detail/contract-deposit-controls.css", "./contract-deposit-topup.component.css"],
})
export class ContractDepositTopupComponent implements OnChanges {
  @Input({ required: true }) contractId = "";
  @Input() editable = true;
  @Input() locked = false;
  @Input() remaining: number | null = null;
  @Input() appliedReceipts: readonly AppliedDepositReceipt[] = [];
  @Output() depositApplied = new EventEmitter<DepositSummary>();
  @Output() depositRefreshRequested = new EventEmitter<void>();
  private payment = inject(PaymentService);
  private rental = inject(RentalService);
  private destroyRef = inject(DestroyRef);
  readonly receipts = signal<ContractDepositTopup[]>([]);
  isApplied(receipt: ContractDepositTopup): boolean {
    return this.appliedReceipts.some((entry) => entry.receiptId === receipt.id);
  }

  appliedTopups(): readonly AppliedDepositReceipt[] {
    return this.appliedReceipts.filter((entry) => entry.sourceType === "TOPUP");
  }

  paymentMethodFor(receiptId: string | null): string {
    const receipt = this.receipts().find((row) => row.id === receiptId);
    if (!receipt) return "—";
    return receipt.paymentMethod === "CASH" ? "Tiền mặt" : "Chuyển khoản";
  }

  canApply(receipt: ContractDepositTopup): boolean {
    return this.editable && !this.locked && !this.busy() && !this.loading() &&
      receipt.contractId === this.contractId && receipt.status === "OWNER_VERIFIED" &&
      Number.isSafeInteger(receipt.amount) && receipt.amount > 0 &&
      !this.isApplied(receipt) && (this.remaining === null || receipt.amount <= this.remaining);
  }
  awaitingCustomer(receipt: ContractDepositTopup): boolean {
    return receipt.status === "REPORTED" && receipt.paymentMethod === "CASH" && !receipt.customerConfirmedAt;
  }
  private readonly receiptsLoaded = signal(false);
  readonly verifiedAmount = computed(() => this.receiptsLoaded()
    ? this.receipts().reduce((sum, receipt) => sum + (receipt.status === "OWNER_VERIFIED" ? receipt.amount : 0), 0)
    : null);
  readonly busy = signal(false);
  readonly loading = signal(false);
  readonly error = signal("");
  readonly message = signal("");
  readonly money = formatVnd;
  amount: number | null = null;
  paymentMethod: "CASH" | "BANK_TRANSFER" = "CASH";
  evidenceUrl = "";
  private retry: PendingMoneyRequest<{
    amount: number;
    paymentMethod: "CASH" | "BANK_TRANSFER";
    evidenceUrl: string | null;
  }> | null = null;

  ngOnChanges(changes: SimpleChanges) {
    if (!changes["contractId"]) return;
    this.receiptsLoaded.set(false);
    this.retry = new PendingMoneyRequest("contract-topup:" + this.contractId);
    const pending = this.retry.pending();
    if (pending) {
      this.amount = pending.amount;
      this.paymentMethod = pending.paymentMethod;
      this.evidenceUrl = pending.evidenceUrl || "";
    }

    this.load();
  }
  validAmount() {
    return (
      this.amount != null &&
      Number.isSafeInteger(this.amount) &&
      this.amount > 0
    );
  }
  load() {
    if (!this.contractId || this.busy() || this.loading()) return;
    this.loading.set(true);
    this.receiptsLoaded.set(false);
    this.error.set("");
    this.payment
      .topups(this.contractId)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (rows) => {
          this.receipts.set(rows);
          this.receiptsLoaded.set(true);
          const pending = this.retry?.pending();
          if (
            pending &&
            rows.some((r) => r.idempotencyKey === pending.idempotencyKey)
          ) {
            this.retry!.complete();
            this.amount = null;
            this.message.set(
              "Đã tìm thấy phiếu của yêu cầu trước. Không cần thu lại.",
            );
          }
        },
        error: (e) => this.error.set(this.reason(e)),
      });
  }
  collect() {
    if (!this.editable || this.locked || this.remaining === 0 || !this.validAmount() || this.busy() || this.loading()) return;
    if (
      !window.confirm(
        `Bạn đã thực nhận ${this.money(this.amount!)} đ tiền cọc bổ sung cho hợp đồng này?`,
      )
    )
      return;
    let payload;
    this.retry ??= new PendingMoneyRequest("contract-topup:" + this.contractId);
    try {
      payload = this.retry.prepare({
        amount: this.amount!,
        paymentMethod: this.paymentMethod,
        evidenceUrl: this.evidenceUrl.trim() || null,
      });
    } catch (e) {
      this.error.set(
        e instanceof Error ? e.message : "Không lưu được khóa gửi lại.",
      );
      return;
    }
    this.busy.set(true);
    this.error.set("");
    this.message.set("");
    this.payment
      .collectTopup(this.contractId, payload)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (r) => {
          this.receipts.update((rows) => [
            ...rows.filter((x) => x.id !== r.id),
            r,
          ]);
          this.retry!.complete();
          this.amount = null;
          this.message.set(
            this.awaitingCustomer(r)
              ? "Đã ghi nhận. Khách cần xác nhận giao tiền mặt trong mục Biên nhận tiền cọc."
              : "Đã ghi nhận. Xác minh tiền thực nhận rồi áp dụng phiếu vào hợp đồng.",
          );
        },
        error: (e) => this.error.set(this.reason(e)),
      });
  }
  verify(r: ContractDepositTopup) {
    if (
      !this.editable || this.locked || r.contractId !== this.contractId || r.status !== "REPORTED" || this.awaitingCustomer(r) ||
      this.busy() || this.loading() ||
      !window.confirm(
        `Xác minh đã nhận đủ ${this.money(r.amount)} đ của khoản thu này?`,
      )
    )
      return;
    this.busy.set(true);
    this.error.set("");
    this.message.set("");
    this.payment
      .verifyTopup(this.contractId, r.id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (verified) => {
          this.receipts.update((rows) =>
            rows.map((x) => (x.id === verified.id ? verified : x)),
          );
          this.message.set("Đã xác minh tiền thực nhận.");
        },
        error: (e) => this.error.set(this.reason(e)),
      });
  }
  apply(r: ContractDepositTopup) {
    if (
      !this.canApply(r) ||
      !window.confirm(
        `Áp dụng ${this.money(r.amount)} đ vào tiền cọc hợp đồng này?`,
      )
    )
      return;
    this.busy.set(true);
    this.error.set("");
    this.message.set("");
    const contractId = this.contractId;
    this.rental
      .applyTopup(contractId, r.id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (summary) => {
          if (this.contractId !== contractId) return;
          if (summary?.contractId !== contractId) {
            this.error.set("Phản hồi chưa xác nhận được khoản cọc. Hãy đối chiếu số dư.");
            this.depositRefreshRequested.emit();
            return;
          }
          this.depositApplied.emit(summary);
          this.message.set(
            "Đã áp dụng phiếu cọc bổ sung. Đang tải sổ tiền cọc từ Rental.",
          );
        },
        error: (e) => {
          if (this.contractId !== contractId) return;
          this.error.set(this.reason(e));
          if (e.status === 0 || e.status === 408 || e.status >= 500) {
            this.depositRefreshRequested.emit();
          }
        },
      });
  }
  private reason(e: any): string {
    const code = e.error?.code || e.error?.detail || e.error?.message;
    if (code === "TOPUP_CASH_CONFIRMATION_REQUIRED")
      return "Khách chưa xác nhận giao tiền mặt. Tải lại khoản thu sau khi khách xác nhận.";
    if (code === "TOPUP_EXCEEDS_UNCOLLECTED_DEPOSIT")
      return "Khoản thu vượt phần cọc chưa thu. Kiểm tra cả phiếu giữ phòng và các khoản đã thu nhưng chưa áp dụng.";
    if (e.status === 401) return "Phiên đăng nhập đã hết hạn.";
    if (e.status === 403)
      return "Chỉ OWNER được thu và xác minh khoản cọc bổ sung.";
    if (e.status === 0 || e.status === 503)
      return "Không kết nối được Payment, Rental hoặc Property. Giữ nguyên thông tin để gửi lại an toàn.";
    return (
      code ||
      "Chưa thực hiện được. Kiểm tra trạng thái hợp đồng và phòng rồi tải lại."
    );
  }
}
