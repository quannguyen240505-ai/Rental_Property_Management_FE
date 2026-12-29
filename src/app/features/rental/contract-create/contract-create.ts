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
  computed,
  effect,
  inject,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { ActivatedRoute, ParamMap, Router, RouterLink } from "@angular/router";
import { EMPTY, finalize, forkJoin, map, switchMap } from "rxjs";

import { RentalService } from "../rental.service";
import { CreateRentalContractRequest } from "../rental.model";
import { RoomItem } from "../../rooms/room.model";
import { RoomService } from "../../rooms/room.service";
import { RoomHold } from "../../viewing/room-hold.model";
import { RoomHoldService } from "../../viewing/room-hold.service";
import { AuthService } from "../../../core/auth/auth.service";
import { viewingTimestamp } from "../../viewing/viewing-management-time";

interface HoldLink {
  roomId: string;
  holdId: string;
}

type LinkEligibility = { hold: RoomHold; error?: never } | { hold?: never; error: string };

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
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly rooms = inject(RoomService);
  private readonly holds = inject(RoomHoldService);
  readonly linkedSelection = signal(false);
  readonly linkedRoom = signal<RoomItem | null>(null);
  private link: HoldLink | null = null;
  private readonly auth = inject(AuthService);
  readonly tenants = signal<TenantProfile[]>([]);
  readonly tenantsLoaded = signal(false);
  readonly tenantProfileConflict = signal(false);
  readonly creatingTenant = signal(false);
  readonly canSubmit = computed(() => this.tenantsLoaded() && !this.tenantProfileConflict() &&
    !!this.roomId() && this.isSelectableTenant(this.tenantProfileId()) &&
    !this.saving() && !this.loadingSelection() && !this.creatingTenant());
  private tenantLoad = 0;
  private readonly pendingTenantCreates = new Set<string>();
  private readonly pendingDrafts = new Set<string>();
  private readonly tenantCreatesToCheck = new Set<string>();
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
  private session() {
    return this.auth.activeSessionId();
  }

  constructor() {
    let previous = this.session();
    effect(() => {
      const current = this.session();
      if (previous === current) return;
      previous = current;
      ++this.roomVersion;
      ++this.tenantLoad;
      this.resetRoom();
      this.tenants.set([]);
      this.tenantsLoaded.set(false);
      this.users.set([]);
      this.saving.set(false);
      this.loadingSelection.set(false);
      if (current !== null) {
        this.loadTenants();
        this.loadUsers();
        if (this.link) this.loadLinkedRoom(this.link);
      }
    });
  }

  ngOnInit() {
    this.route?.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => this.readLink(params));
    this.loadTenants();
    this.loadUsers();
  }

  private loadUsers(): void {
    const session = this.session();
    this.data.users().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (rows) => {
        if (session !== this.session()) return;
        this.users.set(rows.filter((u) =>
          (u.role === "CUSTOMER" || u.role === "TENANT") && u.status === "ACTIVE"));
      },
      error: () => {
        if (session === this.session())
          this.selectionError.set("Không tải được danh sách tài khoản khách hàng.");
      },
    });
  }

  loadTenants(): void {
    const session = this.session();
    const request = ++this.tenantLoad;
    this.tenantsLoaded.set(false);
    this.data.tenants().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (rows) => {
        if (session !== this.session() || request !== this.tenantLoad) return;
        this.tenants.set(rows);
        this.tenantCreatesToCheck.clear();
        this.tenantsLoaded.set(true);
        this.selectRequiredTenant();
      },
      error: () => {
        if (session !== this.session() || request !== this.tenantLoad) return;
        this.tenantProfileId.set("");
        this.selectionError.set("Không tải được hồ sơ người thuê. Kiểm tra Rental Service.");
      },
    });
  }

  private matchingProfiles(userId: string): TenantProfile[] {
    return this.tenants().filter((tenant) => tenant.userId === userId);
  }

  private isSelectableTenant(id: string): boolean {
    const tenant = this.tenants().find((row) => row.id === id);
    return !!tenant && (!this.requiredCustomer || tenant.userId === this.requiredCustomer) &&
      (!tenant.userId || this.matchingProfiles(tenant.userId).length === 1);
  }

  selectTenant(id: string): void {
    this.tenantProfileId.set(id);
    if (!this.requiredCustomer) {
      const userId = this.tenants().find((tenant) => tenant.id === id)?.userId;
      this.selectionError.set(userId && this.matchingProfiles(userId).length > 1
        ? "Tài khoản có nhiều hồ sơ người thuê. Cần xử lý dữ liệu trùng trước khi tiếp tục."
        : "");
    }
  }

  createTenant(): void {
    const user = this.users().find((u) => u.id === this.selectedUser);
    if (!user || !this.tenantsLoaded() || this.loadingSelection() || this.saving() ||
        this.creatingTenant() || this.tenantProfileConflict() ||
        (this.linkedSelection() && !this.roomId()) ||
        (this.requiredCustomer && user.id !== this.requiredCustomer)) return;

    const existing = this.matchingProfiles(user.id);
    if (existing.length > 1) {
      this.selectionError.set("Tài khoản có nhiều hồ sơ người thuê. Cần xử lý dữ liệu trùng trước khi tiếp tục.");
      return;
    }
    if (existing.length === 1) {
      this.selectTenant(existing[0].id);
      this.selectedUser = "";
      return;
    }

    const session = this.session();
    const version = this.roomVersion;
    const holdId = this.holdId;
    const customer = this.requiredCustomer;
    const current = () => session === this.session() && version === this.roomVersion &&
      holdId === this.holdId && customer === this.requiredCustomer;
    const pending = JSON.stringify([session, user.id]);
    if (this.pendingTenantCreates.has(pending)) return;
    if (this.tenantCreatesToCheck.has(pending)) {
      this.tenantsLoaded.set(false);
      this.selectionError.set("Hãy tải lại danh sách để đối chiếu kết quả tạo hồ sơ trước đó.");
      return;
    }

    this.pendingTenantCreates.add(pending);
    this.creatingTenant.set(true);
    this.selectionError.set("");
    this.data.createTenant({
      userId: user.id, fullName: user.fullName, phone: user.phone, email: user.email,
    }).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        this.pendingTenantCreates.delete(pending);
        if (current()) this.creatingTenant.set(false);
      }),
    ).subscribe({
      next: (tenant) => {
        if (!current()) {
          if (session === this.session()) this.tenantCreatesToCheck.add(pending);
          return;
        }
        if (!tenant || tenant.userId !== user.id || !this.uuidPattern.test(tenant.id)) {
          this.selectionError.set("Chưa xác nhận được hồ sơ vừa tạo. Hãy tải lại hồ sơ trước khi thử lại.");
          this.tenantsLoaded.set(false);
          return;
        }
        this.tenants.update((rows) => [...rows.filter((row) => row.id !== tenant.id), tenant]);
        this.selectRequiredTenant();
        if (!customer) this.selectTenant(tenant.id);
        this.selectedUser = "";
      },
      error: () => {
        if (!current()) {
          if (session === this.session()) this.tenantCreatesToCheck.add(pending);
          return;
        }
        this.tenantsLoaded.set(false);
        this.selectionError.set("Chưa xác nhận được kết quả tạo hồ sơ. Hãy tải lại hồ sơ trước khi thử lại.");
      },
    });
  }

  private resetRoom(): void {
    this.roomId.set("");
    this.holdId = null;
    this.requiredCustomer = null;
    this.tenantProfileId.set("");
    this.tenantProfileConflict.set(false);
    this.creatingTenant.set(false);
    this.selectedUser = "";
    this.linkedRoom.set(null);
    this.selectionError.set("");
  }

  private readLink(params: ParamMap): void {
    const rooms = params.getAll("roomId");
    const holds = params.getAll("holdId");
    if (!rooms.length && !holds.length && !this.linkedSelection()) return;

    ++this.roomVersion;
    this.saving.set(false);
    this.link = null;
    this.resetRoom();
    this.loadingSelection.set(false);
    this.linkedSelection.set(!!(rooms.length || holds.length));
    this.rentAmount.set(null);
    this.errorMessage.set("");
    if (!this.linkedSelection()) return;

    if (rooms.length !== 1 || holds.length !== 1 ||
        !this.uuidPattern.test(rooms[0]) || !this.uuidPattern.test(holds[0])) {
      this.selectionError.set("Liên kết tạo hợp đồng không hợp lệ. Hãy mở lại từ phiếu thu.");
      return;
    }
    this.link = { roomId: rooms[0].toLowerCase(), holdId: holds[0].toLowerCase() };
    this.loadLinkedRoom(this.link);
  }

  reloadLinkedRoom(): void {
    if (this.link && !this.loadingSelection() && !this.saving()) this.loadLinkedRoom(this.link);
  }

  private linkedEligibility(link: HoldLink) {
    return forkJoin({
      hold: this.holds.get(link.holdId),
      eligibility: this.data.roomEligibility(link.roomId),
    }).pipe(map(({ hold, eligibility }): LinkEligibility => {
      if (!hold || hold.id !== link.holdId || hold.roomId !== link.roomId) {
        return { error: "Lượt giữ không thuộc phòng trong liên kết tạo hợp đồng." };
      }
      if (hold.status === "CONSUMED") {
        return { error: "Lượt giữ phòng này đã được dùng cho hợp đồng." };
      }
      const deadline = viewingTimestamp(hold.expiresAt);
      if (hold.status === "EXPIRED" || (Number.isFinite(deadline) && deadline <= Date.now())) {
        return { error: "Lượt giữ phòng đã hết hạn." };
      }
      if (
        !Number.isFinite(deadline) || hold.status !== "APPROVED" || hold.roomStatus !== "RESERVED" ||
        !eligibility || eligibility.eligible !== true || eligibility.roomStatus !== "RESERVED" ||
        eligibility.requiresHoldId !== true || eligibility.holdStatus !== "APPROVED" ||
        eligibility.holdId !== hold.id || eligibility.roomId !== hold.roomId ||
        eligibility.propertyId !== hold.propertyId || !hold.propertyId ||
        !this.uuidPattern.test(hold.customerId) || eligibility.customerId !== hold.customerId
      ) return { error: "Lượt giữ phòng hiện không còn đủ điều kiện tạo hợp đồng." };

      return { hold };
    }));
  }

  private loadLinkedRoom(link: HoldLink): void {
    const version = ++this.roomVersion;
    const session = this.session();
    this.resetRoom();
    this.rentAmount.set(null);
    this.loadingSelection.set(true);
    forkJoin({
      result: this.linkedEligibility(link),
      room: this.rooms.getById(link.roomId),
    }).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        if (version === this.roomVersion && session === this.session()) this.loadingSelection.set(false);
      }),
    ).subscribe({
      next: ({ result, room }) => {
        if (version !== this.roomVersion || session !== this.session()) return;
        if (!result.hold) {
          this.selectionError.set(result.error);
          return;
        }
        const hold = result.hold;
        if (!room || room.id !== hold.roomId || room.propertyId !== hold.propertyId ||
            room.status !== "RESERVED") {
          this.selectionError.set("Trạng thái phòng không khớp với lượt giữ. Hãy tải lại.");
          return;
        }
        this.linkedRoom.set(room);
        this.roomId.set(hold.roomId);
        this.holdId = hold.id;
        this.requiredCustomer = hold.customerId;
        this.rentAmount.set(room.monthlyRent);
        this.selectRequiredTenant();
      },
      error: (error: HttpErrorResponse) => {
        if (version !== this.roomVersion || session !== this.session()) return;
        this.selectionError.set(error.status === 404
          ? "Không tìm thấy phòng hoặc lượt giữ từ liên kết."
          : "Chưa kiểm tra được điều kiện tạo hợp đồng. Vui lòng tải lại.");
      },
    });
  }

  private selectRequiredTenant(): void {
    if (!this.requiredCustomer || !this.tenantsLoaded()) return;
    const matches = this.matchingProfiles(this.requiredCustomer);
    this.tenantProfileConflict.set(matches.length > 1);
    this.selectTenant(matches.length === 1 ? matches[0].id : "");
    this.selectionError.set(matches.length > 1
      ? "Khách giữ phòng có nhiều hồ sơ người thuê. Cần xử lý dữ liệu trùng trước khi tạo hợp đồng."
      : matches.length === 0
        ? "Khách giữ phòng chưa có hồ sơ người thuê. Tạo hồ sơ từ tài khoản bên dưới."
        : "");
  }

  selectRoom(s: RoomSelection) {
    if (this.linkedSelection() || this.saving()) return;
    const version = ++this.roomVersion;
    const session = this.session();
    this.resetRoom();
    this.loadingSelection.set(!!s.roomId);
    if (!s.roomId) return;
    this.data
      .roomEligibility(s.roomId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (e) => {
          if (version !== this.roomVersion || session !== this.session()) return;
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
          this.selectRequiredTenant();
        },
        error: () => {
          if (version !== this.roomVersion || session !== this.session()) return;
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
    if (this.saving() || this.loadingSelection() || this.creatingTenant() || !this.tenantsLoaded() || (this.linkedSelection() && !this.linkedRoom())) return;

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

    if (this.tenantProfileConflict() || !this.isSelectableTenant(tenantId)) {
      this.errorMessage.set("Hồ sơ người thuê không hợp lệ hoặc có dữ liệu trùng.");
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

    const draftKey = JSON.stringify([this.session(), payload.holdId ?? payload.roomId]);
    if (this.pendingDrafts.has(draftKey)) return;
    this.pendingDrafts.add(draftKey);
    this.saving.set(true);

    const link = payload.holdId ? { roomId, holdId: payload.holdId } : null;
    const version = this.roomVersion;
    const session = this.session();
    const current = () => version === this.roomVersion && session === this.session();
    const submit = link
      ? this.linkedEligibility(link).pipe(switchMap((result) => {
          if (!current()) return EMPTY;
          if (!result.hold || result.hold.customerId !== this.requiredCustomer) {
            this.resetRoom();
            this.selectionError.set(result.error ?? "Thông tin lượt giữ đã thay đổi. Hãy tải lại.");
            return EMPTY;
          }
          return this.rentalService.getContracts().pipe(switchMap((contracts) => {
            if (!current()) return EMPTY;
            if (contracts.some((contract) => contract.holdId === link.holdId)) {
              this.selectionError.set("Lượt giữ này đã có hợp đồng. Hãy mở hợp đồng từ danh sách.");
              return EMPTY;
            }
            return this.rentalService.createContract(payload);
          }));
        }))
      : this.rentalService.createContract(payload);

    submit.pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          this.pendingDrafts.delete(draftKey);
          if (current()) this.saving.set(false);
        }),
      )
      .subscribe({
        next: (contract) => {
          if (!current()) return;
          void this.router.navigate(["/owner/contracts", contract.id]);
        },
        error: (error: HttpErrorResponse) => {
          if (!current()) return;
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
            this.errorMessage.set(link
              ? "Trạng thái lượt giữ hoặc hợp đồng đã thay đổi. Hãy tải lại trước khi thử lại."
              : "Phòng đã có hợp đồng ACTIVE trùng thời gian.");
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
