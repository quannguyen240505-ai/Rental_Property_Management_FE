import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";

import { TestBed } from "@angular/core/testing";
import { provideRouter, Router } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { of, Subject, throwError } from "rxjs";
import { vi } from "vitest";

import { ContractCreate } from "./contract-create";
import { RentalService } from "../rental.service";
import { CreateRentalContractRequest, RentalContract } from "../rental.model";
import { DemoDataService } from "../../../shared/demo-data.service";

describe("ContractCreate", () => {
  let component: ContractCreate;
  let createContractMock: ReturnType<typeof vi.fn>;
  let navigateMock: ReturnType<typeof vi.fn>;
  let contractsMock: ReturnType<typeof vi.fn>;
  let eligibilityMock: ReturnType<typeof vi.fn>;

  const roomId = "22222222-2222-4222-8222-222222222222";
  const tenantId = "11111111-1111-4111-8111-111111111111";
  const contractId = "b2744aa2-251e-4a7a-935f-20c39ce36928";

  const mockContract: RentalContract = {
    id: contractId,
    roomId,
    tenantProfileId: tenantId,
    status: "DRAFT",
    startDate: "2026-12-01",
    endDate: "2027-12-01",
    rentAmount: 3500000,
    depositRequired: 7000000,
  };

  function fillValidForm(): void {
    component.tenantsLoaded.set(true);
    component.tenants.set([{ id: tenantId, userId: null, fullName: "QA", phone: "", email: "" }]);
    component.roomId.set(roomId);
    component.tenantProfileId.set(tenantId);
    component.startDate.set("01/12/2026");
    component.endDate.set("01/12/2027");
    component.rentAmount.set(3500000);
    component.depositRequired.set(7000000);
  }

  beforeEach(async () => {
    createContractMock = vi.fn((request: CreateRentalContractRequest) =>
      of({ ...mockContract, ...request }));
    navigateMock = vi.fn().mockResolvedValue(true);
    contractsMock = vi.fn().mockReturnValue(of([]));
    eligibilityMock = vi.fn().mockReturnValue(of({
      roomId, eligible: true, roomStatus: "AVAILABLE", requiresHoldId: false, holdId: null,
    }));

    await TestBed.configureTestingModule({
      imports: [ContractCreate],
      providers: [
        provideHttpClient(),
        {
          provide: RentalService,
          useValue: { createContract: createContractMock, getContracts: contractsMock },
        },
        {
          provide: DemoDataService, useValue: { roomEligibility: eligibilityMock },
        },
        {
          provide: Router,
          useValue: { navigate: navigateMock },
        },
      ],
    })
      .overrideComponent(ContractCreate, {
        set: { template: "" },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(ContractCreate);
    component = fixture.componentInstance;
  });

  it("suggests a month of rent until the owner enters a separate deposit", () => {
    component.setRentAmount(10000);
    expect(component.depositRequired()).toBe(10000);
    component.setDepositRequired(0);
    component.setRentAmount(20000);
    expect(component.depositRequired()).toBe(0);
    component.useMonthlyRentDeposit();
    expect(component.depositRequired()).toBe(20000);
    component.setRentAmount(null);
    expect(component.depositRequired()).toBeNull();
  });

  it("should create component", () => {
    expect(component).toBeTruthy();
  });

  it("blocks a directly selected profile when its account has duplicate profiles", () => {
    fillValidForm();
    const profile = { ...component.tenants()[0], userId: "22222222-2222-4222-8222-222222222223" };
    component.tenants.set([profile, { ...profile, id: "11111111-1111-4111-8111-111111111112" }]);
    component.selectTenant(profile.id);
    expect(component.selectionError()).toContain("nhiều hồ sơ người thuê");
    expect(component.canSubmit()).toBe(false);
    component.createContract();
    expect(createContractMock).not.toHaveBeenCalled();
  });

  it("should reject invalid UUID", () => {
    fillValidForm();
    component.roomId.set("abc123");

    component.createContract();

    expect(createContractMock).not.toHaveBeenCalled();
    expect(component.errorMessage()).toContain("UUID");
  });

  it("should reject end date before start date", () => {
    fillValidForm();
    component.endDate.set("30/11/2026");

    component.createContract();

    expect(createContractMock).not.toHaveBeenCalled();
    expect(component.errorMessage()).toContain("Ngày kết thúc");
  });

  it("should reject negative rent amount", () => {
    fillValidForm();
    component.rentAmount.set(-1000);

    component.createContract();

    expect(createContractMock).not.toHaveBeenCalled();
    expect(component.errorMessage()).toContain("số nguyên không âm");
  });

  it("should reject missing required amount", () => {
    fillValidForm();
    component.depositRequired.set(null);

    component.createContract();

    expect(createContractMock).not.toHaveBeenCalled();
    expect(component.errorMessage()).not.toBe("");
  });

  it("should create DRAFT contract successfully", () => {
    fillValidForm();

    component.createContract();

    expect(createContractMock).toHaveBeenCalledWith({
      roomId,
      tenantProfileId: tenantId,
      startDate: "2026-12-01",
      endDate: "2027-12-01",
      rentAmount: 3500000,
      depositRequired: 7000000,
      creationRequestId: expect.stringMatching(/^[\da-f-]{36}$/i),
    });

    expect(navigateMock).toHaveBeenCalledWith(["/owner/contracts", contractId]);

    expect(component.saving()).toBe(false);
  });

  it("should handle conflict error 409", () => {
    fillValidForm();

    createContractMock.mockReturnValue(throwError(() => ({ status: 409 })));

    component.createContract();

    expect(component.errorMessage()).toContain("đã thay đổi");
    expect(component.saving()).toBe(false);
  });

  it.each([
    ["dates", { startDate: "2024-12-01", endDate: "2025-12-01" }],
    ["rent", { rentAmount: 3000000 }],
    ["deposit", { depositRequired: 3000000 }],
  ])("creates a new DRAFT when an older room/tenant DRAFT has different %s", (_field, changed) => {
    fillValidForm();
    contractsMock.mockReturnValue(of([{ ...mockContract, ...changed,
      id: "33333333-3333-4333-8333-333333333333" }]));

    component.createContract();

    expect(createContractMock).toHaveBeenCalledOnce();
    expect(navigateMock).toHaveBeenCalledExactlyOnceWith(["/owner/contracts", contractId]);
  });

  it.each([1, 2])("requires review of %s identical pre-existing DRAFT(s)", (count) => {
    fillValidForm();
    contractsMock.mockReturnValue(of([mockContract, {
      ...mockContract, id: "33333333-3333-4333-8333-333333333333",
    }].slice(0, count)));

    component.createContract();

    expect(component.errorMessage()).toContain("đối chiếu");
    expect(navigateMock).not.toHaveBeenCalled();
    expect(createContractMock).not.toHaveBeenCalled();
  });

  it("allows a legitimate subsequent period after an earlier contract", () => {
    fillValidForm();
    component.startDate.set("01/12/2027");
    component.endDate.set("19/05/2028");
    contractsMock.mockReturnValue(of([{ ...mockContract, status: "COMPLETED" }]));
    component.createContract();
    expect(createContractMock).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      startDate: "2027-12-01", endDate: "2028-05-19",
    }));
  });

  it("does not POST when room eligibility has changed", () => {
    fillValidForm();
    eligibilityMock.mockReturnValue(of({ roomId, eligible: false, roomStatus: "OCCUPIED" }));
    component.createContract();
    expect(component.errorMessage()).toContain("không còn đủ điều kiện");
    expect(createContractMock).not.toHaveBeenCalled();
  });

  it.each([0, 408, 504])("reconciles a committed POST with unknown HTTP outcome %s by request ID", (status) => {
    fillValidForm();
    const unrelated = { ...mockContract, rentAmount: 1,
      id: "33333333-3333-4333-8333-333333333333" };
    contractsMock.mockReturnValueOnce(of([unrelated])).mockImplementationOnce(() =>
      of([unrelated, { ...mockContract, creationRequestId: createContractMock.mock.calls[0][0].creationRequestId }]));
    createContractMock.mockReturnValue(throwError(() => ({ status })));

    component.createContract();

    expect(contractsMock).toHaveBeenCalledTimes(2);
    expect(createContractMock).toHaveBeenCalledOnce();
    expect(navigateMock).toHaveBeenCalledExactlyOnceWith(["/owner/contracts", contractId]);
  });

  it("does not navigate on a timeout when matching terms have no matching request ID", () => {
    fillValidForm();
    contractsMock.mockReturnValueOnce(of([])).mockReturnValue(of([mockContract]));
    createContractMock.mockReturnValue(throwError(() => ({ status: 408 })));

    component.createContract();
    component.createContract();

    expect(component.errorMessage()).toContain("đối chiếu");
    expect(createContractMock).toHaveBeenCalledOnce();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it("rechecks via GET even when the first lookup and the next lookup find nothing", () => {
    fillValidForm();
    createContractMock.mockReturnValue(throwError(() => ({ status: 0 })));

    component.createContract();
    component.createContract();

    expect(contractsMock).toHaveBeenCalledTimes(3);
    expect(createContractMock).toHaveBeenCalledOnce();
    expect(navigateMock).not.toHaveBeenCalled();
    expect(component.errorMessage()).toContain("Chưa xác nhận");
  });

  it("requires explicit review after a concurrent server conflict", () => {
    fillValidForm();
    createContractMock.mockReturnValue(throwError(() =>
      ({ status: 409, error: { message: "DRAFT_REVIEW_REQUIRED" } })));
    component.createContract();
    expect(contractsMock).toHaveBeenCalledOnce();
    expect(createContractMock).toHaveBeenCalledOnce();
    expect(navigateMock).not.toHaveBeenCalled();
    expect(component.errorMessage()).toContain("đối chiếu");
  });

  it.each(["31/11/2026", "11/1/2026", "2026-11-01", "11-01-2026", "11/01/26"])(
    "rejects invalid or non-dd/MM/yyyy input %s before submitting", (value) => {
      fillValidForm();
      component.startDate.set(value);
      component.createContract();
      expect(createContractMock).not.toHaveBeenCalled();
      expect(component.errorMessage()).toContain("dd/MM/yyyy");
    },
  );

  it("does not retry an ambiguous POST while the contract list is unavailable", () => {
    fillValidForm();
    const offline = throwError(() => ({ status: 0 }));
    contractsMock.mockReturnValue(offline).mockReturnValueOnce(of([]));
    createContractMock.mockReturnValue(offline);
    component.createContract();
    expect(component.errorMessage()).toContain("Chưa xác nhận");
    component.createContract();
    expect(contractsMock).toHaveBeenCalledTimes(3);
    expect(createContractMock).toHaveBeenCalledOnce();
  });

  it("should prevent duplicate requests while saving", () => {
    fillValidForm();

    const pendingRequest = new Subject<RentalContract>();
    createContractMock.mockReturnValue(pendingRequest.asObservable());

    component.createContract();
    component.createContract();

    expect(createContractMock).toHaveBeenCalledOnce();
    expect(component.saving()).toBe(true);

    pendingRequest.next({ ...mockContract, ...createContractMock.mock.calls[0][0] });
    pendingRequest.complete();

    expect(component.saving()).toBe(false);
  });
});

describe("ContractCreate linked hold navigation", () => {
  const roomId = "22222222-2222-4222-8222-222222222222";
  const holdId = "22222222-2222-4222-8222-222222222223";
  const propertyId = "22222222-2222-4222-8222-222222222224";
  const customerId = "22222222-2222-4222-8222-222222222225";
  const tenantId = "22222222-2222-4222-8222-222222222226";
  const otherId = "22222222-2222-4222-8222-222222222227";
  const path = "/owner/contracts/new";
  const link = (room = roomId, hold = holdId) => `${path}?roomId=${room}&holdId=${hold}`;
  const eligibility = {
    roomId, holdId, propertyId, customerId, eligible: true,
    roomStatus: "RESERVED", requiresHoldId: true, holdStatus: "APPROVED", reason: null,
  };
  const hold = {
    id: holdId, roomId, propertyId, customerId, status: "APPROVED",
    roomStatus: "RESERVED", expiresAt: "2099-12-29T09:30:00", approvedAt: "2099-12-28T09:30:00",
  };
  const room = { id: roomId, propertyId, status: "RESERVED", code: "QA101", title: "Phòng QA", monthlyRent: 3500000 };
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let createMock: ReturnType<typeof vi.fn>;
  let contractsMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    createMock = vi.fn((request: CreateRentalContractRequest) =>
      of({ ...request, id: otherId, status: "DRAFT" }));
    contractsMock = vi.fn().mockReturnValue(of([]));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: "owner/contracts/new", component: ContractCreate }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RentalService, useValue: { createContract: createMock, getContracts: contractsMock } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => http.verify());

  function initialDirectory() {
    http.expectOne("/api/tenant-profiles").flush([
      { id: otherId, userId: otherId, fullName: "Khách khác" },
      { id: tenantId, userId: customerId, fullName: "Khách giữ phòng" },
    ]);
    http.expectOne("/api/users").flush([]);
  }

  function fillDates(component: ContractCreate) {
    component.startDate.set("31/12/2026");
    component.endDate.set("31/12/2027");
    component.depositRequired.set(500000);
  }

  it("submits the two M303 Vietnamese entries as ISO from the rendered form", async () => {
    const component = await harness.navigateByUrl(link(), ContractCreate);
    initialDirectory();
    http.expectOne("/api/rooms/" + roomId + "/contract-eligibility").flush(eligibility);
    http.expectOne("/api/room-holds/" + holdId).flush(hold);
    http.expectOne("/api/rooms/" + roomId).flush(room);
    harness.detectChanges();

    const start = harness.routeNativeElement!.querySelector<HTMLInputElement>("#startDate")!;
    const end = harness.routeNativeElement!.querySelector<HTMLInputElement>("#endDate")!;
    vi.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
    expect(start.type).toBe("text");
    expect(start.placeholder).toBe("dd/MM/yyyy");
    start.value = "01/11/2026";
    start.dispatchEvent(new Event("input"));
    end.value = "01/05/2027";
    end.dispatchEvent(new Event("input"));
    component.createContract();

    http.expectOne("/api/rooms/" + roomId + "/contract-eligibility").flush(eligibility);
    http.expectOne("/api/room-holds/" + holdId).flush(hold);
    expect(createMock).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      startDate: "2026-11-01", endDate: "2027-05-01", holdId,
    }));
    expect(createMock.mock.calls[0][0]).not.toHaveProperty("creationRequestId");
  });

  it("prefills room, hold and tenant only after matching the live linked data", async () => {
    const component = await harness.navigateByUrl(link() + "&customerId=" + otherId, ContractCreate);
    initialDirectory();
    http.expectOne(`/api/rooms/${roomId}/contract-eligibility`).flush(eligibility);
    http.expectOne(`/api/rooms/${roomId}`).flush(room);
    expect(component.roomId()).toBe("");
    expect(component.tenantProfileId()).toBe("");
    http.expectOne(`/api/room-holds/${holdId}`).flush(hold);
    harness.detectChanges();
    expect(component.roomId()).toBe(roomId);
    expect(component.holdId).toBe(holdId);
    expect(component.requiredCustomer).toBe(customerId);
    expect(component.tenantProfileId()).toBe(tenantId);
    expect(component.rentAmount()).toBe(room.monthlyRent);
    expect(harness.routeNativeElement?.textContent).toContain(room.code);
    expect(harness.routeNativeElement?.querySelector("app-room-picker")).toBeNull();
  });

  it.each([
    ["sai phòng", { roomId: otherId }, {}, /không thuộc phòng/],
    ["hết hạn", { status: "EXPIRED" }, {}, /hết hạn/],
    ["duyệt đúng lúc hết hạn", { approvedAt: hold.expiresAt }, {}, /không còn đủ điều kiện/],
    ["duyệt sau hạn", { approvedAt: "2100-01-01T00:00:00" }, {}, /không còn đủ điều kiện/],
    ["thiếu thời gian duyệt", { approvedAt: null }, {}, /không còn đủ điều kiện/],
    ["đã dùng", { status: "CONSUMED", roomStatus: "OCCUPIED" }, {}, /đã được dùng/],
    ["sai khách", {}, { customerId: otherId }, /không còn đủ điều kiện/],
    ["đã hủy", { status: "CANCELLED" }, { eligible: false }, /không còn đủ điều kiện/],
    ["đã đổi lượt giữ", {}, { holdId: otherId }, /không còn đủ điều kiện/],
  ] as const)("blocks a linked hold when %s", async (_case, holdPatch, eligibilityPatch, message) => {
    const component = await harness.navigateByUrl(link(), ContractCreate);
    initialDirectory();
    http.expectOne(`/api/rooms/${roomId}/contract-eligibility`).flush({ ...eligibility, ...eligibilityPatch });
    http.expectOne(`/api/room-holds/${holdId}`).flush({ ...hold, ...holdPatch });
    http.expectOne(`/api/rooms/${roomId}`).flush(room);
    expect(component.selectionError()).toMatch(message);
    expect(component.roomId()).toBe("");
    expect(component.holdId).toBeNull();
    expect(component.tenantProfileId()).toBe("");
    component.createContract();
    expect(createMock).not.toHaveBeenCalled();
  });

  it("blocks malformed or duplicate parameters without room lookups, and keeps direct navigation usable", async () => {
    const component = await harness.navigateByUrl(link() + "&holdId=" + otherId, ContractCreate);
    initialDirectory();
    expect(component.selectionError()).toContain("Liên kết tạo hợp đồng không hợp lệ");
    http.expectNone((req) => req.url.includes("/api/room"));
    await harness.navigateByUrl(path, ContractCreate);
    http.expectOne("/api/properties").flush([]);
    harness.detectChanges();
    expect(component.linkedSelection()).toBe(false);
    expect(harness.routeNativeElement?.querySelector("app-room-picker")).toBeTruthy();
  });

  it("reloads eligibility before submission and refuses a hold consumed after opening", async () => {
    const component = await harness.navigateByUrl(link(), ContractCreate);
    initialDirectory();
    http.expectOne(`/api/rooms/${roomId}/contract-eligibility`).flush(eligibility);
    http.expectOne(`/api/room-holds/${holdId}`).flush(hold);
    http.expectOne(`/api/rooms/${roomId}`).flush(room);
    fillDates(component);
    component.createContract();
    component.createContract();
    const latestHold = http.expectOne(`/api/room-holds/${holdId}`);
    const latestRoom = http.expectOne(`/api/rooms/${roomId}/contract-eligibility`);
    expect(createMock).not.toHaveBeenCalled();
    latestRoom.flush({ ...eligibility, eligible: false, roomStatus: "OCCUPIED" });
    latestHold.flush({ ...hold, status: "CONSUMED", roomStatus: "OCCUPIED" });
    expect(component.errorMessage()).toContain("không còn đủ điều kiện");
    expect(component.roomId()).toBe("");
    expect(createMock).not.toHaveBeenCalled();
  });

  it("waits for the rendered tenant selection and refuses duplicate profiles", async () => {
    const component = await harness.navigateByUrl(link(), ContractCreate);
    const directory = http.expectOne("/api/tenant-profiles");
    http.expectOne("/api/users").flush([]);
    http.expectOne(`/api/rooms/${roomId}/contract-eligibility`).flush(eligibility);
    http.expectOne(`/api/room-holds/${holdId}`).flush(hold);
    http.expectOne(`/api/rooms/${roomId}`).flush(room);
    fillDates(component);
    component.createContract();
    expect(createMock).not.toHaveBeenCalled();
    directory.flush([{ id: tenantId, userId: customerId }, { id: otherId, userId: customerId }]);
    harness.detectChanges();
    expect(component.tenantProfileConflict()).toBe(true);
    expect(component.tenantProfileId()).toBe("");
    component.selectTenant(tenantId);
    component.createContract();
    expect(createMock).not.toHaveBeenCalled();
  });

  it("opens an existing DRAFT for a hold before attempting a second POST", async () => {
    const component = await harness.navigateByUrl(link(), ContractCreate);
    initialDirectory();
    http.expectOne(`/api/rooms/${roomId}/contract-eligibility`).flush(eligibility);
    http.expectOne(`/api/room-holds/${holdId}`).flush(hold);
    http.expectOne(`/api/rooms/${roomId}`).flush(room);
    const navigate = vi.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
    contractsMock.mockReturnValue(of([{
      id: otherId, roomId, tenantProfileId: tenantId, holdId, status: "DRAFT",
      startDate: "2026-12-31", endDate: "2027-12-31", rentAmount: room.monthlyRent, depositRequired: 500000,
    }]));
    fillDates(component);
    component.createContract();
    expect(navigate).toHaveBeenCalledWith(["/owner/contracts", otherId]);
    expect(createMock).not.toHaveBeenCalled();
  });

  it.each([
    ["2020-01-01T00:00:00", "2020-01-02T00:00:00"],
    ["2020-01-02T00:00:00.000001", "2020-01-02T00:00:00.000002"],
  ])("can submit after the deadline when approved at %s before %s", async (approvedAt, expiresAt) => {
    const oldHold = { ...hold, approvedAt, expiresAt };
    const component = await harness.navigateByUrl(link(), ContractCreate);
    initialDirectory();
    http.expectOne(`/api/rooms/${roomId}/contract-eligibility`).flush(eligibility);
    http.expectOne(`/api/room-holds/${holdId}`).flush(oldHold);
    http.expectOne(`/api/rooms/${roomId}`).flush(room);
    const navigate = vi.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
    fillDates(component);
    component.createContract();
    http.expectOne(`/api/rooms/${roomId}/contract-eligibility`).flush(eligibility);
    http.expectOne(`/api/room-holds/${holdId}`).flush(oldHold);
    expect(createMock).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith(["/owner/contracts", otherId]);
  });

  it.each([
    [false, 200], [false, 201], [true, 200], [true, 201],
  ])("uses the canonical tenant response (linked=%s, HTTP %s)", async (linked, status) => {
    const component = await harness.navigateByUrl(linked ? link() : path, ContractCreate);
    http.expectOne("/api/tenant-profiles").flush([]);
    http.expectOne("/api/users").flush([{ id: customerId, status: "ACTIVE", role: "CUSTOMER" }]);
    if (linked) {
      http.expectOne("/api/rooms/" + roomId + "/contract-eligibility").flush(eligibility);
      http.expectOne("/api/room-holds/" + holdId).flush(hold);
      http.expectOne("/api/rooms/" + roomId).flush(room);
    } else {
      http.expectOne("/api/properties").flush([]);
    }
    component.selectUser(customerId);
    component.createTenant();
    component.createTenant();
    expect(component.creatingTenant()).toBe(true);
    http.expectOne({ url: "/api/tenant-profiles", method: "POST" }).flush(
      { id: tenantId, userId: customerId }, { status, statusText: status === 201 ? "Created" : "OK" },
    );
    expect(component.tenantProfileId()).toBe(tenantId);
    component.selectUser(customerId);
    component.createTenant();
    http.expectNone({ url: "/api/tenant-profiles", method: "POST" });
  });

  it.each([[404, "Không tìm thấy"], [422, "không đủ điều kiện"]])(
    "shows account validation failure HTTP %s", async (status, message) => {
      const component = await harness.navigateByUrl(path, ContractCreate);
      http.expectOne("/api/properties").flush([]);
      http.expectOne("/api/tenant-profiles").flush([]);
      http.expectOne("/api/users").flush([{ id: customerId, status: "ACTIVE", role: "CUSTOMER" }]);
      component.selectUser(customerId);
      component.createTenant();
      http.expectOne({ url: "/api/tenant-profiles", method: "POST" }).flush({}, { status, statusText: "Rejected" });
      expect(component.selectionError()).toContain(message);
      expect(component.tenantsLoaded()).toBe(true);
    },
  );

  it("requires a newer directory read after an ambiguous profile POST", async () => {
    const component = await harness.navigateByUrl(path, ContractCreate);
    http.expectOne("/api/properties").flush([]);
    http.expectOne("/api/tenant-profiles").flush([]);
    http.expectOne("/api/users").flush([{ id: customerId, status: "ACTIVE", role: "CUSTOMER" }]);
    component.selectUser(customerId);
    component.createTenant();
    const post = http.expectOne({ url: "/api/tenant-profiles", method: "POST" });
    component.loadTenants();
    const beforeOutcome = http.expectOne({ url: "/api/tenant-profiles", method: "GET" });
    post.flush({}, { status: 503, statusText: "Unavailable" });
    beforeOutcome.flush([]);
    expect(component.selectionError()).toContain("chưa sẵn sàng");
    expect(component.tenantsLoaded()).toBe(false);
    component.createTenant();
    http.expectNone({ url: "/api/tenant-profiles", method: "POST" });

    component.loadTenants();
    http.expectOne({ url: "/api/tenant-profiles", method: "GET" }).flush([{ id: tenantId, userId: customerId }]);
    component.createTenant();
    expect(component.tenantProfileId()).toBe(tenantId);
    http.expectNone({ url: "/api/tenant-profiles", method: "POST" });
  });

  it("keeps a changed customer selection when the previous profile POST completes", async () => {
    const component = await harness.navigateByUrl(path, ContractCreate);
    http.expectOne("/api/properties").flush([]);
    http.expectOne("/api/tenant-profiles").flush([]);
    http.expectOne("/api/users").flush([customerId, otherId].map((id) => ({
      id, status: "ACTIVE", role: "CUSTOMER",
    })));
    component.selectUser(customerId);
    component.createTenant();
    const post = http.expectOne({ url: "/api/tenant-profiles", method: "POST" });
    component.selectUser(otherId);
    post.flush({ id: tenantId, userId: customerId }, { status: 201, statusText: "Created" });
    expect(component.selectedUser).toBe(otherId);
    expect(component.tenantProfileId()).toBe("");
    expect(component.creatingTenant()).toBe(false);
  });

  it("does not apply a stale tenant response after switching rooms in the direct flow", async () => {
    const component = await harness.navigateByUrl(path, ContractCreate);
    http.expectOne("/api/properties").flush([]);
    http.expectOne("/api/tenant-profiles").flush([]);
    http.expectOne("/api/users").flush([{ id: customerId, status: "ACTIVE", role: "CUSTOMER" }]);
    const selectRoom = (id: string) => {
      component.selectRoom({ roomId: id, propertyId, room: null });
      http.expectOne("/api/rooms/" + id + "/contract-eligibility").flush({
        roomId: id, eligible: true, roomStatus: "AVAILABLE", requiresHoldId: false,
        holdId: null, customerId: null,
      });
    };

    selectRoom(roomId);
    component.selectUser(customerId);
    component.createTenant();
    const post = http.expectOne({ url: "/api/tenant-profiles", method: "POST" });
    selectRoom(otherId);
    post.flush({ id: tenantId, userId: customerId }, { status: 201, statusText: "Created" });
    expect(component.roomId()).toBe(otherId);
    expect(component.tenantProfileId()).toBe("");
    expect(component.creatingTenant()).toBe(false);
  });

  it.each([true, false])("ignores stale tenant POST success or error after switching hold (%s)", async (success) => {
    const component = await harness.navigateByUrl(link(), ContractCreate);
    http.expectOne("/api/tenant-profiles").flush([{ id: tenantId, userId: otherId }]);
    http.expectOne("/api/users").flush([{ id: customerId, status: "ACTIVE", role: "CUSTOMER" }]);
    http.expectOne(`/api/rooms/${roomId}/contract-eligibility`).flush(eligibility);
    http.expectOne(`/api/room-holds/${holdId}`).flush(hold);
    http.expectOne(`/api/rooms/${roomId}`).flush(room);
    component.selectedUser = customerId;
    component.createTenant();
    component.createTenant();
    const post = http.expectOne({ url: "/api/tenant-profiles", method: "POST" });
    await harness.navigateByUrl(link(roomId, otherId), ContractCreate);
    const nextEligibility = http.expectOne(`/api/rooms/${roomId}/contract-eligibility`);
    const nextHold = http.expectOne(`/api/room-holds/${otherId}`);
    const nextRoom = http.expectOne(`/api/rooms/${roomId}`);
    if (success) post.flush({ id: otherId, userId: customerId });
    else post.flush({}, { status: 503, statusText: "Unavailable" });
    expect(component.loadingSelection()).toBe(true);
    expect(component.selectionError()).toBe("");
    nextEligibility.flush({ ...eligibility, holdId: otherId, customerId: otherId });
    nextHold.flush({ ...hold, id: otherId, customerId: otherId });
    nextRoom.flush(room);
    expect(component.tenantProfileId()).toBe(tenantId);
    expect(component.loadingSelection()).toBe(false);
  });

  it("ignores a late response for a previous link on the same route", async () => {
    const component = await harness.navigateByUrl(link(), ContractCreate);
    initialDirectory();
    const oldEligibility = http.expectOne(`/api/rooms/${roomId}/contract-eligibility`);
    const oldHold = http.expectOne(`/api/room-holds/${holdId}`);
    const oldRoom = http.expectOne(`/api/rooms/${roomId}`);
    await harness.navigateByUrl(link(roomId, otherId), ContractCreate);
    http.expectOne(`/api/rooms/${roomId}/contract-eligibility`).flush(eligibility);
    const newRoom = http.expectOne(`/api/rooms/${roomId}`);
    http.expectOne(`/api/room-holds/${otherId}`).flush({ status: 404 }, { status: 404, statusText: "Not found" });
    expect(newRoom.cancelled).toBe(true);
    oldEligibility.flush(eligibility);
    oldHold.flush(hold);
    oldRoom.flush(room);
    expect(component.roomId()).toBe("");
    expect(component.selectionError()).toContain("Không tìm thấy");
  });
});
