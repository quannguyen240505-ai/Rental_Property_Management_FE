import { RentalDatePipe, formatRentalDate, parseVietnameseDate } from "../rental-date";
import { TENANT_ROLE_PROMOTION_ENABLED } from "../../../core/config/tenant-role.config";
import { DRAFT_MANAGEMENT_ENABLED } from "../draft-management.config";
import { ContractDepositTopupComponent } from "../../payment/contract-deposit-topup.component";
import { distinctUntilChanged, finalize, forkJoin, map, of } from "rxjs";
import { DemoDataService } from "../../../shared/demo-data.service";
import { formatVnd } from "../../../shared/vnd-money.directive";
import { PricingService } from "../../pricing/pricing.service";
import { PricingPolicy } from "../../pricing/pricing.model";
import { RoomService } from "../../rooms/room.service";
import { PaymentService, DepositReceipt } from "../../payment/payment.service";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { HttpErrorResponse } from "@angular/common/http";
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  OnInit,
  Injector,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { ActivatedRoute, RouterLink } from "@angular/router";

import {
  RentalContract,
  ApplicableFeesPreview,
  ConfirmApplicableFeesRequest,
  OccupancyIntervalRecord,
  BillingPeriodRecord,
  AppliedDepositReceipt,
  DepositSummary,
  CheckoutRequest,
  CheckoutSettlement,
  UpdateDraftContractRequest,
} from "../rental.model";
import { RentalService } from "../rental.service";

const FEES: Record<string, string> = {
  ELECTRICITY: "Điện", WATER: "Nước", INTERNET_WASTE: "Internet và rác",
  PARKING: "Phí gửi xe", CLEANING: "Phí vệ sinh",
};
const FEE_UNITS: Record<string, string> = {
  KWH: "kWh", M3: "m³", PERSON_MONTH: "Người/tháng", ROOM_MONTH: "Phòng/tháng",
};

