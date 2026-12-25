import { CommonModule } from "@angular/common";
import { Component, DestroyRef, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { RouterLink } from "@angular/router";
import { VndMoneyDirective, formatVnd } from "../../shared/vnd-money.directive";
import {
  RoomPickerComponent,
  RoomSelection,
} from "../../shared/room-picker.component";
import { DemoDataService, Hold } from "../../shared/demo-data.service";
import { ActivatedRoute } from "@angular/router";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import {
  catchError,
  EMPTY,
  finalize,
  forkJoin,
  map,
  Observable,
  of,
  switchMap,
} from "rxjs";
import { AuthService } from "../../core/auth/auth.service";
import {
  DepositReceipt,
  CreateReceipt,
  HoldCollectionEligibility,
  ReceiptAudit,
  RentalEligibility,
  PaymentService,
} from "./payment.service";

interface ReceiptCollectionAttempt {
  request: Readonly<CreateReceipt>;
  propertyId: string;
  roomId: string;
  customerId: string;
  collectorId: string | null;
}

@Component({
  standalone: true,
  selector: "app-deposit-receipts",
  imports: [
    CommonModule,
    FormsModule,
    VndMoneyDirective,
    RoomPickerComponent,
    RouterLink,
  ],
  templateUrl: "./deposit-receipts.component.html",
  styleUrl: "./deposit-receipts.component.css",
})
export class DepositReceiptsComponent {
  readonly auth = inject(AuthService);
  private readonly service = inject(PaymentService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private data = inject(DemoDataService);
  readonly holds = signal<Hold[]>([]);
  readonly historicalHolds = signal<Hold[]>([]);
  private collectionEligibility = new Map<string, HoldCollectionEligibility>();
  historyHoldId = "";
  readonly receipts = signal<DepositReceipt[]>([]);
  readonly audit = signal<ReceiptAudit[] | null>(null);
  readonly selectionError = signal("");
  readonly selectionBusy = signal(false);
  readonly approved = signal(false);
  readonly unresolvedCollection = signal<ReceiptCollectionAttempt | null>(null);
  readonly money = formatVnd;
  private selectionVersion = 0;
  readonly customers = signal<Record<string, string>>({});
  constructor() {
    if (this.auth.role() === "OWNER")
      this.data
        .users()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (rows) =>
            this.customers.set(
              Object.fromEntries(rows.map((u) => [u.id, u.fullName])),
            ),
          error: () =>
            this.selectionError.set(
              "Không tải được tên khách. Vui lòng tải lại trang trước khi chọn giữ phòng.",
            ),
        });
  }
  roomId = "";
  propertyId = "";
  ngOnInit() {
    const id = this.holdId.trim();
    if (!this.validId(id)) return;
    this.selectHold(id);
    const version = this.selectionVersion;
    this.service
      .holdEligibility(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (eligibility) => {
          if (version !== this.selectionVersion) return;
          this.rememberEligibility(id, eligibility);
          if (
            eligibility?.holdId === id &&
            eligibility.propertyId &&
            eligibility.roomId &&
            eligibility.customerId
          ) {
            const hold: Hold = {
              id,
              propertyId: eligibility.propertyId,
              roomId: eligibility.roomId,
              customerId: eligibility.customerId,
              status: eligibility.holdStatus,
              expiresAt: eligibility.expiresAt,
            };
            this.historicalHolds.set([hold]);
            if (this.canCollect(id, eligibility)) this.holds.set([hold]);
          }
          if (!this.canCollect(id, eligibility)) this.rejectCollection(id);
        },
        error: () => {
          if (version === this.selectionVersion)
            this.selectionError.set(
              "Không kiểm tra được giữ phòng từ liên kết. Vui lòng chọn phòng để kiểm tra lại trước khi thu cọc.",
            );
        },
      });
  }
  selectRoom(s: RoomSelection) {
    if (this.busy()) return;
    const version = ++this.selectionVersion;
    this.propertyId = s.propertyId;
    this.roomId = s.roomId;
    this.holdId = "";
    this.historyHoldId = "";
    this.receiptId = "";
    this.holds.set([]);
    this.historicalHolds.set([]);
    this.collectionEligibility.clear();
    this.receipts.set([]);
    this.receipt.set(null);
    this.audit.set(null);
    this.eligibility.set(null);
    this.confirmVerification.set(false);
    this.approved.set(false);
    this.selectionError.set("");
    this.selectionBusy.set(!!s.roomId);
    if (!s.roomId) return;
    this.data
      .holds(s.propertyId)
      .pipe(
        switchMap((rows) => {
          if (version !== this.selectionVersion) return EMPTY;
          const history = rows.filter((h) => h.roomId === s.roomId);
          this.historicalHolds.set(history);
          const pending = history.filter(
            (h) => h.status === "PENDING_VERIFICATION",
          );
          return pending.length
            ? forkJoin(
                pending.map((hold) =>
                  this.service.holdEligibility(hold.id).pipe(
                    map((eligibility) => ({ hold, eligibility })),
                    catchError(() => of({ hold, eligibility: null })),
                  ),
                ),
              )
            : of([]);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (rows) => {
          if (version !== this.selectionVersion) return;
          rows.forEach(({ hold, eligibility }) => {
            if (eligibility) this.rememberEligibility(hold.id, eligibility);
          });
          this.holds.set(
            rows
              .filter(
                ({ hold, eligibility }) =>
                  eligibility && this.canCollect(hold.id, eligibility),
              )
              .map(({ hold }) => hold),
          );
          if (rows.some(({ eligibility }) => !eligibility)) {
            this.selectionError.set(
              "Không kiểm tra được điều kiện của một số giữ phòng. Vui lòng chọn lại phòng để tải lại.",
            );
          }
          this.selectionBusy.set(false);
        },
        error: () => {
          if (version !== this.selectionVersion) return;
          this.selectionBusy.set(false);
          this.selectionError.set(
            "Không tải được giữ phòng. Kiểm tra Property và quyền quản lý.",
          );
        },
      });
  }
  selectHold(id: string, historical = false) {
    if (this.busy()) return;
    const version = ++this.selectionVersion;
    this.holdId = historical ? "" : id;
    this.historyHoldId = historical ? id : "";
    this.receiptId = "";
    this.receipts.set([]);
    this.receipt.set(null);
    this.audit.set(null);
    this.eligibility.set(null);
    this.confirmVerification.set(false);
    this.approved.set(false);
    this.selectionError.set("");
    this.selectionBusy.set(!!id);
    if (!id) return;
    this.service
      .byHold(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          if (version !== this.selectionVersion) return;
          this.receipts.set(rows);
          this.selectionBusy.set(false);
          if (rows.length) {
            this.receiptId = rows[0].id;
            this.receipt.set(rows[0]);
            this.amount = rows[0].amount;
            this.method = rows[0].paymentMethod;
          }
        },
        error: () => {
          if (version !== this.selectionVersion) return;
          this.selectionBusy.set(false);
          this.selectionError.set("Không tải được phiếu thu của giữ phòng.");
        },
      });
  }
  approveHold() {
    const r = this.receipt();
    const e = this.eligibility();
    const id = r?.holdId ?? e?.holdId;
    const ref = r?.receiptReference ?? e?.receiptReference;
    if (
      this.busy() ||
      this.auth.role() !== "OWNER" ||
      !id ||
      !ref ||
      !(r?.status === "OWNER_VERIFIED" || e?.verified)
    )
      return;
    this.run(this.data.approveHold(id, ref), () => {
      this.approved.set(true);
      this.message.set(
        "Đã duyệt giữ phòng. Có thể tạo hợp đồng cho khách này.",
      );
    });
  }
  holdId = this.route.snapshot.queryParamMap.get("holdId") ?? "";
  receiptId = this.route.snapshot.queryParamMap.get("receiptId") ?? "";
  amount: number | null = null;
  method: "CASH" | "BANK_TRANSFER" = "CASH";
  evidenceUrl = "";
  readonly busy = signal(false);
  readonly error = signal("");
  readonly message = signal("");
  readonly receipt = signal<DepositReceipt | null>(null);
  readonly eligibility = signal<RentalEligibility | null>(null);
  readonly confirmVerification = signal(false);
  loadHistory(id: string) {
    this.run(this.service.receiptHistory(id), (rows) => {
      if (this.receipt()?.id === id) this.audit.set(rows);
    });
  }
  private validId(value: string) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value.trim(),
    );
  }
  private rememberEligibility(
    id: string,
    eligibility: HoldCollectionEligibility,
  ) {
    this.collectionEligibility.set(id, eligibility);
    this.historicalHolds.update((rows) =>
      rows.map((hold) =>
        eligibility?.holdId === id &&
        hold.id === id &&
        hold.propertyId === eligibility.propertyId &&
        hold.roomId === eligibility.roomId &&
        hold.customerId === eligibility.customerId
          ? {
              ...hold,
              status: eligibility.holdStatus,
              expiresAt: eligibility.expiresAt,
            }
          : hold,
      ),
    );
  }
  canCollect(
    id = this.holdId.trim(),
    eligibility = this.collectionEligibility.get(id),
  ) {
    const hold = this.historicalHolds().find((h) => h.id === id);
    return (
      !!eligibility &&
      eligibility.holdId === id &&
      eligibility.eligible === true &&
      eligibility.holdStatus === "PENDING_VERIFICATION" &&
      eligibility.roomStatus === "RESERVED_PENDING" &&
      !!eligibility.propertyId &&
      !!eligibility.roomId &&
      !!eligibility.customerId &&
      (!this.propertyId || eligibility.propertyId === this.propertyId) &&
      (!this.roomId || eligibility.roomId === this.roomId) &&
      (!hold ||
        (hold.status === "PENDING_VERIFICATION" &&
          hold.propertyId === eligibility.propertyId &&
          hold.roomId === eligibility.roomId &&
          hold.customerId === eligibility.customerId)) &&
      Date.parse(eligibility.expiresAt) > Date.now()
    );
  }
  private rejectCollection(id: string) {
    this.holds.update((rows) => rows.filter((h) => h.id !== id));
    if (this.holdId.trim() === id) this.holdId = "";
    this.error.set(
      "Giữ phòng không còn đủ điều kiện thu cọc. Vui lòng chọn giữ phòng hợp lệ khác; hệ thống không tự gửi lại yêu cầu thu tiền.",
    );
  }
  private refreshRejectedHold(id: string) {
    const version = this.selectionVersion;
    const previous = this.collectionEligibility.get(id);
    if (previous)
      this.collectionEligibility.set(id, { ...previous, eligible: false });
    this.rejectCollection(id);
    this.selectionBusy.set(true);
    this.service
      .holdEligibility(id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (version === this.selectionVersion) this.selectionBusy.set(false);
        }),
      )
      .subscribe({
        next: (eligibility) => {
          if (version !== this.selectionVersion) return;
          this.rememberEligibility(id, eligibility);
          const hold = this.historicalHolds().find((h) => h.id === id);
          if (hold && this.canCollect(id, eligibility))
            this.holds.update((rows) => [...rows, hold]);
        },
        error: () => {
          if (version === this.selectionVersion)
            this.selectionError.set(
              "Không tải lại được điều kiện giữ phòng. Vui lòng chọn lại phòng để kiểm tra trước khi thu cọc.",
            );
        },
      });
  }
  private unknownCollectionResult() {
    this.error.set(
      "Chưa xác định được kết quả khoản thu. Hãy kiểm tra lại khoản thu chưa rõ kết quả hoặc liên hệ quản lý; không tạo phiếu mới và không tự gửi lại yêu cầu thu tiền.",
    );
  }
  reconcileCollection() {
    const attempt = this.unresolvedCollection();
    if (!attempt || this.busy() || this.selectionBusy()) return;
    this.run(
      this.service.byHold(attempt.request.holdId),
      (rows) => {
        const receipt =
          Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
        if (
          !receipt ||
          typeof receipt.id !== "string" ||
          !this.validId(receipt.id) ||
          receipt.holdId !== attempt.request.holdId ||
          receipt.propertyId !== attempt.propertyId ||
          receipt.roomId !== attempt.roomId ||
          receipt.customerId !== attempt.customerId ||
          !attempt.collectorId ||
          receipt.collectedBy !== attempt.collectorId ||
          receipt.amount !== attempt.request.amount ||
          receipt.paymentMethod !== attempt.request.paymentMethod ||
          (receipt.evidenceUrl ?? null) !== attempt.request.evidenceUrl
        ) {
          this.unknownCollectionResult();
          return;
        }
        this.unresolvedCollection.set(null);
        this.holdId = "";
        this.historyHoldId = attempt.request.holdId;
        this.receipts.set([receipt]);
        this.receipt.set(receipt);
        this.receiptId = receipt.id;
        this.amount = receipt.amount;
        this.method = receipt.paymentMethod;
        this.eligibility.set(null);
        this.audit.set(null);
        this.confirmVerification.set(false);
        this.approved.set(false);
        this.message.set(
          "Đã tìm thấy phiếu thu gốc. Kết quả được tra cứu bằng GET; không gửi lại yêu cầu thu tiền.",
        );
      },
      () => {
        this.unknownCollectionResult();
        return true;
      },
    );
  }
  create() {
    if (this.busy() || this.selectionBusy()) return;
    if (this.unresolvedCollection()) {
      this.unknownCollectionResult();
      return;
    }
    if (
      !this.validId(this.holdId) ||
      !Number.isSafeInteger(this.amount) ||
      (this.amount ?? 0) <= 0
    ) {
      this.error.set("Nhập Hold ID hợp lệ và số tiền nguyên lớn hơn 0.");
      return;
    }
    if (this.evidenceUrl.trim().length > 500) {
      this.error.set("Đường dẫn chứng từ tối đa 500 ký tự.");
      return;
    }
    const id = this.holdId.trim();
    const knownHold = this.historicalHolds().find((h) => h.id === id);
    if (
      (knownHold && knownHold.status !== "PENDING_VERIFICATION") ||
      (this.collectionEligibility.has(id) && !this.canCollect(id))
    ) {
      this.rejectCollection(id);
      return;
    }
    const request = {
      holdId: this.holdId.trim(),
      amount: this.amount!,
      paymentMethod: this.method,
      evidenceUrl: this.evidenceUrl.trim() || null,
    };
    let submitted = false;
    this.run(
      this.service.holdEligibility(id).pipe(
        switchMap((eligibility) => {
          this.rememberEligibility(id, eligibility);
          if (!this.canCollect(id, eligibility)) {
            this.rejectCollection(id);
            return EMPTY;
          }
          submitted = true;
          this.unresolvedCollection.set({
            request,
            propertyId: eligibility.propertyId,
            roomId: eligibility.roomId,
            customerId: eligibility.customerId,
            collectorId: this.auth.userId?.() ?? null,
          });
          return this.service.create(request);
        }),
      ),
      (data) => {
        this.unresolvedCollection.set(null);
        this.receipts.set([data]);
        this.receipt.set(data);
        this.receiptId = data.id;
        this.eligibility.set(null);
        this.message.set(
          "Đã ghi nhận phiếu thu. Kiểm tra trạng thái bên dưới.",
        );
      },
      (error) => {
        if (submitted) {
          const definitiveRejection =
            error.status >= 400 && error.status < 500 && error.status !== 408;
          if (!definitiveRejection) {
            this.unknownCollectionResult();
            return true;
          }
          this.unresolvedCollection.set(null);
        }
        if (
          error.status === 409 &&
          [
            "INVALID_HOLD_STATUS",
            "INVALID_ROOM_STATUS",
            "HOLD_EXPIRED",
            "HOLD_NOT_ELIGIBLE",
          ].includes(error.error?.code)
        ) {
          this.refreshRejectedHold(id);
          return true;
        }
        return false;
      },
    );
  }
  check() {
    if (this.busy() || !this.checkId()) return;
    this.confirmVerification.set(false);
    this.eligibility.set(null);
    this.receipt.set(null);
    this.run(this.service.eligibility(this.receiptId.trim()), (data) => {
      this.eligibility.set(data);
      this.message.set("Đã tải kết quả kiểm tra phiếu thu.");
    });
  }
  requestVerification() {
    if (this.busy() || !this.checkId() || this.auth.role() !== "OWNER") return;
    this.eligibility.set(null);
    this.receipt.set(null);
    this.run(this.service.eligibility(this.receiptId.trim()), (data) => {
      this.eligibility.set(data);
      if (data.status !== "REPORTED" && data.status !== "CUSTOMER_CONFIRMED") {
        this.message.set(
          "Phiếu không cần hoặc không cho phép xác minh ở trạng thái hiện tại.",
        );
        return;
      }
      this.confirmVerification.set(true);
    });
  }
  verify() {
    if (
      this.busy() ||
      !this.confirmVerification() ||
      this.auth.role() !== "OWNER" ||
      !this.checkId()
    )
      return;
    this.confirmVerification.set(false);
    this.eligibility.set(null);
    this.run(this.service.verify(this.receiptId.trim()), (data) => {
      this.receipt.set(data);
      this.message.set(
        "OWNER đã xác minh phiếu thu. Bấm Kiểm tra cho Rental để lấy điều kiện hiện tại.",
      );
    });
  }
  private checkId() {
    if (this.validId(this.receiptId)) return true;
    this.error.set("Nhập Receipt ID hợp lệ.");
    return false;
  }
  private run<T>(
    source: Observable<T>,
    success: (data: T) => void,
    handledError?: (error: any) => boolean,
  ) {
    this.busy.set(true);
    this.error.set("");
    this.message.set("");
    source
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: success,
        error: (error) => {
          if (handledError?.(error)) return;
          const code = error.error?.code;
          const messages: Record<string, string> = {
            FORBIDDEN: "Bạn không có quyền thực hiện thao tác này.",
            PROPERTY_FORBIDDEN: "Bạn chưa được phân công quản lý khu trọ này.",
            RECEIPT_NOT_FOUND: "Không tìm thấy phiếu thu. Kiểm tra Receipt ID.",
            HOLD_NOT_FOUND:
              "Không tìm thấy Hold liên kết. Kiểm tra dữ liệu Property.",
            RECEIPT_ALREADY_EXISTS: "Hold đã có phiếu thu với thông tin khác.",
            HOLD_NOT_ELIGIBLE: "Hold không còn đủ điều kiện xác minh.",
            HOLD_EXPIRED: "Hold đã hết hạn.",
            INVALID_HOLD_STATUS: "Trạng thái Hold chưa cho phép thu cọc.",
            INVALID_ROOM_STATUS: "Trạng thái phòng chưa cho phép thu cọc.",
            INVALID_RECEIPT_STATUS: "Trạng thái phiếu không cho phép xác minh.",
            PROPERTY_SERVICE_UNAVAILABLE:
              "Không kết nối được Property. Vui lòng thử lại sau.",
            AUTH_SERVICE_UNAVAILABLE:
              "Dịch vụ xác thực đang gián đoạn. Vui lòng thử lại sau.",
          };
          this.error.set(
            error.status === 0
              ? "Không kết nối được máy chủ."
              : error.status === 401
                ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
                : (messages[code] ??
                  "Không thể hoàn tất yêu cầu. Kiểm tra thông tin và thử lại."),
          );
        },
      });
  }
}
