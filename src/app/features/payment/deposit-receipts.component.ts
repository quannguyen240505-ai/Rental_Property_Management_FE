import {
  Component,
  afterNextRender,
  computed,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  Injector,
  HostListener,
  NgZone,
  signal,
  untracked,
  viewChild,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { RouterLink } from "@angular/router";
import { VndMoneyDirective, formatVnd } from "../../shared/vnd-money.directive";
import {
  RoomPickerComponent,
  RoomSelection,
} from "../../shared/room-picker.component";
import { DemoDataService, Hold, RoomEligibility } from "../../shared/demo-data.service";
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
  skip,
  switchMap,
  Subscription,
  timeout,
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
import {
  evidenceFingerprint,
  principalUuid,
  ReceiptIntent,
  ReceiptIntentStore,
} from "./receipt-intent.store";
import { PropertyService } from "../properties/property.service";
import { RoomHoldService } from "../viewing/room-hold.service";
import { RoomService } from "../rooms/room.service";
import { RentalService } from "../rental/rental.service";
import {
  APPROVAL_MESSAGES,
  ApprovalReadiness,
  approvalHttpMessage,
  parseApprovalReadiness,
} from "./hold-approval-readiness";
import {
  auditLabel,
  collectionBlock,
  holdStatusLabel,
  paymentDate,
  paymentTimestamp,
  receiptProgress,
  cashHandoverLabel,
  receiptStatusLabel,
} from "./deposit-receipts.presentation";

@Component({
  standalone: true,
  selector: "app-deposit-receipts",
  imports: [FormsModule, VndMoneyDirective, RoomPickerComponent, RouterLink],
  templateUrl: "./deposit-receipts.component.html",
  styleUrl: "./deposit-receipts.component.css",
})
export class DepositReceiptsComponent {
  readonly auth = inject(AuthService);
  private readonly service = inject(PaymentService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly injector = inject(Injector);
  private readonly verificationPrompt =
    viewChild<ElementRef<HTMLHeadingElement>>("verificationPrompt");
  private readonly data = inject(DemoDataService);
  private readonly rental = inject(RentalService);
  private readonly intentStore = inject(ReceiptIntentStore);
  readonly holds = signal<Hold[]>([]);
  readonly historicalHolds = signal<Hold[]>([]);
  private collectionEligibility = new Map<string, HoldCollectionEligibility>();
  readonly linkedHoldId = signal<string | null>(null);
  readonly linkedError = signal("");
  readonly linkedDenied = signal(false);
  readonly propertyName = signal("");
  readonly roomName = signal("");
  private readonly selectedHoldId = signal("");
  private readonly customerConfirmation = signal<string | null>(null);
  private readonly progressAudit = signal<ReceiptAudit[] | null>(null);
  private progressRequest?: Subscription;
  readonly approvalReadiness = signal<ApprovalReadiness | null>(null);
  readonly approvalLoading = signal(false);
  readonly approvalError = signal("");
  readonly approvalMessage = computed(() => {
    if (this.approvalLoading()) return "Đang kiểm tra điều kiện duyệt giữ phòng…";
    if (this.approvalError()) return this.approvalError();
    const result = this.approvalReadiness();
    if (!result) return "";
    if (result.eligible && Date.parse(result.expiresAt) <= this.now()) return APPROVAL_MESSAGES.HOLD_EXPIRED;
    return APPROVAL_MESSAGES[result.reasonCode];
  });
  private readinessRequest?: Subscription;
  private contractRequest?: Subscription;
  private readonly approvalOutcomeUnknown = signal(false);
  readonly contractLink = signal<{ holdId: string; existingId: string | null } | null>(null);
  readonly contractLinkError = signal("");
  readonly activeHold = computed(() => {
    const id = this.linkedHoldId() ?? this.selectedHoldId();
    return this.historicalHolds().find((hold) => hold.id === id);
  });
  readonly now = signal(Date.now());
  readonly holdLabel = holdStatusLabel;
  readonly receiptLabel = receiptStatusLabel;
  readonly eventLabel = auditLabel;
  readonly date = paymentDate;
  readonly handoverLabel = cashHandoverLabel;
  readonly linkedCollectionBlock = computed(() => {
    const hold = this.activeHold();
    const result = hold && this.collectionEligibility.get(hold.id);
    return result &&
      (!result.eligible || Date.parse(result.expiresAt) <= this.now())
      ? collectionBlock(result, this.now())
      : "";
  });
  readonly progress = computed(() => {
    const hold = this.activeHold();
    const receipt = this.receipt();
    return receiptProgress(
      hold?.status,
      receipt,
      this.audit() ?? this.progressAudit(),
      !!receipt && this.customerConfirmation() === receipt.id,
      hold?.status === "PENDING_VERIFICATION" && paymentTimestamp(hold.expiresAt, "+07:00") <= this.now(),
    );
  });
  readonly cashNextAction = computed(() => {
    const receipt = this.receipt();
    const hold = this.activeHold();
    if (!receipt || hold?.status !== "PENDING_VERIFICATION" ||
        this.progress()[2].state !== "done" || paymentTimestamp(hold.expiresAt, "+07:00") <= this.now()) return "";
    switch (receipt.cashHandoverStatus) {
      case "NOT_HANDED_OVER": return "Nhân viên lập yêu cầu bàn giao tiền mặt cho chủ trọ.";
      case "PENDING": return "Chủ trọ đối chiếu số tiền thực nhận.";
      case "REJECTED": return "Nhân viên và chủ trọ cần đối chiếu lại khoản bàn giao bị từ chối.";
      default: return "";
    }
  });
  readonly currentProgressIndex = computed(() => this.progress().findIndex((step) => step.state === "current"));
  readonly displayedReceiptStatus = computed(() => {
    const row = this.receipt();
    return row?.status === "REPORTED" && this.progress()[2].state === "done"
      ? "CUSTOMER_CONFIRMED"
      : row?.status ?? "";
  });
  historyHoldId = "";
  readonly receipts = signal<DepositReceipt[]>([]);
  readonly audit = signal<ReceiptAudit[] | null>(null);
  readonly selectionError = signal("");
  readonly selectionBusy = signal(false);
  private verificationReceiptId = "";
  private readonly savedIntent = signal<ReceiptIntent | null>(null);
  readonly unresolvedCollection = computed(() =>
    this.savedIntent()?.principalId === this.principal()
      ? this.savedIntent()
      : null,
  );
  readonly intentStorageError = signal(false);
  readonly money = formatVnd;
  private selectionVersion = 0;
  readonly customers = signal<Record<string, string>>({});
  private observedSession = this.sessionSignature();
  private request?: Subscription;
  constructor() {
    this.restoreIntent();
    this.loadCustomerNames(this.observedSession);
    inject(NgZone).runOutsideAngular(() => {
      const timer = setInterval(() => this.now.set(Date.now()), 1000);
      this.destroyRef.onDestroy(() => clearInterval(timer));
    });
    effect(() => {
      const session = this.sessionSignature();
      untracked(() => {
        if (session === this.observedSession) return;
        if (this.syncSession(session)) {
          const id = this.linkedHoldId();
          if (id !== null) this.loadLinkedHold(id);
        }
      });
    });
  }
  private loadCustomerNames(session: string | null) {
    if (!session || this.auth.role() !== "OWNER") return;
    this.data
      .users()
      .pipe(
        catchError(() => of([])),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((rows) => {
        if (session === this.sessionSignature()) {
          this.customers.set(
            Object.fromEntries(rows.map((user) => [user.id, user.fullName])),
          );
        }
      });
  }
  customerName(hold: Hold): string {
    return (
      (this.auth.role() === "OWNER" && this.customers()[hold.customerId]) ||
      (this.auth.role() === "STAFF" && hold.customerName?.trim()) ||
      "Khách giữ phòng"
    );
  }
  roomId = "";
  propertyId = "";
  private principal() {
    const id = this.auth.userId?.();
    return principalUuid(id) &&
      this.auth.token?.() &&
      this.auth.activeSessionId?.() !== null &&
      ["OWNER", "STAFF"].includes(this.auth.role() ?? "")
      ? id.toLowerCase()
      : null;
  }
  private sessionSignature() {
    const id = this.principal();
    return id
      ? JSON.stringify([
          id,
          this.auth.token(),
          this.auth.role(),
          this.auth.activeSessionId?.(),
        ])
      : null;
  }
  private restoreIntent() {
    const principal = this.principal();
    if (!principal) {
      this.savedIntent.set(null);
      this.intentStorageError.set(false);
      return;
    }
    const state = this.intentStore.read(principal);
    this.savedIntent.set(state.intent);
    this.intentStorageError.set(state.blocked);
  }
  private syncSession(session = this.sessionSignature()) {
    if (session !== this.observedSession) {
      this.observedSession = session;
      ++this.selectionVersion;
      this.request?.unsubscribe();
      this.busy.set(false);
      this.selectionBusy.set(false);
      this.clearSelection();
      this.customers.set({});
      this.error.set("");
      this.message.set("");
      this.selectionError.set("");
      this.restoreIntent();
      this.loadCustomerNames(session);
    }
    return session !== null;
  }
  private clearSelection() {
    this.holdId = "";
    this.historyHoldId = "";
    this.selectedHoldId.set("");
    this.roomId = "";
    this.propertyId = "";
    this.propertyName.set("");
    this.roomName.set("");
    this.holds.set([]);
    this.historicalHolds.set([]);
    this.collectionEligibility.clear();
    this.resetReceiptSelection();
  }
  private resetReceiptSelection() {
    this.receiptId = "";
    this.amount = null;
    this.method = "CASH";
    this.evidenceUrl = "";
    this.receipts.set([]);
    this.receipt.set(null);
    this.audit.set(null);
    this.progressRequest?.unsubscribe();
    this.progressAudit.set(null);
    this.clearApprovalReadiness();
    this.approvalOutcomeUnknown.set(false);
    this.contractRequest?.unsubscribe();
    this.contractLink.set(null);
    this.contractLinkError.set("");
    this.customerConfirmation.set(null);
    this.eligibility.set(null);
    this.confirmVerification.set(false);
    this.verificationReceiptId = "";
  }
  private selectionCurrent(version: number, session: string | null) {
    return (
      version === this.selectionVersion && session === this.sessionSignature()
    );
  }
  private resolveIntent(intent: ReceiptIntent) {
    if (!this.intentStore.resolve(intent)) {
      this.intentStorageError.set(true);
      this.unknownCollectionResult();
      return false;
    }
    this.restoreIntent();
    return true;
  }
  ngOnInit() {
    if (!this.syncSession()) return;
    const initial =
      this.route.snapshot.queryParamMap.get("holdId") ?? (this.holdId || null);
    if (initial !== null) this.switchLinkedHold(initial);
    this.route.queryParamMap
      ?.pipe(skip(1), takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const id = params.get("holdId")?.trim().toLowerCase() ?? null;
        if (id !== this.linkedHoldId()) this.switchLinkedHold(id);
      });
  }
  private switchLinkedHold(id: string | null) {
    ++this.selectionVersion;
    this.request?.unsubscribe();
    this.busy.set(false);
    this.selectionBusy.set(false);
    this.linkedHoldId.set(id?.trim().toLowerCase() ?? null);
    this.linkedError.set("");
    this.linkedDenied.set(false);
    this.selectionError.set("");
    this.error.set("");
    this.message.set("");
    this.clearSelection();
    if (id !== null) this.loadLinkedHold(id);
  }
  refreshProgress(): void {
    const hold = this.activeHold();
    if (!hold || this.busy() || this.selectionBusy() || this.confirmVerification()) return;
    if (this.linkedHoldId() !== null) {
      this.retryLinkedHold();
    } else {
      this.selectHold(hold.id, this.historyHoldId === hold.id);
    }
  }

  retryLinkedHold() {
    const id = this.linkedHoldId();
    if (id !== null && !this.busy() && !this.selectionBusy())
      this.switchLinkedHold(id);
  }
  private loadLinkedHold(rawId: string) {
    const session = this.sessionSignature();
    if (!session) return;
    const id = rawId.trim().toLowerCase();
    if (!this.validId(id)) {
      this.linkedDenied.set(true);
      this.linkedError.set(
        "Liên kết giữ phòng không hợp lệ. Hãy mở lại từ lịch xem hoặc vào trang tra cứu.",
      );
      return;
    }
    const version = ++this.selectionVersion;
    this.selectionBusy.set(true);
    forkJoin({
      eligibility: this.service.holdEligibility(id),
      receipts: this.service.byHold(id).pipe(catchError(() => of(null))),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ eligibility, receipts }) => {
          if (!this.selectionCurrent(version, session)) return;
          this.selectionBusy.set(false);
          if (
            eligibility?.holdId !== id ||
            !eligibility.propertyId ||
            !eligibility.roomId ||
            !eligibility.customerId
          ) {
            this.linkedError.set(
              "Thông tin lượt giữ không khớp với liên kết. Vui lòng tải lại.",
            );
            return;
          }
          const hold: Hold = {
            id,
            propertyId: eligibility.propertyId,
            roomId: eligibility.roomId,
            customerId: eligibility.customerId,
            status: eligibility.holdStatus,
            expiresAt: eligibility.expiresAt,
          };
          this.propertyId = hold.propertyId;
          this.roomId = hold.roomId;
          this.historicalHolds.set([hold]);
          this.rememberEligibility(id, eligibility);
          this.loadLinkedNames(hold, version, session);
          if (
            !Array.isArray(receipts) ||
            receipts.some((receipt) => !this.matchesHold(receipt, hold))
          ) {
            this.selectionError.set(
              "Không kiểm tra được phiếu thu của lượt giữ này. Tải lại trước khi thu cọc.",
            );
            return;
          }
          this.applyReceipts(receipts);
          if (!receipts.length && this.canCollect(id, eligibility)) {
            this.holdId = id;
            this.holds.set([hold]);
          }
        },
        error: (error) => {
          if (!this.selectionCurrent(version, session)) return;
          this.selectionBusy.set(false);
          this.linkedDenied.set(error.status === 403 || error.status === 404);
          this.linkedError.set(
            error.status === 403
              ? "Bạn không có quyền truy cập lượt giữ phòng này."
              : error.status === 404
                ? "Không tìm thấy lượt giữ phòng từ liên kết."
                : "Không tải được lượt giữ phòng. Vui lòng thử lại.",
          );
        },
      });
  }
  private loadLinkedNames(hold: Hold, version: number, session: string | null) {
    forkJoin({
      property: this.injector
        .get(PropertyService)
        .getById(hold.propertyId)
        .pipe(catchError(() => of(null))),
      room: this.injector
        .get(RoomService)
        .getById(hold.roomId)
        .pipe(catchError(() => of(null))),
      scopedHold: this.auth.role() === "STAFF"
        ? this.injector.get(RoomHoldService).get(hold.id).pipe(timeout(5000), catchError(() => of(null)))
        : of(null),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ property, room, scopedHold }) => {
        if (!this.selectionCurrent(version, session)) return;
        if (scopedHold?.id === hold.id && scopedHold.customerId === hold.customerId &&
            scopedHold.propertyId === hold.propertyId && scopedHold.roomId === hold.roomId) {
          this.historicalHolds.update((rows) => rows.map((row) =>
            row.id === hold.id ? { ...row, customerName: scopedHold.customerName } : row,
          ));
        }
        if (property?.id === hold.propertyId)
          this.propertyName.set(property.name);
        if (room?.id === hold.roomId && room.propertyId === hold.propertyId) {
          this.roomName.set(
            room.code === room.title
              ? room.code
              : [room.code, room.title].filter(Boolean).join(" · "),
          );
        }
      });
  }
  private matchesHold(
    row: Pick<RoomEligibility, "holdId" | "propertyId" | "roomId" | "customerId">,
    hold: Hold,
  ): boolean {
    return (
      row.holdId === hold.id &&
      row.propertyId === hold.propertyId &&
      row.roomId === hold.roomId &&
      row.customerId === hold.customerId
    );
  }
  private applyReceipts(rows: DepositReceipt[]) {
    this.receipts.set(rows);
    this.changeReceipt(rows[0]?.id ?? "");
    this.loadApprovalReadiness();
    this.refreshContractLink();
  }

  private clearApprovalReadiness(): void {
    this.readinessRequest?.unsubscribe();
    this.approvalReadiness.set(null);
    this.approvalError.set("");
    this.approvalLoading.set(false);
  }

  showsApprovalReadiness(): boolean {
    const hold = this.activeHold();
    const receipt = this.receipt();
    return this.auth.role() === "OWNER" && hold?.status === "PENDING_VERIFICATION" &&
      (this.linkedHoldId() === hold.id || (!!receipt && this.matchesHold(receipt, hold)));
  }

  @HostListener("window:focus")
  refreshApprovalReadiness(): void {
    if (this.busy() || this.selectionBusy() || this.approvalLoading()) return;
    if (!this.syncSession()) return;
    const hold = this.activeHold();
    if (this.approvalOutcomeUnknown() && hold) {
      this.reconcileApproval(hold);
      return;
    }
    this.loadReceiptProgress();
    this.loadApprovalReadiness();
  }

  private loadApprovalReadiness(): void {
    const hold = this.activeHold();
    if (!hold || !this.validId(hold.id) || !this.showsApprovalReadiness()) return;
    const session = this.sessionSignature();
    if (!session) return;
    const version = this.selectionVersion;
    this.clearApprovalReadiness();
    this.approvalLoading.set(true);
    this.readinessRequest = this.service.approvalReadiness(hold.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          if (!this.selectionCurrent(version, session) || this.activeHold()?.id !== hold.id) return;
          this.approvalLoading.set(false);
          this.acceptApprovalReadiness(data, hold);
        },
        error: (error) => {
          if (!this.selectionCurrent(version, session) || this.activeHold()?.id !== hold.id) return;
          this.approvalLoading.set(false);
          this.approvalError.set(approvalHttpMessage(error.status));
        },
      });
  }

  private acceptApprovalReadiness(data: unknown, hold: Hold): ApprovalReadiness | null {
    const result = parseApprovalReadiness(data, hold);
    this.approvalReadiness.set(result);
    this.approvalError.set(result ? "" : "Dữ liệu điều kiện duyệt không hợp lệ. Vui lòng tải lại.");
    return result;
  }

  // The audit trail is displayed as history. Approval uses only Property readiness.
  private loadReceiptProgress(): void {
    const receipt = this.receipt();
    const hold = this.activeHold();
    const session = this.sessionSignature();
    const version = this.selectionVersion;
    if (
      this.auth.role() !== "OWNER" ||
      receipt?.paymentMethod !== "CASH" || receipt.customerConfirmedAt !== undefined || !this.validId(receipt.id) ||
      !hold || !this.matchesHold(receipt, hold) || this.customerConfirmation() === receipt.id ||
      this.progressAudit() !== null || (this.progressRequest && !this.progressRequest.closed) ||
      !["OWNER_VERIFIED", "RECONCILED", "TRANSFERRED"].includes(receipt.status)
    ) return;
    this.progressRequest = this.service.receiptHistory(receipt.id)
      .pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((audit) => {
        if (this.selectionCurrent(version, session) && this.receipt() === receipt) {
          this.progressAudit.set(audit);
        }
      });
  }

  changeReceipt(id: string) {
    this.receiptId = id;
    this.receipt.set(this.receipts().find((row) => row.id === id) ?? null);
    this.customerConfirmation.set(
      this.receipt()?.status === "CUSTOMER_CONFIRMED" ? id : null,
    );
    this.audit.set(null);
    this.progressRequest?.unsubscribe();
    this.progressAudit.set(null);
    this.eligibility.set(null);
    this.confirmVerification.set(false);
    this.loadReceiptProgress();
  }
  selectRoom(s: RoomSelection) {
    if (!this.syncSession() || this.linkedHoldId() !== null) return;
    const session = this.sessionSignature();
    if (this.busy()) return;
    const version = ++this.selectionVersion;
    this.clearSelection();
    this.propertyId = s.propertyId;
    this.roomId = s.roomId;
    this.error.set("");
    this.message.set("");
    this.selectionError.set("");
    this.selectionBusy.set(!!s.roomId);
    if (!s.roomId) return;
    this.data
      .holds(s.propertyId)
      .pipe(
        switchMap((rows) => {
          if (!this.selectionCurrent(version, session)) return EMPTY;
          const history = rows.filter((h) => h.roomId === s.roomId && h.propertyId === s.propertyId);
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
          if (!this.selectionCurrent(version, session)) return;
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
          if (!this.selectionCurrent(version, session)) return;
          this.selectionBusy.set(false);
          this.selectionError.set(
            "Không tải được danh sách giữ phòng. Vui lòng kiểm tra quyền quản lý và thử lại.",
          );
        },
      });
  }
  selectHold(id: string, historical = false) {
    if (!this.syncSession() || this.linkedHoldId() !== null) return;
    const session = this.sessionSignature();
    if (this.busy()) return;
    const version = ++this.selectionVersion;
    this.holdId = historical ? "" : id;
    this.historyHoldId = historical ? id : "";
    this.selectedHoldId.set(id);
    this.resetReceiptSelection();
    this.error.set("");
    this.message.set("");
    this.selectionError.set("");
    this.selectionBusy.set(!!id);
    if (!id) return;
    this.service
      .byHold(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          if (!this.selectionCurrent(version, session)) return;
          this.selectionBusy.set(false);
          if (!Array.isArray(rows)) {
            this.selectionError.set(
              "Không đọc được dữ liệu phiếu thu. Vui lòng thử lại.",
            );
            return;
          }
          this.applyReceipts(rows.filter((row) => row.holdId === id));
        },
        error: () => {
          if (!this.selectionCurrent(version, session)) return;
          this.selectionBusy.set(false);
          this.selectionError.set("Không tải được phiếu thu của giữ phòng.");
        },
      });
  }
  approveHold() {
    if (
      !this.syncSession() ||
      this.busy() ||
      this.selectionBusy() ||
      !this.canApproveHold()
    )
      return;
    const hold = this.activeHold()!;
    const session = this.sessionSignature();
    const version = this.selectionVersion;
    let submitted: ApprovalReadiness | null = null;
    this.clearApprovalReadiness();
    this.run(
      this.service.approvalReadiness(hold.id).pipe(
        switchMap((data) => {
          if (!this.selectionCurrent(version, session) || this.activeHold()?.id !== hold.id) return EMPTY;
          const result = this.acceptApprovalReadiness(data, hold);
          if (!result?.eligible || !result.verificationReference || Date.parse(result.expiresAt) <= Date.now()) {
            return EMPTY;
          }
          submitted = result;
          return this.data.approveHold(hold.id, result.verificationReference).pipe(timeout(20_000));
        }),
      ),
      (updated) => {
        if (
          updated?.id !== hold.id ||
          updated.status !== "APPROVED" ||
          updated.roomStatus !== "RESERVED" ||
          updated.propertyId !== hold.propertyId ||
          updated.roomId !== hold.roomId ||
          updated.customerId !== hold.customerId ||
          updated.verificationReference !== submitted?.verificationReference
        ) {
          this.reconcileApproval(hold);
          return;
        }
        this.rememberEligibility(hold.id, {
          holdId: updated.id,
          propertyId: updated.propertyId,
          roomId: updated.roomId,
          customerId: updated.customerId,
          holdStatus: updated.status,
          roomStatus: updated.roomStatus,
          expiresAt: submitted!.expiresAt,
          eligible: false,
          reason: "INVALID_HOLD_STATUS",
        });
        this.holds.update((rows) =>
          rows.filter((row) => row.id !== updated.id),
        );
        this.clearApprovalReadiness();
        this.loadReceiptProgress();
        this.refreshContractLink();
        this.message.set("Đã duyệt giữ phòng.");
      },
      (error) => {
        if (submitted && (error.status === 0 || error.status === 503 || error.status === 504 ||
            error.status === 408 || error.name === "TimeoutError")) {
          this.reconcileApproval(hold);
          return true;
        }
        return this.handleApprovalError(error, hold);
      },
    );
  }
  private reconcileApproval(hold: Hold): void {
    const version = this.selectionVersion;
    const session = this.sessionSignature();
    this.clearApprovalReadiness();
    this.approvalOutcomeUnknown.set(true);
    this.selectionBusy.set(true);
    this.approvalError.set("Đang tải lại lượt giữ để xác nhận kết quả duyệt.");
    const current = () => this.selectionCurrent(version, session) && this.activeHold()?.id === hold.id;
    const unknown = "Chưa xác định được kết quả duyệt. Hãy kiểm tra lại trạng thái lượt giữ trước khi thử lại.";
    this.service.holdEligibility(hold.id).pipe(timeout(20_000), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result) => {
        if (!current()) return;
        this.selectionBusy.set(false);
        if (result?.holdId !== hold.id || !this.matchesHold(result, hold)) {
          this.approvalError.set(unknown);
          return;
        }
        this.approvalOutcomeUnknown.set(false);
        this.approvalError.set("");
        this.rememberEligibility(hold.id, result);
        if (result.holdStatus === "APPROVED" && result.roomStatus === "RESERVED") {
          this.holds.update((rows) => rows.filter((row) => row.id !== hold.id));
          this.message.set("Đã xác nhận từ máy chủ: lượt giữ đã được duyệt.");
          this.loadReceiptProgress();
          this.refreshContractLink();
        } else if (result.holdStatus === "PENDING_VERIFICATION") {
          this.loadApprovalReadiness();
        }
      },
      error: (error) => {
        if (!current()) return;
        this.selectionBusy.set(false);
        this.approvalError.set(error.status === 401 || error.status === 403
          ? approvalHttpMessage(error.status) : unknown);
      },
    });
  }

  private handleApprovalError(error: { status?: number }, hold: Hold): boolean {
    this.clearApprovalReadiness();
    const message = approvalHttpMessage(error.status ?? 0);
    if (error.status === 409) {
      this.error.set(message);
      this.eligibility.set(null);
      if (this.linkedHoldId() === hold.id) {
        this.clearSelection();
        this.loadLinkedHold(hold.id);
      } else {
        this.refreshSelectedHoldAfterConflict(hold);
      }
    } else {
      this.approvalError.set(message);
    }
    return true;
  }

  private refreshSelectedHoldAfterConflict(hold: Hold): void {
    const version = this.selectionVersion;
    const session = this.sessionSignature();
    this.selectionBusy.set(true);
    this.service.holdEligibility(hold.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result) => {
        if (!this.selectionCurrent(version, session)) return;
        this.selectionBusy.set(false);
        if (result?.holdId !== hold.id || !this.matchesHold(result, hold)) {
          this.approvalError.set("Dữ liệu lượt giữ không khớp. Vui lòng chọn lại lượt giữ.");
          return;
        }
        this.rememberEligibility(hold.id, result);
        this.loadApprovalReadiness();
        this.refreshContractLink();
      },
      error: (error) => {
        if (!this.selectionCurrent(version, session)) return;
        this.selectionBusy.set(false);
        this.approvalError.set(approvalHttpMessage(error.status));
      },
    });
  }

  canApproveHold(): boolean {
    const hold = this.activeHold();
    const result = this.approvalReadiness();
    return (
      this.showsApprovalReadiness() &&
      !this.unresolvedCollection() && !this.intentStorageError() &&
      !this.approvalOutcomeUnknown() && !this.approvalLoading() && !this.approvalError() &&
      result?.holdId === hold?.id && result?.roomId === hold?.roomId &&
      result?.eligible === true && result.reasonCode === "ELIGIBLE" &&
      !!result.verificationReference && Date.parse(result.expiresAt) > this.now()
    );
  }
  private canCheckContract(): boolean {
    const hold = this.activeHold();
    const receipt = this.receipt();
    return this.auth.role() === "OWNER" && hold?.status === "APPROVED" &&
      receipt?.status === "OWNER_VERIFIED" && this.matchesHold(receipt, hold);
  }

  refreshContractLink(): void {
    this.contractRequest?.unsubscribe();
    this.contractLink.set(null);
    this.contractLinkError.set("");
    const hold = this.activeHold();
    if (!hold || !this.canCheckContract()) return;
    const version = this.selectionVersion;
    const session = this.sessionSignature();
    const current = () => this.selectionCurrent(version, session) && this.activeHold()?.id === hold.id;
    this.contractRequest = forkJoin({
      eligibility: this.data.roomEligibility(hold.roomId),
      contracts: this.rental.getContracts(),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ eligibility, contracts }) => {
        if (!current()) return;
        const matches = contracts.filter((contract) => contract.holdId === hold.id);
        if (matches.length > 1 || matches.some((contract) => contract.roomId !== hold.roomId)) {
          this.contractLinkError.set("Có hợp đồng không nhất quán với lượt giữ. Hãy kiểm tra danh sách hợp đồng.");
          return;
        }
        if (!matches.length && (eligibility?.eligible !== true || eligibility.roomStatus !== "RESERVED" ||
            eligibility.requiresHoldId !== true || eligibility.holdStatus !== "APPROVED" ||
            !this.matchesHold(eligibility, hold))) {
          this.contractLinkError.set("Phòng hoặc lượt giữ hiện không còn đủ điều kiện tạo hợp đồng.");
          return;
        }
        this.contractLink.set({ holdId: hold.id, existingId: matches[0]?.id ?? null });
      },
      error: () => {
        if (current()) this.contractLinkError.set("Chưa kiểm tra được hợp đồng của lượt giữ. Vui lòng thử lại.");
      },
    });
  }

  canOpenContract(): boolean {
    const link = this.contractLink();
    const hold = this.activeHold();
    // A create link is set only after Property confirms eligibility and Rental finds no contract for this hold.
    return this.canCheckContract() && !!hold && link?.holdId === hold.id && link.existingId === null;
  }

  canVerifyReceipt(): boolean {
    const row = this.receipt();
    const hold = this.activeHold();
    return (
      this.auth.role() === "OWNER" &&
      !this.unresolvedCollection() &&
      !this.intentStorageError() &&
      !!row &&
      (row.status === "REPORTED" || row.status === "CUSTOMER_CONFIRMED") &&
      !!hold &&
      this.canCollect(hold.id)
    );
  }
  holdId = "";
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
    if (
      this.auth.role() !== "OWNER" ||
      this.busy() ||
      this.receipt()?.id !== id
    )
      return;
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
      (this.linkedHoldId() === null || id === this.linkedHoldId()) &&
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
      this.linkedHoldId() !== null
        ? "Lượt giữ phòng không còn đủ điều kiện thu cọc. Hãy tải lại để kiểm tra trạng thái."
        : "Giữ phòng không còn đủ điều kiện thu cọc. Vui lòng chọn lượt giữ hợp lệ. Hệ thống không tự gửi lại yêu cầu thu tiền.",
    );
  }
  private refreshRejectedHold(id: string) {
    const session = this.sessionSignature();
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
          if (this.selectionCurrent(version, session))
            this.selectionBusy.set(false);
        }),
      )
      .subscribe({
        next: (eligibility) => {
          if (!this.selectionCurrent(version, session)) return;
          this.rememberEligibility(id, eligibility);
          const hold = this.historicalHolds().find((h) => h.id === id);
          if (hold && this.canCollect(id, eligibility))
            this.holds.update((rows) => [...rows, hold]);
        },
        error: () => {
          if (this.selectionCurrent(version, session))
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
    if (!this.syncSession()) return;
    const attempt = this.unresolvedCollection();
    if (!attempt || this.busy() || this.selectionBusy()) return;
    this.run(
      this.service.byHold(attempt.holdId).pipe(
        switchMap((rows) => {
          const receipt =
            Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
          if (
            !receipt ||
            typeof receipt.id !== "string" ||
            !this.validId(receipt.id) ||
            receipt.holdId !== attempt.holdId ||
            receipt.propertyId !== attempt.propertyId ||
            receipt.roomId !== attempt.roomId ||
            receipt.customerId !== attempt.customerId ||
            receipt.collectedBy !== attempt.principalId ||
            receipt.amount !== attempt.amount ||
            receipt.paymentMethod !== attempt.paymentMethod
          ) {
            return of(null);
          }
          const evidence = receipt.evidenceUrl ?? null;
          if (attempt.evidenceHash === null)
            return of(evidence === null ? receipt : null);
          return evidenceFingerprint(evidence).pipe(
            map((hash) => (hash === attempt.evidenceHash ? receipt : null)),
          );
        }),
      ),
      (receipt) => {
        if (!receipt) {
          this.unknownCollectionResult();
          return;
        }
        if (!this.resolveIntent(attempt)) return;
        if (
          this.linkedHoldId() !== null &&
          this.linkedHoldId() !== attempt.holdId
        ) {
          this.message.set(
            "Đã tìm thấy phiếu gốc của khoản thu trước. Lượt giữ phòng đang mở vẫn được giữ nguyên.",
          );
          return;
        }
        this.holdId = "";
        this.historyHoldId = attempt.holdId;
        this.selectedHoldId.set(attempt.holdId);
        this.receipts.set([receipt]);
        this.receipt.set(receipt);
        this.receiptId = receipt.id;
        this.amount = receipt.amount;
        this.method = receipt.paymentMethod;
        this.eligibility.set(null);
        this.audit.set(null);
        this.progressRequest?.unsubscribe();
        this.progressAudit.set(null);
        this.clearApprovalReadiness();
        this.confirmVerification.set(false);
        this.message.set(
          "Đã tìm thấy phiếu thu gốc và xác nhận kết quả khoản thu.",
        );
      },
      () => {
        this.unknownCollectionResult();
        return true;
      },
    );
  }
  create() {
    if (!this.syncSession()) return;
    if (this.busy() || this.selectionBusy()) return;
    this.restoreIntent();
    if (this.intentStorageError()) {
      this.unknownCollectionResult();
      return;
    }
    if (this.unresolvedCollection()) {
      this.unknownCollectionResult();
      return;
    }
    if (
      !this.validId(this.holdId) ||
      !Number.isSafeInteger(this.amount) ||
      (this.amount ?? 0) <= 0
    ) {
      this.error.set("Chọn lượt giữ phòng và nhập số tiền nguyên lớn hơn 0.");
      return;
    }
    if (this.evidenceUrl.trim().length > 500) {
      this.error.set("Đường dẫn chứng từ tối đa 500 ký tự.");
      return;
    }
    const id = this.holdId.trim();
    if (
      this.linkedHoldId() !== null &&
      (id !== this.linkedHoldId() ||
        this.activeHold()?.id !== id ||
        this.receipts().length ||
        this.selectionError())
    ) {
      this.error.set(
        "Chỉ có thể lập phiếu thu cho lượt giữ đã kiểm tra từ liên kết này.",
      );
      return;
    }
    const knownHold = this.historicalHolds().find((h) => h.id === id);
    if (
      (knownHold && knownHold.status !== "PENDING_VERIFICATION") ||
      (this.collectionEligibility.has(id) && !this.canCollect(id))
    ) {
      this.rejectCollection(id);
      return;
    }
    const request: CreateReceipt = {
      holdId: this.holdId.trim(),
      amount: this.amount!,
      paymentMethod: this.method,
      evidenceUrl: this.evidenceUrl.trim() || null,
    };
    const principalId = this.principal()!;
    const session = this.sessionSignature();
    let submitted = false;
    let attempt: ReceiptIntent | null = null;
    this.run(
      this.service.holdEligibility(id).pipe(
        switchMap((eligibility) => {
          if (session !== this.sessionSignature()) return EMPTY;
          this.rememberEligibility(id, eligibility);
          if (!this.canCollect(id, eligibility)) {
            this.rejectCollection(id);
            return EMPTY;
          }
          return evidenceFingerprint(request.evidenceUrl).pipe(
            switchMap((evidenceHash) => {
              if (session !== this.sessionSignature()) return EMPTY;
              try {
                attempt = this.intentStore.reserve({
                  principalId,
                  holdId: request.holdId,
                  amount: request.amount,
                  paymentMethod: request.paymentMethod,
                  propertyId: eligibility.propertyId,
                  roomId: eligibility.roomId,
                  customerId: eligibility.customerId,
                  evidenceHash,
                });
                this.savedIntent.set(attempt);
              } catch {
                this.restoreIntent();
                this.intentStorageError.set(true);
                this.error.set(
                  "Không lưu được trạng thái khoản thu an toàn. Chưa gửi yêu cầu thu tiền; kiểm tra bộ nhớ trình duyệt trước khi tiếp tục.",
                );
                return EMPTY;
              }
              submitted = true;
              return this.service.create(request);
            }),
          );
        }),
      ),
      (data) => {
        // Acknowledgement is displayed, but only a GET match resolves the durable journal.
        this.restoreIntent();
        const linked = this.activeHold();
        if (
          this.linkedHoldId() !== null &&
          (!linked || !this.matchesHold(data, linked))
        ) {
          this.unknownCollectionResult();
          return;
        }
        this.receipts.set([data]);
        this.receipt.set(data);
        this.receiptId = data.id;
        this.eligibility.set(null);
        this.message.set(
          data.paymentMethod === "CASH"
            ? "Đã lập phiếu thu. Hướng dẫn khách mở Biên nhận của tôi để xác nhận đã giao tiền mặt."
            : "Đã lập phiếu thu. Chủ trọ cần xác minh khoản chuyển khoản.",
        );
      },
      (error) => {
        if (submitted && attempt) {
          // Payment create throws these before insert; unchecked exception rolls back its transaction.
          const noMutation =
            (error.status === 400 &&
              error.error?.code === "INVALID_RECEIPT_REQUEST") ||
            (error.status === 409 &&
              [
                "INVALID_HOLD_STATUS",
                "INVALID_ROOM_STATUS",
                "HOLD_EXPIRED",
                "HOLD_NOT_ELIGIBLE",
              ].includes(error.error?.code));
          if (!noMutation) {
            this.unknownCollectionResult();
            return true;
          }
          if (!this.resolveIntent(attempt)) return true;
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
    if (this.busy() || this.selectionBusy() || !this.checkId()) return;
    this.confirmVerification.set(false);
    this.eligibility.set(null);
    const id = this.receiptId.trim();
    this.run(this.service.eligibility(id), (data) => {
      if (!this.acceptEligibility(id, data)) return;
      this.eligibility.set(data);
      if (data.status === "CUSTOMER_CONFIRMED")
        this.customerConfirmation.set(id);
      this.message.set("Đã kiểm tra điều kiện sử dụng phiếu thu cho hợp đồng.");
    });
  }
  requestVerification() {
    if (
      this.busy() ||
      this.selectionBusy() ||
      !this.checkId() ||
      this.auth.role() !== "OWNER"
    )
      return;
    if (this.unresolvedCollection() || this.intentStorageError()) return;
    if (this.activeHold() && !this.canVerifyReceipt()) return;
    this.confirmVerification.set(false);
    this.eligibility.set(null);
    const id = this.receiptId.trim();
    this.run(this.service.eligibility(id), (data) => {
      if (!this.acceptEligibility(id, data)) return;
      this.eligibility.set(data);
      if (data.status !== "REPORTED" && data.status !== "CUSTOMER_CONFIRMED") {
        this.message.set(
          "Phiếu không cần hoặc không cho phép xác minh ở trạng thái hiện tại.",
        );
        return;
      }
      if (data.status === "CUSTOMER_CONFIRMED")
        this.customerConfirmation.set(id);
      this.verificationReceiptId = id;
      this.confirmVerification.set(true);
      afterNextRender(
        { write: () => this.verificationPrompt()?.nativeElement.focus() },
        { injector: this.injector },
      );
    });
  }
  verify() {
    if (
      this.busy() ||
      !this.confirmVerification() ||
      this.unresolvedCollection() ||
      this.intentStorageError() ||
      this.auth.role() !== "OWNER" ||
      this.verificationReceiptId !== this.receiptId.trim() ||
      !this.checkId()
    )
      return;
    this.confirmVerification.set(false);
    this.eligibility.set(null);
    this.run(this.service.verify(this.receiptId.trim()), (data) => {
      const hold = this.activeHold();
      if (
        this.linkedHoldId() !== null &&
        (!hold || !this.matchesHold(data, hold) || data.id !== this.receiptId)
      ) {
        this.error.set("Kết quả xác minh không khớp với phiếu thu đang mở.");
        return;
      }
      this.receipt.set(data);
      this.receipts.update((rows) =>
        rows.map((row) => (row.id === data.id ? data : row)),
      );
      if (data.status === "OWNER_VERIFIED") {
        this.message.set("Đã xác minh tiền thực nhận.");
        this.loadReceiptProgress();
        this.loadApprovalReadiness();
      }
    });
  }
  private acceptEligibility(id: string, data: RentalEligibility): boolean {
    if (this.receiptId.trim() !== id) return false;
    const hold = this.activeHold();
    if (
      this.linkedHoldId() !== null &&
      (!hold || data.receiptId !== id || !this.matchesHold(data, hold))
    ) {
      this.error.set("Phiếu thu không khớp với lượt giữ phòng đang mở.");
      return false;
    }
    return true;
  }
  private checkId() {
    if (
      this.validId(this.receiptId) &&
      (this.linkedHoldId() === null ||
        this.receipts().some((row) => row.id === this.receiptId))
    )
      return true;
    this.error.set("Chọn phiếu thu hợp lệ để tiếp tục.");
    return false;
  }
  private run<T>(
    source: Observable<T>,
    success: (data: T) => void,
    handledError?: (error: any) => boolean,
  ) {
    if (!this.syncSession()) return;
    const session = this.sessionSignature();
    this.busy.set(true);
    this.error.set("");
    this.message.set("");
    this.request = source
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (session === this.sessionSignature()) this.busy.set(false);
        }),
      )
      .subscribe({
        next: (value) => {
          if (session === this.sessionSignature()) success(value);
        },
        error: (error) => {
          if (session !== this.sessionSignature()) return;
          if (handledError?.(error)) return;
          const code = error.error?.code;
          const messages: Record<string, string> = {
            FORBIDDEN: "Bạn không có quyền thực hiện thao tác này.",
            PROPERTY_FORBIDDEN: "Bạn chưa được phân công quản lý khu trọ này.",
            RECEIPT_NOT_FOUND: "Không tìm thấy phiếu thu đã chọn.",
            HOLD_NOT_FOUND: "Không tìm thấy lượt giữ phòng liên kết.",
            RECEIPT_ALREADY_EXISTS:
              "Lượt giữ đã có phiếu thu với thông tin khác.",
            HOLD_NOT_ELIGIBLE:
              "Lượt giữ phòng không còn đủ điều kiện xác minh.",
            HOLD_EXPIRED: "Lượt giữ phòng đã hết hạn.",
            INVALID_HOLD_STATUS: "Trạng thái giữ phòng chưa cho phép thu cọc.",
            INVALID_ROOM_STATUS: "Trạng thái phòng chưa cho phép thu cọc.",
            INVALID_RECEIPT_STATUS: "Trạng thái phiếu không cho phép xác minh.",
            PROPERTY_SERVICE_UNAVAILABLE:
              "Không kết nối được dịch vụ quản lý phòng. Vui lòng thử lại sau.",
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