@Component({
  selector: "app-contract-detail",
  standalone: true,
  imports: [
    RentalDatePipe,
    CommonModule,
    FormsModule,
    RouterLink,
    ContractDepositTopupComponent,
  ],
  templateUrl: "./contract-detail.html",
  styleUrls: ["./contract-deposit-controls.css", "./contract-detail.css"],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ContractDetail implements OnInit {
  private readonly rentalService = inject(RentalService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  private data = inject(DemoDataService);
  private rooms = inject(RoomService);
  private payment = inject(PaymentService);
  readonly availableReceipts = signal<DepositReceipt[]>([]);
  private readonly verifiedHoldAmount = signal<number | null>(null);
  private readonly topupPanel = viewChild(ContractDepositTopupComponent);
  readonly verifiedDepositAmount = computed(() => {
    const contract = this.contract();
    const topups = this.topupPanel();
    if (!contract || topups?.contractId !== contract.id) return null;
    const hold = contract.holdId ? this.verifiedHoldAmount() : 0;
    const topup = topups.verifiedAmount();
    return hold === null || topup === null ? null : hold + topup;
  });
  readonly appliedReceipts = signal<readonly AppliedDepositReceipt[]>([]);
  private readonly appliedReceiptIds = computed(() =>
    new Set(this.appliedReceipts().map((receipt) => receipt.receiptId)));
  readonly appliedHoldReceipts = computed(() => this.appliedReceipts().filter((entry) =>
    entry.sourceType === "HOLD" ||
    (entry.sourceType === "UNKNOWN" && this.availableReceipts().some((receipt) => receipt.id === entry.receiptId)),
  ));
  readonly hasAppliedTopups = computed(() =>
    this.appliedReceipts().some((entry) => entry.sourceType === "TOPUP"));
  readonly unclassifiedAppliedReceipts = computed(() => this.appliedReceipts().filter((entry) =>
    entry.sourceType === "UNKNOWN" && !this.appliedHoldReceipts().includes(entry),
  ));
  readonly selectableReceipts = computed(() => {
    const remaining = this.currentDeposit()?.depositRemaining;
    return this.availableReceipts().filter((receipt) =>
      !this.appliedReceiptIds().has(receipt.id) && remaining !== undefined &&
      receipt.amount > 0 && receipt.amount <= remaining);
  });
  readonly topupBusy = computed(() => this.topupPanel()?.busy() ?? false);
  readonly applying = signal(false);
  readonly receiptLoading = signal(false);
  readonly receiptError = signal("");
  readonly receiptSuccess = signal("");
  readonly roomName = signal("");
  readonly tenantName = signal("");
  readonly tenantUserId = signal("");

  // Applicable Fees Preview & Confirm
  readonly tenantPromotionEnabled = inject(TENANT_ROLE_PROMOTION_ENABLED);
  readonly feeName = (code: string) => (FEES[code] ?? code);
  readonly feeUnit = (code: string) => (FEE_UNITS[code] ?? code);
  readonly confirmedFeeMoney = (amount: string) => /^\d{1,19}$/.test(amount) ? formatVnd(BigInt(amount)) : "—";
  private readonly injector = inject(Injector);
  private readonly propertyId = signal("");
  readonly feePolicy = signal<PricingPolicy | null>(null);
  readonly feePolicyLoading = signal(false);
  readonly canLoadFeePolicy = computed(() => !!this.propertyId() && !this.feePolicyLoading());
  readonly commonFeeCodes = ["ELECTRICITY", "WATER", "INTERNET_WASTE", "PARKING", "CLEANING"] as const;
  readonly feeChoices = computed<readonly string[]>(() => this.feePolicy()?.items.map((fee) => fee.chargeCode) ?? this.commonFeeCodes);
  readonly selectedFeeCodes = signal<string[]>(["ELECTRICITY", "WATER"]);
  readonly customFeeCodesInput = signal("");
  readonly feesPreview = signal<ApplicableFeesPreview | null>(null);
  readonly confirmedFeeDetails = computed(() => {
    const contract = this.contract();
    return contract?.applicableFeesStatus === "CONFIRMED" ? contract.applicableFeesPricingSnapshot ?? null : null;
  });
  readonly feesPreviewing = signal(false);
  readonly feesConfirming = signal(false);
  readonly feesBusy = computed(() => this.feesPreviewing() || this.feesConfirming());
  readonly feesError = signal("");
  readonly feesSuccess = signal("");

  // Occupancy & Billing Context Certification
  readonly occupancyIntervals = signal<OccupancyIntervalRecord[]>([]);
  readonly primaryOccupancyOpen = computed(() =>
    this.occupancyIntervals().some((row) => row.primary && !row.occupiedToExclusive),
  );
  readonly occupancyLoading = signal(false);
  readonly occupancyError = signal("");
  readonly occupancySuccess = signal("");
  readonly occupancySaving = signal(false);
  readonly occupancyRole = signal<"primary" | "co">("primary");
  readonly coOccupantId = signal("");
  readonly occupancyFrom = signal("");
  readonly occupancyTo = signal("");
  readonly closingIntervalId = signal<string | null>(null);
  readonly closeDateInput = signal("");
  readonly closingBusy = signal(false);

  readonly billingPeriods = signal<BillingPeriodRecord[]>([]);
  readonly periodsLoading = signal(false);
  readonly periodsError = signal("");
  readonly certifyingPeriod = signal<number | null>(null);
  readonly certificationNote = signal("");
  readonly certifyError = signal("");
  readonly certifySuccess = signal("");
  selectedReceipt = "";
  readonly money = formatVnd;
  readonly statusLabel = {
    DRAFT: "Bản nháp",
    ACTIVE: "Đang hiệu lực",
    ENDED: "Đã kết thúc",
    COMPLETED: "Đã hoàn tất",
    CANCELLED: "Đã hủy",
  };
  loadReceipts() {
    const c = this.contract();
    if (!c || this.receiptLoading() || this.applying()) return;
    const epoch = this.contractLoadEpoch;
    const isCurrent = () => epoch === this.contractLoadEpoch && this.contract()?.id === c.id;
    this.availableReceipts.set([]);
    this.verifiedHoldAmount.set(null);
    this.selectedReceipt = "";
    this.receiptLoading.set(true);
    this.receiptError.set("");
    forkJoin({
      room: this.rooms.getById(c.roomId),
      tenant: this.data.tenant(c.tenantProfileId),
      receipts: (c.status === "DRAFT" || c.status === "ACTIVE") && c.holdId ? this.payment.byHold(c.holdId) : of([]),
    })
      .pipe(
        map(({ room, tenant, receipts }) => ({
          room,
          tenant,
          receipts: receipts.filter((receipt) =>
            receipt.status === "OWNER_VERIFIED" && receipt.holdId === c.holdId &&
            receipt.roomId === c.roomId && receipt.propertyId === room.propertyId &&
            receipt.customerId === tenant.userId),
        })),
        takeUntilDestroyed(this.destroyRef),
        finalize(() => { if (isCurrent()) this.receiptLoading.set(false); }),
      )
      .subscribe({
        next: ({ room, tenant, receipts }) => {
          if (!isCurrent()) return;
          this.propertyId.set(room.propertyId);
          this.roomName.set(room.code + " — " + room.title);
          this.tenantName.set(tenant.fullName);
          this.tenantUserId.set(tenant.userId || "");
          this.availableReceipts.set(receipts);
          this.verifiedHoldAmount.set(receipts.reduce((sum, receipt) => sum + receipt.amount, 0));
        },
        error: () => {
          if (!isCurrent()) return;
          this.receiptError.set(
            "Không tải được phiếu thu đã xác minh. Kiểm tra Payment, Property và hồ sơ người thuê.",
          );
        },
      });
  }
  applyDeposit() {
    const c = this.contract();
    const receipt = this.selectableReceipts().find(
      (r) => r.id === this.selectedReceipt,
    );
    if (
      !c ||
      c.status !== "DRAFT" ||
      !c.holdId || receipt?.holdId !== c.holdId ||
      this.applying() || this.receiptLoading() || this.depositLoading() || this.topupBusy() ||
      this.activating()
    )
      return;
    if (
      !window.confirm(
        "Áp dụng phiếu thu " +
          this.money(receipt.amount) +
          " đ vào hợp đồng này?",
      )
    )
      return;
    this.applying.set(true);
    this.receiptError.set("");
    this.receiptSuccess.set("");
    this.rentalService
      .applyDeposit(c.id, receipt.id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.applying.set(false)),
      )
      .subscribe({
        next: (summary) => {
          if (this.contract()?.id !== c.id) return;
          if (summary?.contractId !== c.id) {
            this.receiptError.set("Phản hồi chưa xác nhận được khoản cọc. Hãy đối chiếu số dư.");
            this.loadDepositSummary(c.id);
            return;
          }
          this.selectedReceipt = "";
          this.receiptSuccess.set("Đã áp dụng phiếu thu.");
          this.loadDepositSummary(c.id);
        },
        error: (e: HttpErrorResponse) => {
          if (this.contract()?.id !== c.id) return;
          this.receiptError.set(
            e.error?.detail ||
              e.error?.message ||
              "Không áp dụng được phiếu. Kiểm tra xác minh, lượt giữ và số cọc còn thiếu.",
          );
          if (e.status === 0 || e.status === 408 || e.status >= 500) {
            this.loadDepositSummary(c.id);
          }
        },
      });
  }
  readonly contract = signal<RentalContract | null>(null);
  readonly loading = signal(false);
  readonly errorMessage = signal("");
  readonly depositSummary = signal<DepositSummary | null>(null);
  readonly currentDeposit = computed(() => {
    const summary = this.depositSummary();
    return summary?.contractId === this.contract()?.id ? summary : null;
  });
  readonly depositProgress = computed(() => {
    const summary = this.currentDeposit();
    if (!summary) return 0;
    return summary.depositRequired > 0
      ? Math.max(0, Math.min(100, Math.round(100 * summary.depositApplied / summary.depositRequired)))
      : summary.depositRemaining === 0 ? 100 : 0;
  });
  readonly activationBlock = computed(() => {
    const item = this.contract();
    if (item?.status !== "DRAFT") return "Hợp đồng phải ở trạng thái bản nháp.";
    if (item.applicableFeesStatus === "UNSPECIFIED") {
      return "Chưa xác nhận phí áp dụng cho hợp đồng. Hãy xem trước và xác nhận phí áp dụng trước khi kích hoạt.";
    }
    if (this.depositLoading()) return "Đang kiểm tra số dư tiền cọc.";
    if (this.applying() || this.topupBusy()) return "Chờ thao tác tiền cọc hoàn tất.";
    const summary = this.currentDeposit();
    if (!summary) return "Cần tải được số dư tiền cọc của hợp đồng.";
    if (summary.depositRemaining > 0) return "Còn thiếu " + this.money(summary.depositRemaining) + " VNĐ tiền cọc đã áp dụng.";
    return summary.depositRemaining === 0 ? "" : "Số dư cần được đối chiếu lại.";
  });

  onTopupApplied(summary: DepositSummary): void {
    if (summary.contractId === this.contract()?.id) this.loadDepositSummary(summary.contractId);
  }
  readonly depositLoading = signal(false);
  readonly depositError = signal("");
  readonly activating = signal(false);
  readonly activateError = signal("");

  readonly draftManagementEnabled = inject(DRAFT_MANAGEMENT_ENABLED);
  private contractLoadEpoch = 0;

  readonly editingDraft = signal(false);
  readonly draftSaving = signal(false);
  readonly draftCancelling = signal(false);
  readonly draftReconciling = signal(false);
  readonly draftReloadRequired = signal(false);
  readonly draftBusy = computed(() =>
    this.draftSaving() || this.draftCancelling() || this.draftReconciling());
  readonly draftError = signal("");
  readonly draftSuccess = signal("");
  readonly editStartDate = signal("");
  readonly editEndDate = signal("");
  readonly editRentAmount = signal("");
  readonly editDepositRequired = signal("");

  readonly draftActionBlock = computed(() => {
    if (!this.draftManagementEnabled) {
      return "Tính năng sửa/hủy hợp đồng nháp hiện đang tắt để bảo vệ an toàn tiền cọc liên dịch vụ.";
    }
    const item = this.contract();
    if (!item || item.status !== "DRAFT") return "Chỉ hợp đồng nháp mới được sửa hoặc hủy.";
    if (this.draftReconciling()) return "Đang tải lại hợp đồng để đối chiếu trạng thái…";
    if (this.draftReloadRequired()) {
      return "Chưa đối chiếu được trạng thái mới nhất của hợp đồng. Vui lòng tải lại hợp đồng trước khi thao tác.";
    }
    if (typeof item.version !== "number") return "Thiếu thông tin phiên bản hợp đồng. Vui lòng tải lại trang.";
    if (item.holdId) return "Hợp đồng đang gắn lượt giữ phòng (Hold). Không tự sửa hoặc hủy — cần phối hợp xử lý Hold trước.";
    if (this.depositLoading()) return "Đang kiểm tra sổ tiền cọc của hợp đồng…";
    if (this.depositError()) return "Chưa xác minh được sổ tiền cọc. Vui lòng tải lại số dư trước khi sửa hoặc hủy.";
    const summary = this.currentDeposit();
    if (!summary) return "Chưa tải được sổ tiền cọc của hợp đồng.";
    if (this.appliedReceipts().length > 0 || summary.depositApplied > 0) {
      return "Hợp đồng đã có tiền cọc áp dụng. Không được tự sửa hoặc hủy trực tiếp.";
    }
    const topups = this.topupPanel();
    if (!topups || topups.contractId !== item.id) {
      return "Đang khởi tạo đối chiếu phiếu thu cọc bổ sung từ Payment…";
    }
    if (topups.loading()) return "Đang kiểm tra phiếu thu cọc bổ sung từ Payment…";
    if (topups.error()) return "Chưa xác minh được phiếu thu cọc bổ sung từ Payment. Không thể sửa hoặc hủy.";
    if (topups.verifiedAmount() === null) {
      return "Chưa tải xong danh sách phiếu thu cọc bổ sung từ Payment.";
    }
    if (topups.receipts().length > 0) {
      return "Đã có phiếu thu cọc bổ sung bên Payment (kể cả chưa áp dụng vào sổ cọc Rental). Không được tự sửa hoặc hủy trực tiếp.";
    }
    return "";
  });

  readonly draftEditBlock = computed(() => {
    const base = this.draftActionBlock();
    if (base) return base;
    const item = this.contract();
    if (item && item.applicableFeesStatus && item.applicableFeesStatus !== "UNSPECIFIED") {
      return "Hợp đồng đã có bản ghi xác nhận phí áp dụng nên không thể sửa điều khoản trực tiếp.";
    }
    return "";
  });
  readonly checkoutDate = signal("");
  readonly checkoutDateIso = computed(() => parseVietnameseDate(this.checkoutDate()));
  readonly usedRoomOnCheckoutDate = signal<boolean | null>(null);
  readonly checkoutNotes = signal("");

  readonly checkingOut = signal(false);
  readonly checkoutError = signal("");
  readonly checkoutSuccess = signal("");
  readonly settlementLoading = signal(false);
  readonly settlementError = signal("");

  readonly settlement = signal<CheckoutSettlement | null>(null);

  ngOnInit(): void {
    (this.route.paramMap ?? of(this.route.snapshot.paramMap))
      .pipe(map((params) => params.get("id")), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((id) => {
        if (id) this.loadContract(id);
        else this.errorMessage.set("Không tìm thấy mã hợp đồng.");
      });
  }

  loadContract(id: string): void {
    const epoch = ++this.contractLoadEpoch;
    const isCurrent = () => epoch === this.contractLoadEpoch;
    ++this.depositRequest;
    this.depositLoading.set(false);
    this.loading.set(true);
    this.errorMessage.set("");
    this.contract.set(null);
    this.roomName.set("");
    this.tenantName.set("");
    this.tenantUserId.set("");
    this.settlement.set(null);
    this.settlementLoading.set(false);
    this.settlementError.set("");
    this.receiptLoading.set(false);
    this.availableReceipts.set([]);
    this.verifiedHoldAmount.set(null);
    this.depositSummary.set(null);
    this.appliedReceipts.set([]);
    this.editingDraft.set(false);
    this.draftSaving.set(false);
    this.draftCancelling.set(false);
    this.draftReconciling.set(false);
    this.draftReloadRequired.set(false);
    this.draftError.set("");
    this.draftSuccess.set("");
    this.feesPreview.set(null);
    this.propertyId.set("");
    this.feePolicy.set(null);
    this.feesError.set("");
    this.feesSuccess.set("");
    this.occupancyIntervals.set([]);
    this.occupancyError.set("");
    this.occupancySuccess.set("");
    this.closingIntervalId.set(null);
    this.billingPeriods.set([]);
    this.periodsError.set("");
    this.certifyError.set("");
    this.certifySuccess.set("");

    this.rentalService
      .getContractById(id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => { if (isCurrent()) this.loading.set(false); }),
      )
      .subscribe({
        next: (data) => {
          if (!isCurrent()) return;
          if (data.id !== id) {
            this.errorMessage.set("Phản hồi không khớp hợp đồng đang xem. Vui lòng tải lại.");
            return;
          }
          this.contract.set(data);
          this.loadReceipts();
          this.loadDepositSummary(data.id);

          if (data.status === "ACTIVE" || data.status === "ENDED") {
            this.loadSettlement(data.id);
            this.loadOccupancy(data.id);
            this.loadBillingPeriods(data.id);
          }
        },
        error: (error: HttpErrorResponse) => {
          if (!isCurrent()) return;
          if (error.status === 404) {
            this.errorMessage.set("Không tìm thấy hợp đồng.");
          } else if (error.status === 401) {
            this.errorMessage.set("Phiên đăng nhập đã hết hạn.");
          } else if (error.status === 403) {
            this.errorMessage.set("Bạn không có quyền xem hợp đồng.");
          } else if (error.status === 0) {
            this.errorMessage.set("Không thể kết nối Backend.");
          } else {
            this.errorMessage.set("Không thể tải chi tiết hợp đồng.");
          }
        },
      });
  }
  private depositRequest = 0;

  loadDepositSummary(id: string): void {
    const request = ++this.depositRequest;
    const current = () => request === this.depositRequest;
    this.depositLoading.set(true);
    this.depositError.set("");

    this.rentalService
      .getAppliedDeposits(id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => { if (current()) this.depositLoading.set(false); }),
      )
      .subscribe({
        next: (data) => {
          if (!current() || (this.contract() && this.contract()?.id !== id)) return;
          if (data?.summary?.contractId !== id || !Array.isArray(data?.receipts)) {
            this.clearDepositRead();
            return;
          }
          this.depositSummary.set(data.summary);
          this.appliedReceipts.set(data.receipts);
        },
        error: () => {
          if (current()) this.clearDepositRead();
        },
      });
  }

  private clearDepositRead(): void {
    this.depositSummary.set(null);
    this.appliedReceipts.set([]);
    this.depositError.set("Không thể tải sổ tiền cọc của hợp đồng.");
  }

  openDraftEdit(): void {
    const current = this.contract();
    if (!current || this.draftBusy() || this.activating() || this.applying() || this.topupBusy() || this.draftEditBlock()) {
      return;
    }
    this.editStartDate.set(formatRentalDate(current.startDate));
    this.editEndDate.set(formatRentalDate(current.endDate));
    this.editRentAmount.set(String(current.rentAmount));
    this.editDepositRequired.set(String(current.depositRequired));
    this.draftError.set("");
    this.draftSuccess.set("");
    this.editingDraft.set(true);
  }

  cancelDraftEdit(): void {
    if (this.draftSaving()) return;
    this.editingDraft.set(false);
    this.draftError.set("");
  }

  saveDraftEdit(): void {
    const current = this.contract();
    if (!current || this.draftBusy() || this.activating() || this.applying() || this.topupBusy() || this.draftEditBlock()) {
      return;
    }
    const startDate = parseVietnameseDate(this.editStartDate());
    const endDate = parseVietnameseDate(this.editEndDate());
    if (!startDate || !endDate) {
      this.draftError.set("Vui lòng nhập ngày hợp lệ theo định dạng dd/MM/yyyy.");
      return;
    }
    if (endDate <= startDate) {
      this.draftError.set("Ngày kết thúc phải sau ngày bắt đầu.");
      return;
    }
    const rentAmount = this.parseWholeAmount(this.editRentAmount());
    const depositRequired = this.parseWholeAmount(this.editDepositRequired());
    if (rentAmount === null || depositRequired === null) {
      this.draftError.set("Tiền thuê và tiền cọc phải là số nguyên không âm.");
      return;
    }
    if (typeof current.version !== "number") {
      this.draftError.set("Thiếu thông tin phiên bản hợp đồng. Vui lòng tải lại trang.");
      return;
    }

    const confirmed = window.confirm(
      "Xác nhận cập nhật điều khoản hợp đồng nháp?\n\n" +
        `Ngày bắt đầu: ${formatRentalDate(startDate)}\n` +
        `Ngày kết thúc: ${formatRentalDate(endDate)}\n` +
        `Tiền thuê: ${this.money(rentAmount)} VNĐ\n` +
        `Tiền cọc yêu cầu: ${this.money(depositRequired)} VNĐ`,
    );
    if (!confirmed) return;

    const payload: UpdateDraftContractRequest = {
      expectedVersion: current.version,
      startDate,
      endDate,
      rentAmount,
      depositRequired,
    };

    this.draftSaving.set(true);
    this.draftError.set("");
    this.draftSuccess.set("");

    const targetId = current.id;
    const epoch = this.contractLoadEpoch;
    const isCurrent = () => epoch === this.contractLoadEpoch && this.contract()?.id === targetId;

    this.rentalService
      .updateDraft(targetId, payload)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => { if (isCurrent()) this.draftSaving.set(false); }),
      )
      .subscribe({
        next: (updated) => {
          if (!isCurrent()) return;
          if (updated?.id !== targetId) {
            this.draftReloadRequired.set(true);
            this.draftError.set("Phản hồi cập nhật không khớp hợp đồng hiện tại. Vui lòng tải lại hợp đồng.");
            this.refreshContractAfterConflict(targetId, epoch);
            return;
          }
          this.contract.set(updated);
          this.editingDraft.set(false);
          this.feesPreview.set(null);
          this.feePolicy.set(null);
          this.feesSuccess.set("");
          this.draftSuccess.set("Đã cập nhật điều khoản hợp đồng nháp.");
          this.loadDepositSummary(updated.id);
        },
        error: (error: HttpErrorResponse) => {
          if (!isCurrent()) return;
          this.handleDraftMutationError(error, targetId, epoch, "Không thể cập nhật hợp đồng nháp.");
        },
      });
  }

  cancelDraft(): void {
    const current = this.contract();
    if (!current || this.draftBusy() || this.activating() || this.applying() || this.topupBusy() || this.draftActionBlock()) {
      return;
    }
    if (typeof current.version !== "number") {
      this.draftError.set("Thiếu thông tin phiên bản hợp đồng. Vui lòng tải lại trang.");
      return;
    }

    const confirmed = window.confirm(
      "Bạn có chắc chắn muốn hủy hợp đồng nháp này?\n\n" +
        "Bản ghi lịch sử và mã yêu cầu tạo sẽ được giữ nguyên. Thao tác này không tự hoàn tiền hoặc giải phóng Hold.",
    );
    if (!confirmed) return;

    this.draftCancelling.set(true);
    this.draftError.set("");
    this.draftSuccess.set("");

    const targetId = current.id;
    const epoch = this.contractLoadEpoch;
    const isCurrent = () => epoch === this.contractLoadEpoch && this.contract()?.id === targetId;

    this.rentalService
      .cancelDraft(targetId, { expectedVersion: current.version })
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => { if (isCurrent()) this.draftCancelling.set(false); }),
      )
      .subscribe({
        next: (updated) => {
          if (!isCurrent()) return;
          if (updated?.id !== targetId) {
            this.draftReloadRequired.set(true);
            this.draftError.set("Phản hồi hủy không khớp hợp đồng hiện tại. Vui lòng tải lại hợp đồng.");
            this.refreshContractAfterConflict(targetId, epoch);
            return;
          }
          this.contract.set(updated);
          this.editingDraft.set(false);
          this.feesPreview.set(null);
          this.draftSuccess.set("Đã hủy hợp đồng nháp.");
        },
        error: (error: HttpErrorResponse) => {
          if (!isCurrent()) return;
          this.handleDraftMutationError(error, targetId, epoch, "Không thể hủy hợp đồng nháp.");
        },
      });
  }

  private parseWholeAmount(raw: string): number | null {
    const cleaned = raw.trim();
    if (!/^\d+$/.test(cleaned)) return null;
    const value = Number(cleaned);
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }

  private handleDraftMutationError(
    error: HttpErrorResponse,
    contractId: string,
    epoch: number,
    fallback: string,
  ): void {
    const code = error.error?.message || error.error?.detail || "";
    if (error.status === 401) {
      this.draftError.set("Phiên đăng nhập đã hết hạn.");
      return;
    }
    if (error.status === 403) {
      this.draftError.set("Chỉ chủ sở hữu (OWNER) mới có quyền sửa hoặc hủy hợp đồng nháp.");
      return;
    }
    if (error.status === 400) {
      this.draftError.set(code || "Dữ liệu không hợp lệ.");
      return;
    }
    if (error.status === 503 && code === "DRAFT_MANAGEMENT_DISABLED") {
      this.draftError.set("Tính năng sửa/hủy hợp đồng nháp hiện đang tạm khóa từ hệ thống.");
      return;
    }
    if (error.status === 409) {
      this.draftError.set(this.mapDraftConflictMessage(code));
      this.refreshContractAfterConflict(contractId, epoch);
      return;
    }
    if (error.status === 0 || error.status === 408 || error.status >= 500) {
      this.draftError.set(
        "Chưa xác định được kết quả thao tác do lỗi mạng hoặc máy chủ. Hệ thống đang tải lại hợp đồng để đối chiếu trước khi thao tác tiếp.",
      );
      this.refreshContractAfterConflict(contractId, epoch);
      return;
    }
    this.draftError.set(fallback);
  }

  private refreshContractAfterConflict(contractId: string, epoch: number = this.contractLoadEpoch): void {
    const isCurrent = () => epoch === this.contractLoadEpoch && this.contract()?.id === contractId;
    this.draftReconciling.set(true);
    this.rentalService
      .getContractById(contractId)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => { if (epoch === this.contractLoadEpoch) this.draftReconciling.set(false); }),
      )
      .subscribe({
        next: (fresh) => {
          if (!isCurrent()) return;
          if (fresh?.id !== contractId) {
            this.draftReloadRequired.set(true);
            this.draftError.set("Dữ liệu tải lại không khớp hợp đồng hiện tại. Vui lòng tải lại trang.");
            return;
          }
          const prevStart = this.contract()?.startDate;
          this.draftReloadRequired.set(false);
          this.contract.set(fresh);
          if (fresh.status !== "DRAFT") this.editingDraft.set(false);
          if (prevStart && fresh.startDate !== prevStart) {
            this.feesPreview.set(null);
            this.feePolicy.set(null);
          }
          this.loadDepositSummary(fresh.id);
        },
        error: () => {
          if (!isCurrent()) return;
          this.draftReloadRequired.set(true);
          this.draftError.set(
            "Không thể tải lại trạng thái mới nhất của hợp đồng sau xung đột/lỗi mạng. Vui lòng tải lại hợp đồng trước khi thao tác tiếp.",
          );
        },
      });
  }

  private mapDraftConflictMessage(code: string): string {
    switch (code) {
      case "CONTRACT_VERSION_CONFLICT":
        return "Hợp đồng đã bị thay đổi bởi thao tác khác. Đã tải lại dữ liệu mới nhất — vui lòng kiểm tra trước khi thao tác lại.";
      case "CONTRACT_ALREADY_CANCELLED":
        return "Hợp đồng nháp này đã được hủy trước đó.";
      case "DRAFT_ONLY_EDIT_ALLOWED":
        return "Chỉ hợp đồng ở trạng thái DRAFT mới được phép chỉnh sửa.";
      case "DRAFT_ONLY_CANCEL_ALLOWED":
        return "Chỉ hợp đồng ở trạng thái DRAFT mới được phép hủy.";
      case "DRAFT_HAS_LINKED_HOLD":
        return "Hợp đồng đang liên kết lượt giữ phòng (Hold). Không được tự sửa hoặc hủy — cần phối hợp xử lý Hold.";
      case "DRAFT_HAS_APPLIED_DEPOSIT":
        return "Hợp đồng đã có tiền cọc áp dụng. Không được tự sửa hoặc hủy trực tiếp.";
      case "DRAFT_HAS_PAYMENT_TOPUP_RECEIPT":
        return "Đã có phiếu thu cọc bổ sung bên Payment (kể cả chưa áp dụng vào sổ cọc Rental). Không được tự sửa hoặc hủy trực tiếp.";
      case "DRAFT_HAS_FINANCIAL_RECORDS":
        return "Hợp đồng đã phát sinh dữ liệu tài chính nên không thể sửa hoặc hủy.";
      case "DRAFT_HAS_PENDING_ACTIVATION":
        return "Hợp đồng đang có yêu cầu kích hoạt nên không thể sửa hoặc hủy.";
      case "DRAFT_HAS_HISTORICAL_RECORDS":
        return "Hợp đồng đã có lịch sử cư trú, kỳ hóa đơn hoặc quyết toán nên không thể sửa hoặc hủy.";
      case "DRAFT_HAS_CONFIRMED_APPLICABLE_FEES":
        return "Hợp đồng đã xác nhận phí áp dụng nên không thể sửa điều khoản trực tiếp.";
      default:
        return code || "Không thể thực hiện thao tác trên hợp đồng nháp do xung đột trạng thái.";
    }
  }

  activateContract(): void {
    const current = this.contract();

    if (!current || this.activating() || this.draftBusy() || this.activationBlock()) {
      return;
    }

    const confirmed = window.confirm(
      "Bạn có chắc chắn muốn kích hoạt hợp đồng này?\n\n" +
        "Thao tác này sẽ thay đổi trạng thái hợp đồng trong hệ thống.",
    );

    if (!confirmed) {
      return;
    }

    const epoch = this.contractLoadEpoch;
    const isCurrent = () => epoch === this.contractLoadEpoch && this.contract()?.id === current.id;
    this.activating.set(true);
    this.activateError.set("");

    this.rentalService
      .activateContract(current.id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.activating.set(false)),
      )
      .subscribe({
        next: (updatedContract) => {
          if (!isCurrent()) return;
          if (updatedContract.id !== current.id) {
            this.activateError.set("Phản hồi chưa xác nhận được kết quả kích hoạt. Đang tải lại hợp đồng.");
            this.loadContract(current.id);
            return;
          }
          this.contract.set(updatedContract);
          this.loadDepositSummary(updatedContract.id);
          if (updatedContract.status === "ACTIVE") {
            this.loadOccupancy(updatedContract.id);
            this.loadBillingPeriods(updatedContract.id);
          }
        },
        error: (error: HttpErrorResponse) => {
          if (!isCurrent()) return;
          if (error.status === 400 || error.status === 409) {
            const raw = error.error?.detail || error.error?.message || "";
            this.activateError.set(this.mapActivationError(raw));
          } else if (error.status === 401) {
            this.activateError.set("Phiên đăng nhập đã hết hạn.");
          } else if (error.status === 403) {
            this.activateError.set("Bạn không có quyền kích hoạt hợp đồng.");
          } else if (error.status === 0 || error.status === 408 || error.status >= 500 ||
                     (error.status >= 200 && error.status < 300)) {
            this.activateError.set(
              "Chưa xác nhận được kết quả kích hoạt. Hãy đối chiếu trạng thái phòng và hợp đồng sau khi tải lại trước khi thử lại.",
            );
            this.loadContract(current.id);
          } else {
            this.activateError.set(
              "Kích hoạt hợp đồng thất bại. Vui lòng thử lại.",
            );
          }
        },
      });
  }

  checkoutContract(): void {
    const current = this.contract();

    // Chỉ hợp đồng ACTIVE mới được checkout
    if (!current || current.status !== "ACTIVE" || this.checkingOut() || this.settlement()) {
      return;
    }

    const date = this.checkoutDateIso();
    const usedRoomOnCheckoutDate = this.usedRoomOnCheckoutDate();
    const notes = this.checkoutNotes().trim();

    if (!date || date < current.startDate) {
      this.checkoutError.set("Ngày trả phòng không hợp lệ.");
      return;
    }

    if (usedRoomOnCheckoutDate === null) {
      this.checkoutError.set("Chọn tình trạng sử dụng phòng trong ngày trả.");
      return;
    }

    if (notes.length > 1000) {
      this.checkoutError.set("Ghi chú không được vượt quá 1000 ký tự.");
      return;
    }

    const confirmed = window.confirm(
      "Xác nhận trả phòng? Ngày trả và tình trạng sử dụng sẽ xác định ngày tính phí cuối cùng và được lưu cho quyết toán.",
    );

    if (!confirmed) return;

    const payload: CheckoutRequest = {
      checkoutDate: date,
      usedRoomOnCheckoutDate,
      notes: notes || null,
    };

    this.checkingOut.set(true);
    this.checkoutError.set("");
    this.checkoutSuccess.set("");

    this.rentalService
      .checkoutContract(current.id, payload)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.checkingOut.set(false)),
      )
      .subscribe({
        next: (result) => {
          if (this.contract()?.id !== current.id) return;
          if (result?.contractId !== current.id) {
            this.checkoutError.set("Phản hồi chưa xác nhận được kết quả trả phòng. Đang tải lại thông tin bàn giao.");
            this.loadSettlement(current.id);
            return;
          }
          this.settlement.set(result);
          this.checkoutSuccess.set("Đã ghi nhận bàn giao khi trả phòng.");
          this.loadBillingPeriods(current.id);
        },
        error: (error: HttpErrorResponse) => {
          if (this.contract()?.id !== current.id) return;
          if (error.status === 400) {
            this.checkoutError.set("Thông tin trả phòng không hợp lệ.");
          } else if (error.status === 409) {
            this.checkoutError.set(
              "Hợp đồng không đủ điều kiện bàn giao hoặc đã ghi nhận bàn giao.",
            );
          } else if (error.status === 401 || error.status === 403) {
            this.checkoutError.set(
              "Phiên đăng nhập hết hạn hoặc bạn không có quyền thực hiện.",
            );
          } else {
            this.checkoutError.set("Chưa xác nhận được kết quả trả phòng. Đang đối chiếu thông tin bàn giao.");
            this.loadSettlement(current.id);
          }
        },
      });
  }

  loadSettlement(id: string): void {
    const epoch = this.contractLoadEpoch;
    const isCurrent = () => epoch === this.contractLoadEpoch && this.contract()?.id === id;
    this.settlementLoading.set(true);
    this.settlementError.set("");
    this.settlement.set(null);

    this.rentalService
      .getSettlement(id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => { if (isCurrent()) this.settlementLoading.set(false); }),
      )
      .subscribe({
        next: (data) => {
          if (!isCurrent()) return;
          if (data.contractId !== id) {
            this.settlementError.set("Thông tin bàn giao không khớp hợp đồng đang xem.");
            return;
          }
          this.settlement.set(data);
        },
        error: (error: HttpErrorResponse) => {
          if (!isCurrent()) return;
          if (error.status !== 404) {
            this.settlementError.set("Không thể tải thông tin bàn giao.");
          }
        },
      });
  }

  // ===== Applicable Fees Preview & Confirm =====

  loadFeePolicy(): void {
    const current = this.contract();
    const propertyId = this.propertyId();
    if (!current || !this.canLoadFeePolicy() || this.draftBusy()) return;
    const requestEpoch = this.contractLoadEpoch;
    const isCurrent = () => requestEpoch === this.contractLoadEpoch &&
      this.contract()?.id === current.id && this.contract()?.startDate === current.startDate;
    this.feePolicyLoading.set(true);
    this.feesError.set("");
    this.injector.get(PricingService).list(propertyId, current.startDate, current.endDate)
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.feePolicyLoading.set(false)))
      .subscribe({
        next: (result) => {
          if (!isCurrent()) return;
          const matches = result.propertyId === propertyId ? result.policies.filter((policy) =>
            policy.effectiveFrom <= current.startDate && (!policy.effectiveTo || policy.effectiveTo > current.startDate),
          ) : [];
          this.feePolicy.set(matches.length === 1 ? matches[0] : null);
          if (matches.length !== 1) {
            this.feesError.set("Chưa tìm thấy chính sách giá có hiệu lực tại ngày bắt đầu.");
            return;
          }
          this.selectedFeeCodes.update((codes) => codes.filter((code) => this.feeChoices().includes(code)));
          this.feesPreview.set(null);
        },
        error: () => {
          if (isCurrent())
            this.feesError.set("Không tải được danh mục phí. Vui lòng thử tải lại.");
        },
      });
  }

  toggleFeeCode(code: string): void {
    const current = this.selectedFeeCodes();
    if (current.includes(code)) {
      this.selectedFeeCodes.set(current.filter((item) => item !== code));
    } else {
      this.selectedFeeCodes.set([...current, code]);
    }
    this.feesPreview.set(null);
    this.feesError.set("");
  }

  private collectRequestedFees(): string[] | null {
    const extra = this.customFeeCodesInput()
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const merged = Array.from(new Set([...this.selectedFeeCodes(), ...extra]));
    const pattern = /^[A-Z][A-Z0-9_]{0,63}$/;
    for (const code of merged) {
      if (!pattern.test(code)) {
        this.feesError.set(`Mã phí không hợp lệ: "${code}". Chỉ dùng chữ in hoa, số và dấu gạch dưới.`);
        return null;
      }
    }
    return merged.sort();
  }

  previewApplicableFees(): void {
    const current = this.contract();
    if (!current || this.feesBusy() || this.draftBusy() || this.activating()) return;
    if (current.status !== "DRAFT" && current.status !== "ACTIVE") return;

    const requested = this.collectRequestedFees();
    if (!requested) return;

    this.feesPreviewing.set(true);
    this.feesError.set("");
    this.feesSuccess.set("");

    this.rentalService
      .previewApplicableFees(current.id, requested)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.feesPreviewing.set(false)),
      )
      .subscribe({
        next: (preview) => {
          if (this.contract()?.id !== current.id) return;
          this.feesPreview.set(preview);
        },
        error: (error: HttpErrorResponse) => {
          if (this.contract()?.id !== current.id) return;
          this.feesPreview.set(null);
          this.feesError.set(this.mapApplicableFeesError(error));
        },
      });
  }

  confirmApplicableFees(): void {
    const current = this.contract();
    const preview = this.feesPreview();
    if (!current || !preview || preview.contractId !== current.id || this.feesBusy() ||
        this.draftBusy() || this.draftReloadRequired() || this.activating()) return;
    const epoch = this.contractLoadEpoch;
    const isCurrent = () => epoch === this.contractLoadEpoch && this.contract()?.id === current.id;

    const confirmed = window.confirm(
      "Xác nhận áp dụng chính sách phí này cho hợp đồng?\n\n" +
        `Chính sách v${preview.policy.version} (hiệu lực từ ${formatRentalDate(preview.policy.effectiveFrom)})\n` +
        `Các khoản phí: ${preview.applicableFees.length ? preview.applicableFees.map(this.feeName).join(", ") : "Không có phí phụ thu"}`,
    );
    if (!confirmed) return;

    const payload: ConfirmApplicableFeesRequest = {
      applicableFees: preview.applicableFees,
      expectedFeesVersion: preview.applicableFeesVersion,
      expectedFeesFingerprint: preview.applicableFeesFingerprint,
      policyId: preview.policy.policyId,
      policyVersion: preview.policy.version,
    };

    this.feesConfirming.set(true);
    this.feesError.set("");
    this.feesSuccess.set("");

    this.rentalService
      .confirmApplicableFees(current.id, payload)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.feesConfirming.set(false)),
      )
      .subscribe({
        next: (result) => {
          if (!isCurrent()) return;
          if (result?.contractId !== current.id) {
            this.reconcileFeeConfirmation(current.id);
            return;
          }
          this.feesPreview.set(null);
          this.contract.set({
            ...current,
            applicableFees: result.applicableFees,
            applicableFeesStatus: "CONFIRMED",
            applicableFeesVersion: result.applicableFeesVersion,
            applicableFeesFingerprint: result.applicableFeesFingerprint,
            applicableFeesPricingSnapshot: result.applicableFeesPricingSnapshot,
          });
          this.feesSuccess.set("Đã xác nhận phí áp dụng cho hợp đồng.");
          this.refreshContractAfterConflict(current.id);
        },
        error: (error: HttpErrorResponse) => {
          if (!isCurrent()) return;
          if (error.status === 0 || error.status === 408 || error.status >= 500 ||
              (error.status >= 200 && error.status < 300)) {
            this.reconcileFeeConfirmation(current.id);
            return;
          }
          this.feesError.set(this.mapApplicableFeesError(error));
          if (error.status === 409) {
            this.feesPreview.set(null);
            this.refreshContractAfterConflict(current.id);
          }
        },
      });
  }

  private reconcileFeeConfirmation(contractId: string): void {
    this.feesPreview.set(null);
    this.feesError.set("Chưa xác nhận được kết quả. Đang tải lại hợp đồng để đối chiếu phí áp dụng.");
    this.refreshContractAfterConflict(contractId);
  }

  private mapApplicableFeesError(error: HttpErrorResponse): string {
    const code = error.error?.message || error.error?.detail || "";
    if (error.status === 401) return "Phiên đăng nhập đã hết hạn.";
    if (error.status === 403) {
      return code === "HISTORICAL_CONFIRMATION_OWNER_REQUIRED"
        ? "Chỉ chủ sở hữu (OWNER) mới được xác nhận phí cho hợp đồng đang hiệu lực."
        : "Bạn không có quyền xem trước hoặc xác nhận phí áp dụng.";
    }
    switch (code) {
      case "APPLICABLE_FEES_PREVIEW_CHANGED":
      case "PRICING_PREVIEW_CHANGED":
        return "Dữ liệu chính sách giá hoặc phí áp dụng đã thay đổi trước khi xác nhận. Vui lòng xem trước lại.";
      case "PRICING_COVERAGE_UNRESOLVED":
        return "Chưa có chính sách giá hợp lệ cho bất động sản tại ngày bắt đầu hợp đồng.";
      case "APPLICABLE_FEE_NOT_CONFIGURED":
        return "Một hoặc nhiều mã phí chưa được cấu hình trong chính sách giá của bất động sản.";
      case "CONFIRMED_PRICING_SNAPSHOT_UNAVAILABLE":
        return "Hợp đồng đã xác nhận mã phí trước khi hệ thống lưu đơn giá lịch sử.";
      case "CONFIRMED_APPLICABLE_FEES_IMMUTABLE":
        return "Phí áp dụng đã được xác nhận trước đó và không thể thay đổi.";
      case "INVALID_APPLICABLE_FEES":
        return "Danh sách mã phí không hợp lệ hoặc bị trùng.";
      case "CONTRACT_STATUS_NOT_ALLOWED":
        return "Trạng thái hợp đồng hiện tại không cho phép xác nhận phí áp dụng.";
      case "INVALID_PROPERTY_PRICING_RESPONSE":
        return "Không thể đọc chính sách giá từ Property Service. Vui lòng thử lại sau.";
      default:
        return code || "Không thể xử lý phí áp dụng. Vui lòng kiểm tra cấu hình giá và thử lại.";
    }
  }

  private mapActivationError(raw: string): string {
    switch (raw) {
      case "APPLICABLE_FEES_NOT_CONFIRMED":
        return "Không thể kích hoạt: chưa xác nhận phí áp dụng (APPLICABLE_FEES_NOT_CONFIRMED).";
      case "Only DRAFT contracts can be activated":
        return "Không thể kích hoạt: chỉ hợp đồng ở trạng thái DRAFT mới được kích hoạt.";
      case "Tenant must be linked to an Auth user":
        return "Không thể kích hoạt: hồ sơ người thuê chưa liên kết tài khoản người dùng.";
      case "Room already has a pending activation":
        return "Không thể kích hoạt: phòng đang có một yêu cầu kích hoạt khác chưa hoàn tất.";
      case "Room has an unresolved release intent":
        return "Không thể kích hoạt: phòng đang chờ hoàn tất quy trình trả phòng trước đó.";
      case "Insufficient deposit":
        return "Không thể kích hoạt: số tiền cọc đã áp dụng chưa đủ theo yêu cầu hợp đồng.";
      default:
        return raw || "Rental chưa chấp nhận kích hoạt. Hãy kiểm tra điều kiện phòng, phí áp dụng, lượt giữ và tiền cọc.";
    }
  }

  // ===== Occupancy & Billing Context Certification =====

  loadOccupancy(contractId: string): void {
    this.occupancyLoading.set(true);
    this.occupancyError.set("");
    this.rentalService
      .getOccupancy(contractId)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.occupancyLoading.set(false)),
      )
      .subscribe({
        next: (rows) => {
          if (this.contract()?.id !== contractId) return;
          this.occupancyIntervals.set(Array.isArray(rows) ? rows : []);
        },
        error: () => {
          if (this.contract()?.id !== contractId) return;
          this.occupancyError.set("Không thể tải danh sách khoảng cư trú.");
        },
      });
  }

  recordOccupancy(): void {
    const current = this.contract();
    if (!current || current.status !== "ACTIVE" || this.occupancySaving()) return;

    const isPrimary = this.occupancyRole() === "primary";
    if (isPrimary && this.primaryOccupancyOpen()) {
      this.occupancyError.set("Người thuê chính đã có khoảng cư trú đang mở. Hãy kiểm tra khoảng hiện có.");
      return;
    }
    const occupantId = isPrimary ? this.tenantUserId().trim() : this.coOccupantId().trim();
    if (!occupantId) {
      this.occupancyError.set(
        isPrimary
          ? "Chưa xác định được tài khoản người thuê chính. Hãy kiểm tra hồ sơ người thuê."
          : "Vui lòng nhập mã UUID tài khoản người ở cùng.",
      );
      return;
    }

    const fromIso = parseVietnameseDate(this.occupancyFrom());
    if (!fromIso) {
      this.occupancyError.set("Ngày bắt đầu cư trú phải theo định dạng dd/MM/yyyy.");
      return;
    }
    if (fromIso < current.startDate || fromIso >= current.endDate) {
      this.occupancyError.set("Ngày bắt đầu cư trú phải nằm trong thời hạn hợp đồng.");
      return;
    }

    let toIso: string | null = null;
    if (this.occupancyTo().trim()) {
      toIso = parseVietnameseDate(this.occupancyTo());
      if (!toIso) {
        this.occupancyError.set("Ngày kết thúc cư trú (exclusive) phải theo định dạng dd/MM/yyyy.");
        return;
      }
      if (toIso <= fromIso || toIso > current.endDate) {
        this.occupancyError.set("Ngày kết thúc cư trú phải sau ngày bắt đầu và không vượt quá ngày kết thúc hợp đồng.");
        return;
      }
    }

    this.occupancySaving.set(true);
    this.occupancyError.set("");
    this.occupancySuccess.set("");

    this.rentalService
      .recordOccupancy(current.id, {
        occupantId,
        primary: isPrimary,
        occupiedFrom: fromIso,
        occupiedToExclusive: toIso,
      })
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.occupancySaving.set(false)),
      )
      .subscribe({
        next: () => {
          if (this.contract()?.id !== current.id) return;
          this.occupancyFrom.set("");
          this.occupancyTo.set("");
          this.coOccupantId.set("");
          this.occupancySuccess.set("Đã ghi nhận khoảng cư trú.");
          this.loadOccupancy(current.id);
        },
        error: (error: HttpErrorResponse) => {
          if (this.contract()?.id !== current.id) return;
          const msg = error.error?.message || error.error?.detail || "";
          if (error.status === 409) {
            this.occupancyError.set(msg || "Khoảng cư trú bị trùng hoặc giao với kỳ đã xác nhận.");
          } else if (error.status === 400) {
            this.occupancyError.set(msg || "Thông tin khoảng cư trú không hợp lệ.");
          } else if (error.status === 401 || error.status === 403) {
            this.occupancyError.set("Bạn không có quyền ghi nhận cư trú cho hợp đồng này.");
          } else {
            this.occupancyError.set("Không thể ghi nhận khoảng cư trú. Vui lòng kiểm tra lại.");
          }
        },
      });
  }

  startCloseOccupancy(intervalId: string): void {
    this.closingIntervalId.set(intervalId);
    this.closeDateInput.set("");
    this.occupancyError.set("");
    this.occupancySuccess.set("");
  }

  submitCloseOccupancy(intervalId: string): void {
    const current = this.contract();
    if (!current || current.status !== "ACTIVE" || this.closingBusy()) return;

    const toIso = parseVietnameseDate(this.closeDateInput());
    if (!toIso) {
      this.occupancyError.set("Ngày kết thúc cư trú phải theo định dạng dd/MM/yyyy.");
      return;
    }

    this.closingBusy.set(true);
    this.occupancyError.set("");
    this.occupancySuccess.set("");

    this.rentalService
      .closeOccupancy(current.id, intervalId, toIso)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.closingBusy.set(false)),
      )
      .subscribe({
        next: () => {
          if (this.contract()?.id !== current.id) return;
          this.closingIntervalId.set(null);
          this.closeDateInput.set("");
          this.occupancySuccess.set("Đã đóng khoảng cư trú.");
          this.loadOccupancy(current.id);
        },
        error: (error: HttpErrorResponse) => {
          if (this.contract()?.id !== current.id) return;
          this.occupancyError.set(
            error.error?.message || error.error?.detail || "Không thể đóng khoảng cư trú.",
          );
        },
      });
  }

  loadBillingPeriods(contractId: string): void {
    this.periodsLoading.set(true);
    this.periodsError.set("");
    this.rentalService
      .getBillingPeriods(contractId)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.periodsLoading.set(false)),
      )
      .subscribe({
        next: (rows) => {
          if (this.contract()?.id !== contractId) return;
          this.billingPeriods.set(Array.isArray(rows) ? rows : []);
        },
        error: () => {
          if (this.contract()?.id !== contractId) return;
          this.periodsError.set("Không thể tải danh sách kỳ hóa đơn.");
        },
      });
  }

  certificationDateMessage(period: BillingPeriodRecord): string {
    switch (period.certificationDateBlock) {
      case "PERIOD_NOT_ENDED": return "Kỳ hóa đơn chưa kết thúc.";
      case "NO_BILLABLE_DAYS": return "Kỳ này không còn ngày tính phí sau khi trả phòng.";
      case "INVALID_PERIOD_DATES": return "Cần kiểm tra ngày của kỳ hóa đơn hoặc dữ liệu trả phòng.";
      default: return "";
    }
  }

  certifyBillingPeriod(periodNumber: number): void {
    const current = this.contract();
    if (!current || this.periodsLoading() || this.periodsError() || this.certifyingPeriod() !== null) return;
    const period = this.billingPeriods().find((row) => row.periodNumber === periodNumber);
    if (!period || period.occupancyCertified || this.certificationDateMessage(period)) return;
    if (!this.certificationNote().trim() || this.certificationNote().trim().length > 1000) {
      this.certifyError.set("Nhập ghi chú xác nhận từ 1 đến 1000 ký tự.");
      return;
    }

    const confirmed = window.confirm(
      `Xác nhận dữ liệu cư trú cho kỳ hóa đơn #${periodNumber}?\n\n` +
        "Sau khi xác nhận, lịch sử cư trú trong kỳ này sẽ bị khóa phục vụ tính hóa đơn.",
    );
    if (!confirmed) return;

    this.certifyingPeriod.set(periodNumber);
    this.certifyError.set("");
    this.certifySuccess.set("");

    const note = this.certificationNote().trim();
    this.rentalService
      .certifyBillingContext(current.id, periodNumber, {
        confirmed: true,
        certificationNote: note || null,
      })
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.certifyingPeriod.set(null)),
      )
      .subscribe({
        next: () => {
          if (this.contract()?.id !== current.id) return;
          this.certificationNote.set("");
          this.certifySuccess.set(`Đã xác nhận dữ liệu cư trú kỳ #${periodNumber}.`);
          this.loadBillingPeriods(current.id);
        },
        error: (error: HttpErrorResponse) => {
          if (this.contract()?.id !== current.id) return;
          const msg = error.error?.message || error.error?.detail || "";
          if (error.status === 401 || error.status === 403) {
            this.certifyError.set("Chỉ chủ sở hữu (OWNER) mới được xác nhận dữ liệu cư trú kỳ hóa đơn.");
          } else {
            this.certifyError.set(
              msg || "Kỳ hóa đơn chưa đủ điều kiện xác nhận cư trú (kỳ chưa kết thúc hoặc thiếu cư trú chính).",
            );
          }
        },
      });
  }
}
