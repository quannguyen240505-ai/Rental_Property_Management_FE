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
import { EMPTY, catchError, finalize, forkJoin, map, switchMap } from "rxjs";

import { RentalService } from "../rental.service";
import { CreateRentalContractRequest, RentalContract } from "../rental.model";
import { formatRentalDate, parseVietnameseDate } from "../rental-date";
import { RoomItem } from "../../rooms/room.model";
import { RoomService } from "../../rooms/room.service";
import { RoomHold } from "../../viewing/room-hold.model";
import { RoomHoldService } from "../../viewing/room-hold.service";
import { AuthService } from "../../../core/auth/auth.service";
import { isOnTimeApprovedHold } from "../../viewing/viewing-management-time";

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
  private readonly unresolvedDrafts = new Map<string, CreateRentalContractRequest>();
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
  readonly profileFormOpen = signal(false);
  readonly profileHint = signal("");
  readonly profileSuccess = signal("");
  private customerSelectionVersion = 0;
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
      this.unresolvedDrafts.clear();
      this.usesMonthlyRentDeposit.set(true);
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
        this.selectRequiredTenant();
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
    const outcomesToReconcile = [...this.tenantCreatesToCheck];
    const previousError = this.selectionError();
    const version = this.roomVersion;
    const directoryUnavailable = "Không tải được hồ sơ người thuê. Kiểm tra Rental Service.";
    this.tenantsLoaded.set(false);
    this.data.tenants().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (rows) => {
        if (session !== this.session() || request !== this.tenantLoad) return;
        this.tenants.set(rows);
        outcomesToReconcile.forEach((key) => this.tenantCreatesToCheck.delete(key));
        if (version === this.roomVersion && previousError === this.selectionError() &&
            (outcomesToReconcile.length > 0 || previousError === directoryUnavailable)) {
          this.selectionError.set("");
        }
        this.tenantsLoaded.set(true);
        this.selectRequiredTenant();
      },
      error: () => {
        if (session !== this.session() || request !== this.tenantLoad) return;
        this.tenantProfileId.set("");
        this.selectionError.set(directoryUnavailable);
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

  selectUser(id: string): void {
    this.selectedUser = id;
    ++this.customerSelectionVersion;
  }

  createTenant(): void {
    const user = this.users().find((u) => u.id === this.selectedUser);
    if (!user || !this.tenantsLoaded() || this.loadingSelection() || this.saving() ||
        this.creatingTenant() || this.tenantProfileConflict() ||
        (this.linkedSelection() && !this.roomId()) ||
        (this.requiredCustomer && user.id !== this.requiredCustomer)) return;

    const session = this.session();
    const version = this.roomVersion;
    const holdId = this.holdId;
    const customer = this.requiredCustomer;
    const selection = this.customerSelectionVersion;
    const current = () => session === this.session() && version === this.roomVersion &&
      holdId === this.holdId && customer === this.requiredCustomer;
    const currentUser = () => current() && selection === this.customerSelectionVersion &&
      user.id === this.selectedUser;
    const pending = JSON.stringify([session, user.id]);
    if (this.pendingTenantCreates.has(pending)) return;
    if (this.tenantCreatesToCheck.has(pending)) {
      this.tenantsLoaded.set(false);
      this.selectionError.set("Hãy tải lại danh sách để đối chiếu kết quả tạo hồ sơ trước đó.");
      return;
    }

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

    const requireReload = (message: string) => {
      if (session !== this.session()) return;
      this.tenantCreatesToCheck.add(pending);
      if (currentUser()) {
        // A directory read started before this outcome cannot reconcile the write.
        ++this.tenantLoad;
        this.tenantsLoaded.set(false);
        this.selectionError.set(message);
      }
    };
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
        if (!tenant || tenant.userId !== user.id || !this.uuidPattern.test(tenant.id) || !currentUser()) {
          requireReload("Hãy tải lại hồ sơ người thuê để đối chiếu kết quả của yêu cầu trước.");
          return;
        }
        this.tenants.update((rows) => [...rows.filter((row) => row.id !== tenant.id), tenant]);
        this.selectRequiredTenant();
        if (!customer) this.selectTenant(tenant.id);
        this.selectedUser = "";
        this.profileFormOpen.set(false);
        this.profileSuccess.set("Đã tạo và chọn hồ sơ người thuê.");
      },
      error: (error: HttpErrorResponse) => {
        if (this.isUncertainWrite(error)) {
          requireReload(error.status === 503
            ? "Dịch vụ xác minh tài khoản chưa sẵn sàng. Hãy tải lại hồ sơ trước khi thử lại."
            : "Chưa xác nhận được kết quả tạo hồ sơ. Hãy tải lại hồ sơ trước khi thử lại.");
        } else if (currentUser()) {
          const messages: Record<number, string> = {
            400: "Dữ liệu hồ sơ người thuê không hợp lệ.",
            401: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
            403: "Bạn không có quyền tạo hồ sơ người thuê.",
            404: "Không tìm thấy tài khoản khách hàng.",
            422: "Tài khoản không hoạt động hoặc không đủ điều kiện tạo hồ sơ người thuê.",
          };
          this.selectionError.set(messages[error.status] ?? "Không thể tạo hồ sơ người thuê.");
        }
      },
    });
  }

  private resetRoom(): void {
    this.setRentAmount(null);
    this.roomId.set("");
    this.holdId = null;
    this.requiredCustomer = null;
    this.profileHint.set("");
    this.profileSuccess.set("");
    this.profileFormOpen.set(false);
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
      if (hold.status === "EXPIRED") {
        return { error: "Lượt giữ phòng đã hết hạn." };
      }
      if (
        !isOnTimeApprovedHold(hold) || hold.roomStatus !== "RESERVED" ||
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
        this.setRentAmount(room.monthlyRent);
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
    if (matches.length > 1) {
      this.selectionError.set("Khách giữ phòng có nhiều hồ sơ người thuê. Cần xử lý dữ liệu trùng trước khi tạo hợp đồng.");
    }
    this.profileHint.set(matches.length === 0 ? "Tạo hồ sơ người thuê từ tài khoản đã đặt giữ phòng." : "");
    if (matches.length === 0) {
      this.profileFormOpen.set(true);
      const customer = this.users().find((user) => user.id === this.requiredCustomer);
      if (customer && this.selectedUser !== customer.id) this.selectUser(customer.id);
    } else {
      this.profileFormOpen.set(false);
    }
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
          this.setRentAmount(s.room?.monthlyRent ?? null);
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
  readonly parseDate = parseVietnameseDate;
  readonly formatDate = formatRentalDate;
  readonly hasNativeDatePicker =
    typeof HTMLInputElement !== "undefined" && "showPicker" in HTMLInputElement.prototype;
  readonly rentAmount = signal<number | null>(null);
  readonly depositRequired = signal<number | null>(null);
  readonly usesMonthlyRentDeposit = signal(true);

  readonly saving = signal(false);
  readonly errorMessage = signal("");

  private readonly uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  setRentAmount(amount: number | null): void {
    this.rentAmount.set(amount);
    if (this.usesMonthlyRentDeposit()) this.useMonthlyRentDeposit();
  }

  setDepositRequired(amount: number | null): void {
    this.usesMonthlyRentDeposit.set(false);
    this.depositRequired.set(amount);
  }

  useMonthlyRentDeposit(): void {
    const rent = this.rentAmount();
    this.usesMonthlyRentDeposit.set(true);
    this.depositRequired.set(rent !== null && Number.isSafeInteger(rent) && rent >= 0 ? rent : null);
  }

  private isUncertainWrite(error: HttpErrorResponse): boolean {
    return ![400, 401, 403, 404, 409, 422].includes(error.status);
  }

  private matchesDraft(contract: RentalContract, request: CreateRentalContractRequest): boolean {
    return contract.status === "DRAFT" &&
      (contract.holdId ?? null) === (request.holdId ?? null) &&
      contract.roomId === request.roomId &&
      contract.tenantProfileId === request.tenantProfileId &&
      contract.startDate === request.startDate &&
      contract.endDate === request.endDate &&
      contract.rentAmount === request.rentAmount &&
      contract.depositRequired === request.depositRequired;
  }

  private requireDraftReview(): void {
    this.errorMessage.set("Đã có hợp đồng liên quan. Hãy mở danh sách hợp đồng để đối chiếu trước khi tiếp tục.");
  }

  private findDraft(contracts: RentalContract[], request: CreateRentalContractRequest) {
    const candidates = request.holdId
      ? contracts.filter((contract) => contract.holdId === request.holdId)
      : contracts.filter((contract) => this.matchesDraft(contract, request) ||
          (request.creationRequestId && contract.roomId === request.roomId &&
            contract.creationRequestId === request.creationRequestId));
    if (!candidates.length) return null;

    const [existing] = candidates;
    if (candidates.length === 1 && this.matchesDraft(existing, request) &&
        this.uuidPattern.test(existing.id) && (request.holdId ||
          (request.creationRequestId && existing.creationRequestId === request.creationRequestId))) {
      void this.router.navigate(["/owner/contracts", existing.id]);
      return "identified";
    }

    this.requireDraftReview();
    return "review";
  }

  createContract(): void {
    if (this.saving() || this.loadingSelection() || this.creatingTenant() || !this.tenantsLoaded() || (this.linkedSelection() && !this.linkedRoom())) return;

    this.errorMessage.set("");

    const roomId = this.roomId().trim();
    const tenantId = this.tenantProfileId().trim();
    const startDate = parseVietnameseDate(this.startDate());
    const endDate = parseVietnameseDate(this.endDate());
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
      this.errorMessage.set("Nhập ngày bắt đầu và ngày kết thúc hợp lệ theo định dạng dd/MM/yyyy.");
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
    const validSelection = () => current() && roomId === this.roomId() &&
      tenantId === this.tenantProfileId() && this.isSelectableTenant(tenantId);
    const requestKey = JSON.stringify([session, payload]);
    const unresolved = this.unresolvedDrafts.get(requestKey);

    const eligibility = link
      ? this.linkedEligibility(link).pipe(map((result) => !!result.hold &&
          result.hold.customerId === this.requiredCustomer))
      : this.data.roomEligibility(roomId).pipe(map((result) => result?.eligible === true &&
          result.roomId === roomId && result.roomStatus === "AVAILABLE" &&
          result.requiresHoldId === false && !result.holdId));

    // A check for the same unresolved submission is always read-only.
    const operation = unresolved
      ? this.reconcileDraft(unresolved, requestKey, validSelection)
      : this.rentalService.getContracts().pipe(
          switchMap((contracts) => {
            if (!validSelection() || this.findDraft(contracts, payload)) return EMPTY;
            return eligibility;
          }),
          switchMap((eligible) => {
            if (!validSelection()) return EMPTY;
            if (!eligible) {
              this.resetRoom();
              this.errorMessage.set("Phòng hoặc lượt giữ hiện không còn đủ điều kiện. Hãy tải lại.");
              return EMPTY;
            }
            const request = payload.holdId ? payload : {
              ...payload, creationRequestId: crypto.randomUUID(),
            };
            // Keep the request even if the subscription ends before a response arrives.
            this.unresolvedDrafts.set(requestKey, request);
            return this.rentalService.createContract(request).pipe(
              switchMap((contract) => {
                if (!validSelection()) return EMPTY;
                if (contract && this.uuidPattern.test(contract.id) &&
                    this.matchesDraft(contract, request) &&
                    (request.holdId || request.creationRequestId === contract.creationRequestId)) {
                  this.unresolvedDrafts.delete(requestKey);
                  void this.router.navigate(["/owner/contracts", contract.id]);
                  return EMPTY;
                }
                return this.reconcileDraft(request, requestKey, validSelection);
              }),
              catchError((error: HttpErrorResponse) => {
                if (!validSelection()) return EMPTY;
                if (this.isUncertainWrite(error)) return this.reconcileDraft(request, requestKey, validSelection);

                this.unresolvedDrafts.delete(requestKey);
                if (error.status === 409 && error.error?.message === "DRAFT_REVIEW_REQUIRED") {
                  this.requireDraftReview();
                  return EMPTY;
                }
                if (error.status === 409 && request.holdId) {
                  return this.reconcileDraft(request, requestKey, validSelection,
                    "Trạng thái phòng hoặc lượt giữ đã thay đổi. Hãy kiểm tra danh sách hợp đồng.");
                }

                const messages: Record<number, string> = {
                  400: "Dữ liệu hợp đồng không hợp lệ. Vui lòng kiểm tra lại.",
                  401: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
                  403: "Bạn không có quyền tạo hợp đồng hoặc truy cập phòng này.",
                  404: "Không tìm thấy hồ sơ người thuê hoặc tài nguyên liên quan.",
                  409: "Trạng thái phòng, lượt giữ hoặc yêu cầu đã thay đổi. Hãy kiểm tra danh sách hợp đồng.",
                  422: "Phòng, lượt giữ hoặc hồ sơ người thuê không đủ điều kiện tạo hợp đồng.",
                };
                this.errorMessage.set(messages[error.status] ?? "Không thể tạo hợp đồng.");
                return EMPTY;
              }),
            );
          }),
        );

    operation.pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        this.pendingDrafts.delete(draftKey);
        if (current()) this.saving.set(false);
      }),
    ).subscribe({
      error: (error: HttpErrorResponse) => {
        if (!validSelection()) return;
        this.errorMessage.set(error.status === 404
          ? "Không tìm thấy phòng hoặc lượt giữ. Hãy tải lại."
          : "Chưa kiểm tra được hợp đồng hoặc điều kiện phòng. Vui lòng thử lại.");
      },
    });
  }

  private reconcileDraft(
    request: CreateRentalContractRequest,
    requestKey: string,
    current: () => boolean,
    unresolvedMessage = "Chưa xác nhận được kết quả tạo hợp đồng. Gửi lại cùng điều khoản chỉ kiểm tra kết quả.",
  ) {
    return this.rentalService.getContracts().pipe(
      map((contracts) => {
        if (!current()) return;
        const result = this.findDraft(contracts, request);
        if (result === "identified") this.unresolvedDrafts.delete(requestKey);
        if (!result) this.errorMessage.set(unresolvedMessage);
      }),
      catchError(() => {
        if (current()) this.errorMessage.set(unresolvedMessage);
        return EMPTY;
      }),
    );
  }
}
