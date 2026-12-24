import { DatePipe } from "@angular/common";
import { HttpClient, HttpErrorResponse } from "@angular/common/http";
import { Component, ChangeDetectionStrategy, DestroyRef, OnInit, inject, input, output, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { finalize, forkJoin, of, switchMap, throwError } from "rxjs";
import { AuthService } from "../../../core/auth/auth.service";
import { TENANT_ROLE_PROMOTION_ENABLED } from "../../../core/config/tenant-role.config";
import { RentalService } from "../../rental/rental.service";
import { RentalContract } from "../../rental/rental.model";
import { UserAccount, RoleChangeHistory } from "./user-management.model";
import { UserManagementService } from "./user-management.service";
import { TenantPromotionIntents, PromotionIntent, promotionError, validPromotionUuid, inspectPromotion } from "./tenant-promotion";

@Component({
  selector: "app-tenant-promotion",
  standalone: true,
  imports: [FormsModule, DatePipe],
  templateUrl: "./tenant-promotion.component.html",
  styleUrl: "./tenant-promotion.component.css",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TenantPromotionComponent implements OnInit {
  readonly account = input.required<UserAccount>();
  readonly busyChange = output<boolean>();
  readonly completed = output<UserAccount>();
  readonly cancelled = output<void>();
  private readonly api = inject(UserManagementService);
  private readonly rental = inject(RentalService);
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly intents = inject(TenantPromotionIntents);
  private readonly enabled = inject(TENANT_ROLE_PROMOTION_ENABLED);
  private readonly destroy = inject(DestroyRef);
  readonly busy = signal(false);
  readonly error = signal("");
  readonly checkedContract = signal<RentalContract | null>(null);
  readonly pending = signal<PromotionIntent | null>(null);
  readonly observedAccount = signal<UserAccount | null>(null);
  readonly observedHistory = signal<RoleChangeHistory[]>([]);
  readonly recoveryMessage = signal("");
  readonly retryBlocked = signal(false);
  contractId = "";
  reason = "";
  private session: number | null = null;

  ngOnInit(): void {
    this.session = this.auth.activeSessionId();
    if (!this.ownerSession()) return;
    const intent = this.intents.get(this.account().id);
    if (intent) {
      this.pending.set(intent);
      this.retryBlocked.set(!!intent.requiresReconciliation);
      this.contractId = intent.contractId;
      this.reason = intent.reason;
    }
  }

  private ownerSession(): boolean {
    return this.enabled && this.auth.role() === "OWNER" &&
      this.session !== null && this.auth.activeSessionId() === this.session;
  }

  private allowed(): boolean {
    const user = this.account();
    return this.ownerSession() && user.role === "CUSTOMER" &&
      user.status === "ACTIVE" && validPromotionUuid(user.id);
  }

  reconcile(): void {
    const intent = this.pending();
    if (!intent || !this.ownerSession() || this.busy() || this.account().id !== intent.targetId) return;
    this.error.set("");
    this.recoveryMessage.set("");
    this.observedAccount.set(null);
    this.observedHistory.set([]);
    this.retryBlocked.set(true);
    this.intents.requireReconciliation(intent);
    this.setBusy(true);
    forkJoin({
      account: this.api.getUser(intent.targetId),
      history: this.api.getRoleHistory(intent.targetId),
    }).pipe(
      takeUntilDestroyed(this.destroy),
      finalize(() => this.setBusy(false)),
    ).subscribe({
      next: ({ account, history }) => {
        if (!this.ownerSession() || this.account().id !== intent.targetId ||
            this.pending()?.key !== intent.key) return;
        const state = inspectPromotion(intent, account, history);
        if (state === "INVALID") {
          this.error.set("Dữ liệu đối chiếu không hợp lệ. Giữ nguyên yêu cầu.");
          return;
        }
        this.observedAccount.set(account);
        this.observedHistory.set(history);
        if (state === "CUSTOMER") {
          this.retryBlocked.set(false);
          this.recoveryMessage.set("Tài khoản hiện là CUSTOMER. Chưa thể kết luận yêu cầu cũ thất bại. Chỉ thử lại cùng mã yêu cầu.");
        } else if (state === "TENANT") {
          this.recoveryMessage.set("Tài khoản hiện là TENANT. Lịch sử không xác nhận chính xác mã thao tác này. Không gửi yêu cầu mới; đóng và làm mới danh sách.");
        } else {
          this.recoveryMessage.set("Tài khoản không còn đủ điều kiện. Không gửi yêu cầu mới; kiểm tra trạng thái với quản trị viên.");
        }
      },
      error: (err: HttpErrorResponse) => {
        if (this.ownerSession()) this.error.set(promotionError(err));
      },
    });
  }

  private setBusy(value: boolean): void {
    this.busy.set(value);
    this.busyChange.emit(value);
  }

  changeContract(value: string): void {
    if (this.busy() || this.pending()) return;
    this.contractId = value;
    this.checkedContract.set(null);
    this.error.set("");
  }

  verifyContract(): void {
    if (!this.allowed() || this.busy() || this.pending()) return;
    const id = this.contractId.trim().toLowerCase();
    const target = this.account().id;
    this.checkedContract.set(null);
    this.error.set("");
    if (!validPromotionUuid(id)) {
      this.error.set("Nhập UUID hợp đồng hợp lệ.");
      return;
    }
    this.setBusy(true);
    this.rental.getContractById(id).pipe(
      switchMap(contract => {
        if (!contract || contract.id !== id || contract.status !== "ACTIVE" ||
            !validPromotionUuid(contract.tenantProfileId ?? "")) {
          return throwError(() => new Error("CONTRACT"));
        }
        return this.http.get<{ id: string; userId: string | null }>(
          "/api/tenant-profiles/" + encodeURIComponent(contract.tenantProfileId),
        ).pipe(switchMap(profile => {
          if (!profile || profile.id !== contract.tenantProfileId || profile.userId !== target) {
            return throwError(() => new Error("IDENTITY"));
          }
          return of(contract);
        }));
      }),
      takeUntilDestroyed(this.destroy),
      finalize(() => this.setBusy(false)),
    ).subscribe({
      next: contract => {
        if (this.allowed() && this.account().id === target && this.contractId.trim().toLowerCase() === id) {
          this.checkedContract.set(contract);
        }
      },
      error: (err: unknown) => {
        if (!this.allowed()) return;
        if (err instanceof HttpErrorResponse) this.error.set(promotionError(err));
        else this.error.set("Hợp đồng không ACTIVE hoặc hồ sơ người thuê không khớp tài khoản.");
      },
    });
  }

  submit(): void {
    if (!this.allowed() || this.busy() || this.retryBlocked()) return;
    const target = this.account().id;
    const contract = this.contractId.trim().toLowerCase();
    const reason = this.reason.trim();
    const previous = this.pending();
    if (!validPromotionUuid(contract) || !reason || reason.length > 500) {
      this.error.set("Chọn hợp đồng hợp lệ và nhập lý do (tối đa 500 ký tự).");
      return;
    }
    if (!previous && this.checkedContract()?.id !== contract) {
      this.error.set("Kiểm tra hợp đồng trước khi cấp vai trò.");
      return;
    }
    let intent: PromotionIntent;
    try {
      intent = this.intents.prepare(target, contract, reason);
    } catch {
      this.error.set("Không tạo được mã yêu cầu an toàn hoặc còn yêu cầu chưa được xử lý.");
      return;
    }
    this.pending.set(intent);
    this.error.set("");
    this.recoveryMessage.set("");
    this.observedAccount.set(null);
    this.observedHistory.set([]);
    const wasUncertain = !!intent.uncertain;
    // Once sent, a cancelled HTTP subscription is also an uncertain outcome.
    this.intents.markUncertain(intent);
    this.setBusy(true);
    this.api.promoteTenant(target, {
      role: "TENANT", reason, contractReference: contract, contractStatusConfirmed: false,
    }, intent.key).pipe(
      takeUntilDestroyed(this.destroy),
      finalize(() => this.setBusy(false)),
    ).subscribe({
      next: account => {
        if (!this.allowed() || this.account().id !== target) return;
        if (!account || account.id !== target || account.role !== "TENANT" || account.status !== "ACTIVE") {
          this.error.set("Phản hồi chưa xác nhận cấp vai trò. Giữ nguyên yêu cầu và kiểm tra lại.");
          return;
        }
        this.intents.complete(intent);
        this.pending.set(null);
        this.setBusy(false);
        this.completed.emit(account);
      },
      error: (err: HttpErrorResponse) => {
        if (!this.allowed()) return;
        // Only explicit non-commit outcomes release the key. Network, generic
        // conflict or ambiguous responses keep the exact operation for retry.
        if (!wasUncertain && (err.status === 400 || (err.status === 409 &&
            ["RENTAL_INTEGRATION_REQUIRED", "RENTAL_NOT_ELIGIBLE",
              "RENTAL_EVIDENCE_CONFLICT"].includes(err.error?.code)))) {
          this.intents.complete(intent);
          this.pending.set(null);
          this.checkedContract.set(null);
        }
        if (err.status === 409 && this.pending()) {
          this.retryBlocked.set(true);
          this.intents.requireReconciliation(intent);
        }
        this.error.set(promotionError(err));
      },
    });
  }
}
