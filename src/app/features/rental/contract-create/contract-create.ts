import { FormsModule } from "@angular/forms";
import { VndMoneyDirective } from "../../../shared/vnd-money.directive";
import {
  RoomPickerComponent,
  RoomSelection,
} from "../../../shared/room-picker.component";
import {
  DemoDataService,
  TenantProfile,
} from "../../../shared/demo-data.service";
import { CommonModule } from "@angular/common";
import { HttpErrorResponse } from "@angular/common/http";
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { Router, RouterLink } from "@angular/router";
import { finalize } from "rxjs";

import { RentalService } from "../rental.service";
import { CreateRentalContractRequest } from "../rental.model";

@Component({
  selector: "app-contract-create",
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    FormsModule,
    VndMoneyDirective,
    RoomPickerComponent,
  ],
  templateUrl: "./contract-create.html",
  styleUrl: "./contract-create.css",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ContractCreate {
  private readonly rentalService = inject(RentalService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  private readonly data = inject(DemoDataService);
  readonly tenants = signal<TenantProfile[]>([]);
  readonly users = signal<
    {
      id: string;
      fullName: string;
      phone: string;
      email: string;
      role: string;
      status: string;
    }[]
  >([]);
  readonly loadingSelection = signal(false);
  readonly selectionError = signal("");
  selectedUser = "";
  holdId: string | null = null;
  requiredCustomer: string | null = null;
  private roomVersion = 0;
  ngOnInit() {
    this.loadTenants();
    this.data
      .users()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) =>
          this.users.set(
            rows.filter(
              (u) =>
                (u.role === "CUSTOMER" || u.role === "TENANT") &&
                u.status === "ACTIVE",
            ),
          ),
        error: () =>
          this.selectionError.set(
            "Không tải được danh sách tài khoản khách hàng.",
          ),
      });
  }
  loadTenants() {
    this.data
      .tenants()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.tenants.set(rows);
          if (this.requiredCustomer)
            this.tenantProfileId.set(
              rows.find((t) => t.userId === this.requiredCustomer)?.id ?? "",
            );
        },
        error: () =>
          this.selectionError.set(
            "Không tải được hồ sơ người thuê. Kiểm tra Rental Service.",
          ),
      });
  }
  createTenant() {
    const user = this.users().find((u) => u.id === this.selectedUser);
    if (
      !user ||
      this.loadingSelection() ||
      (this.requiredCustomer && user.id !== this.requiredCustomer)
    )
      return;
    this.loadingSelection.set(true);
    this.selectionError.set("");
    this.data
      .createTenant({
        userId: user.id,
        fullName: user.fullName,
        phone: user.phone,
        email: user.email,
      })
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loadingSelection.set(false)),
      )
      .subscribe({
        next: (tenant) => {
          this.tenants.update((rows) => [...rows, tenant]);
          this.tenantProfileId.set(tenant.id);
          this.selectedUser = "";
        },
        error: () =>
          this.selectionError.set(
            "Không tạo được hồ sơ. Kiểm tra thông tin tài khoản và thử lại.",
          ),
      });
  }
  selectRoom(s: RoomSelection) {
    const version = ++this.roomVersion;
    this.roomId.set("");
    this.holdId = null;
    this.requiredCustomer = null;
    this.tenantProfileId.set("");
    this.selectionError.set("");
    this.loadingSelection.set(!!s.roomId);
    if (!s.roomId) return;
    this.data
      .roomEligibility(s.roomId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (e) => {
          if (version !== this.roomVersion) return;
          this.loadingSelection.set(false);
          if (!e.eligible) {
            this.selectionError.set(
              "Phòng chưa đủ điều kiện tạo hợp đồng. Nếu đang giữ phòng, OWNER cần xác minh tiền và duyệt giữ phòng trước.",
            );
            return;
          }
          this.roomId.set(s.roomId);
          this.holdId = e.holdId;
          this.requiredCustomer = e.customerId;
          this.rentAmount.set(s.room?.monthlyRent ?? null);
          if (e.customerId) {
            const tenant = this.tenants().find(
              (t) => t.userId === e.customerId,
            );
            this.tenantProfileId.set(tenant?.id ?? "");
            if (!tenant)
              this.selectionError.set(
                "Khách giữ phòng chưa có hồ sơ người thuê. Tạo hồ sơ từ tài khoản bên dưới.",
              );
          }
        },
        error: () => {
          if (version !== this.roomVersion) return;
          this.loadingSelection.set(false);
          this.selectionError.set(
            "Không kiểm tra được điều kiện phòng. Kiểm tra Property Service.",
          );
        },
      });
  }
  readonly roomId = signal("");
  readonly tenantProfileId = signal("");
  readonly startDate = signal("");
  readonly endDate = signal("");
  readonly rentAmount = signal<number | null>(null);
  readonly depositRequired = signal<number | null>(null);

  readonly saving = signal(false);
  readonly errorMessage = signal("");

  private readonly uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  updateAmount(field: "rent" | "deposit", value: string): void {
    const amount = value.trim() === "" ? null : Number(value);

    if (field === "rent") {
      this.rentAmount.set(amount);
    } else {
      this.depositRequired.set(amount);
    }
  }

  createContract(): void {
    if (this.saving()) return;

    this.errorMessage.set("");

    const roomId = this.roomId().trim();
    const tenantId = this.tenantProfileId().trim();
    const startDate = this.startDate();
    const endDate = this.endDate();
    const rent = this.rentAmount();
    const deposit = this.depositRequired();

    if (!this.uuidPattern.test(roomId) || !this.uuidPattern.test(tenantId)) {
      this.errorMessage.set(
        "Mã phòng và mã hồ sơ người thuê phải là UUID hợp lệ.",
      );
      return;
    }

    if (!startDate || !endDate) {
      this.errorMessage.set("Vui lòng nhập ngày bắt đầu và ngày kết thúc.");
      return;
    }

    if (endDate <= startDate) {
      this.errorMessage.set("Ngày kết thúc phải sau ngày bắt đầu.");
      return;
    }

    if (
      rent === null ||
      deposit === null ||
      !Number.isSafeInteger(rent) ||
      !Number.isSafeInteger(deposit) ||
      rent < 0 ||
      deposit < 0
    ) {
      this.errorMessage.set(
        "Tiền thuê và tiền cọc phải là số nguyên không âm hợp lệ.",
      );
      return;
    }

    const payload: CreateRentalContractRequest = {
      roomId,
      tenantProfileId: tenantId,
      startDate,
      endDate,
      rentAmount: rent,
      depositRequired: deposit,
      ...(this.holdId ? { holdId: this.holdId } : {}),
    };

    this.saving.set(true);

    this.rentalService
      .createContract(payload)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.saving.set(false)),
      )
      .subscribe({
        next: (contract) => {
          void this.router.navigate(["/owner/contracts", contract.id]);
        },
        error: (error: HttpErrorResponse) => {
          if (error.status === 400) {
            this.errorMessage.set(
              "Dữ liệu hợp đồng không hợp lệ. Vui lòng kiểm tra lại.",
            );
          } else if (error.status === 401) {
            this.errorMessage.set(
              "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
            );
          } else if (error.status === 403) {
            this.errorMessage.set(
              "Bạn không có quyền tạo hợp đồng hoặc truy cập phòng này.",
            );
          } else if (error.status === 404) {
            this.errorMessage.set(
              "Không tìm thấy hồ sơ người thuê hoặc tài nguyên liên quan.",
            );
          } else if (error.status === 409) {
            this.errorMessage.set(
              "Phòng đã có hợp đồng ACTIVE trùng thời gian.",
            );
          } else if (error.status === 503) {
            this.errorMessage.set(
              "Dịch vụ xác minh thông tin phòng chưa sẵn sàng.",
            );
          } else if (error.status === 0) {
            this.errorMessage.set("Không thể kết nối Backend.");
          } else {
            this.errorMessage.set("Không thể tạo hợp đồng. Vui lòng thử lại.");
          }
        },
      });
  }
}
