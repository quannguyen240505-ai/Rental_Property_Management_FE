import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";

import { TestBed } from "@angular/core/testing";
import { provideRouter, Router } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { of, Subject, throwError } from "rxjs";
import { vi } from "vitest";

import { ContractCreate } from "./contract-create";
import { RentalService } from "../rental.service";
import { RentalContract } from "../rental.model";

describe("ContractCreate", () => {
  let component: ContractCreate;
  let createContractMock: ReturnType<typeof vi.fn>;
  let navigateMock: ReturnType<typeof vi.fn>;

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
    component.startDate.set("2026-12-01");
    component.endDate.set("2027-12-01");
    component.rentAmount.set(3500000);
    component.depositRequired.set(7000000);
  }

  beforeEach(async () => {
    createContractMock = vi.fn().mockReturnValue(of(mockContract));
    navigateMock = vi.fn().mockResolvedValue(true);

    await TestBed.configureTestingModule({
      imports: [ContractCreate],
      providers: [
        provideHttpClient(),
        {
          provide: RentalService,
          useValue: { createContract: createContractMock },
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
    component.endDate.set("2026-11-30");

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
    });

    expect(navigateMock).toHaveBeenCalledWith(["/owner/contracts", contractId]);

    expect(component.saving()).toBe(false);
  });

  it("should handle conflict error 409", () => {
    fillValidForm();

    createContractMock.mockReturnValue(throwError(() => ({ status: 409 })));

    component.createContract();

    expect(component.errorMessage()).toContain("trùng thời gian");
    expect(component.saving()).toBe(false);
  });

  it("should prevent duplicate requests while saving", () => {
    fillValidForm();

    const pendingRequest = new Subject<RentalContract>();
    createContractMock.mockReturnValue(pendingRequest.asObservable());

    component.createContract();
    component.createContract();

    expect(createContractMock).toHaveBeenCalledOnce();
    expect(component.saving()).toBe(true);

    pendingRequest.next(mockContract);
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
    roomStatus: "RESERVED", expiresAt: "2099-12-29T09:30:00",
  };
  const room = { id: roomId, propertyId, status: "RESERVED", code: "QA101", title: "Phòng QA", monthlyRent: 3500000 };
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let createMock: ReturnType<typeof vi.fn>;
  let contractsMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    createMock = vi.fn().mockReturnValue(of({ id: otherId }));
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
    component.startDate.set("2026-12-31");
    component.endDate.set("2027-12-31");
    component.depositRequired.set(500000);
  }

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
    ["hết hạn", { expiresAt: "2020-12-29T09:30:00" }, {}, /hết hạn/],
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
    expect(component.selectionError()).toContain("đã được dùng");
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

  it("blocks a second DRAFT for a hold even before that hold is consumed", async () => {
    const component = await harness.navigateByUrl(link(), ContractCreate);
    initialDirectory();
    http.expectOne(`/api/rooms/${roomId}/contract-eligibility`).flush(eligibility);
    http.expectOne(`/api/room-holds/${holdId}`).flush(hold);
    http.expectOne(`/api/rooms/${roomId}`).flush(room);
    contractsMock.mockReturnValue(of([{ holdId, status: "DRAFT" }]));
    fillDates(component);
    component.createContract();
    http.expectOne(`/api/rooms/${roomId}/contract-eligibility`).flush(eligibility);
    http.expectOne(`/api/room-holds/${holdId}`).flush(hold);
    expect(component.selectionError()).toContain("đã có hợp đồng");
    expect(createMock).not.toHaveBeenCalled();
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
