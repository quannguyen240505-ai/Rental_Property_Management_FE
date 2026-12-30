import { ContractDepositTopupComponent } from "../../payment/contract-deposit-topup.component";
import { finalize, forkJoin, map, of } from "rxjs";
import { DemoDataService } from "../../../shared/demo-data.service";
import { formatVnd } from "../../../shared/vnd-money.directive";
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
  inject,
  signal,
  viewChild,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { ActivatedRoute, RouterLink } from "@angular/router";

import {
  RentalContract,
  AppliedDepositReceipt,
  DepositSummary,
  CheckoutRequest,
  CheckoutSettlement,
} from "../rental.model";
import { RentalService } from "../rental.service";

@Component({
  selector: "app-contract-detail",
  standalone: true,
  imports: [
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
        finalize(() => this.receiptLoading.set(false)),
      )
      .subscribe({
        next: ({ room, tenant, receipts }) => {
          if (this.contract()?.id !== c.id) return;
          this.roomName.set(room.code + " — " + room.title);
          this.tenantName.set(tenant.fullName);
          this.availableReceipts.set(receipts);
          this.verifiedHoldAmount.set(receipts.reduce((sum, receipt) => sum + receipt.amount, 0));
        },
        error: () => {
          if (this.contract()?.id !== c.id) return;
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
          this.receiptSuccess.set("Đã áp dụng phiếu thu. Đang tải sổ tiền cọc từ Rental.");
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
    if (this.contract()?.status !== "DRAFT") return "Hợp đồng phải ở trạng thái bản nháp.";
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
  readonly checkoutDate = signal("");
  readonly usedRoomOnCheckoutDate = signal<boolean | null>(null);
  readonly checkoutNotes = signal("");

  readonly checkingOut = signal(false);
  readonly checkoutError = signal("");
  readonly checkoutSuccess = signal("");
  readonly settlementLoading = signal(false);
  readonly settlementError = signal("");

  readonly settlement = signal<CheckoutSettlement | null>(null);

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get("id");

    if (!id) {
      this.errorMessage.set("Không tìm thấy mã hợp đồng.");
      return;
    }

    this.loadContract(id);
  }

  loadContract(id: string): void {
    ++this.depositRequest;
    this.depositLoading.set(false);
    this.loading.set(true);
    this.errorMessage.set("");
    this.contract.set(null);
    this.verifiedHoldAmount.set(null);
    this.depositSummary.set(null);
    this.appliedReceipts.set([]);

    this.rentalService
      .getContractById(id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (data) => {
          this.contract.set(data);
          this.loadReceipts();
          this.loadDepositSummary(data.id);

          if (data.status === "ACTIVE" || data.status === "ENDED") {
            this.loadSettlement(data.id);
          }
        },
        error: (error: HttpErrorResponse) => {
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

  activateContract(): void {
    const current = this.contract();

    if (!current || this.activating() || this.activationBlock()) {
      return;
    }

    const confirmed = window.confirm(
      "Bạn có chắc chắn muốn kích hoạt hợp đồng này?\n\n" +
        "Thao tác này sẽ thay đổi trạng thái hợp đồng trong hệ thống.",
    );

    if (!confirmed) {
      return;
    }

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
          this.contract.set(updatedContract);
          this.loadDepositSummary(updatedContract.id);
        },
        error: (error: HttpErrorResponse) => {
          if (error.status === 400 || error.status === 409) {
            this.activateError.set(
              error.error?.detail || error.error?.message ||
              "Rental chưa chấp nhận kích hoạt. Hãy kiểm tra điều kiện phòng, lượt giữ và tiền cọc.",
            );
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

    const date = this.checkoutDate();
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
      "Xác nhận thông tin bàn giao phòng?",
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
          this.settlement.set(result);
          this.checkoutSuccess.set("Đã ghi nhận bàn giao phòng.");
        },
        error: (error: HttpErrorResponse) => {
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
            this.checkoutError.set("Checkout thất bại. Vui lòng kiểm tra lại.");
          }
        },
      });
  }

  loadSettlement(id: string): void {
    this.settlementLoading.set(true);
    this.settlementError.set("");
    this.settlement.set(null);

    this.rentalService
      .getSettlement(id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.settlementLoading.set(false)),
      )
      .subscribe({
        next: (data) => {
          this.settlement.set(data);
        },
        error: (error: HttpErrorResponse) => {
          if (error.status !== 404) {
            this.settlementError.set("Không thể tải thông tin bàn giao.");
          }
        },
      });
  }
}
