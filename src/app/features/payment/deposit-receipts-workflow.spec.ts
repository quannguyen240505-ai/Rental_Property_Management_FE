import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ActivatedRoute, convertToParamMap, provideRouter } from "@angular/router";
import { BehaviorSubject } from "rxjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AuthService } from "../../core/auth/auth.service";
import { DepositReceiptsComponent } from "./deposit-receipts.component";
import { APPROVAL_MESSAGES, ApprovalReason } from "./hold-approval-readiness";
import { DepositReceipt, HoldCollectionEligibility, RentalEligibility } from "./payment.service";

const id = "11111111-1111-4111-8111-111111111111";
const second = "22222222-2222-4222-8222-222222222222";
const receiptId = "33333333-3333-4333-8333-333333333333";
const collector = "44444444-4444-4444-8444-444444444444";
const property = "55555555-5555-4555-8555-555555555555";
const room = "66666666-6666-4666-8666-666666666666";
const customer = "77777777-7777-4777-8777-777777777777";
const eligibilityUrl = (holdId = id) => `/api/room-holds/${holdId}/deposit-eligibility`;
const readinessUrl = (holdId = id) => `/api/room-holds/${holdId}/approval-readiness`;
const reference = "DC-APPROVAL";
const rentalUrl = `/api/deposit-receipts/${receiptId}/rental-eligibility`;
const receipt: DepositReceipt = {
  id: receiptId,
  holdId: id,
  propertyId: property,
  roomId: room,
  customerId: customer,
  collectedBy: collector,
  amount: 1250000,
  paymentMethod: "CASH",
  status: "REPORTED",
  evidenceUrl: null,
  receiptReference: "DC-123",
  receiptCode: "DC-123",
  createdAt: "2026-12-29T02:30:00",
};
const active: HoldCollectionEligibility = {
  holdId: id,
  propertyId: property,
  roomId: room,
  customerId: customer,
  holdStatus: "PENDING_VERIFICATION",
  roomStatus: "RESERVED_PENDING",
  expiresAt: "2099-12-29T09:30:00+07:00",
  eligible: true,
  reason: null,
};
const rental: RentalEligibility = {
  receiptId,
  holdId: id,
  propertyId: property,
  roomId: room,
  customerId: customer,
  receiptReference: receipt.receiptReference,
  amount: receipt.amount,
  status: "REPORTED",
  verified: false,
  eligible: false,
  reason: "RECEIPT_NOT_OWNER_VERIFIED",
};

describe("Deposit receipt linked workflow", () => {
  const role = signal("OWNER");
  let params: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let http: HttpTestingController;
  let fixture: ComponentFixture<DepositReceiptsComponent>;
  let component: DepositReceiptsComponent;

  beforeEach(() => {
    localStorage.clear();
    role.set("OWNER");
    params = new BehaviorSubject(convertToParamMap({ holdId: id }));
    TestBed.configureTestingModule({
      imports: [DepositReceiptsComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { role, token: () => "fixture-token", userId: () => collector, activeSessionId: () => 1 },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            get snapshot() { return { queryParamMap: params.value }; },
            queryParamMap: params,
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  function mount() {
    fixture = TestBed.createComponent(DepositReceiptsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    if (role() === "OWNER")
      http.expectOne("/api/users").flush([{ id: customer, fullName: "Nguyễn Minh Anh" }]);
    else http.expectNone("/api/users");
  }

  function lookup(otherId = id) {
    return http.expectOne(
      (req) =>
        req.method === "GET" && req.url === "/api/deposit-receipts" && req.params.get("holdId") === otherId,
    );
  }

  function loaded(
    held: HoldCollectionEligibility = active,
    rows: DepositReceipt[] = [],
    reason: ApprovalReason | null = "RECEIPT_NOT_FOUND",
    scopedCustomer = customer,
  ) {
    lookup(held.holdId).flush(rows);
    http.expectOne(eligibilityUrl(held.holdId)).flush(held);
    http.expectOne(`/api/properties/${property}`).flush({ id: property, name: "Khu trọ An Bình" });
    http
      .expectOne(`/api/rooms/${room}`)
      .flush({ id: room, propertyId: property, title: "Studio có ban công", code: "A101" });
    if (role() === "STAFF") {
      http.expectOne("/api/room-holds/" + held.holdId).flush({
        id: held.holdId, roomId: room, propertyId: property, customerId: scopedCustomer, customerName: "Nguyễn Minh Anh",
      });
    }
    if (role() === "OWNER" && held.holdStatus === "PENDING_VERIFICATION" && reason &&
        rows.every((row) => row.holdId === held.holdId)) {
      readiness(reason, held);
    }
    if (role() === "OWNER" && held.holdStatus === "PENDING_VERIFICATION" &&
        rows.some((row) => row.customerConfirmedAt === undefined && row.id === receiptId && row.holdId === held.holdId &&
          row.status === "OWNER_VERIFIED" && row.paymentMethod === "CASH")) {
      http.expectOne(auditUrl).flush(reason === "ELIGIBLE" ? [confirmation] : []);
    }
    fixture.detectChanges();
  }

  const auditUrl = `/api/deposit-receipts/${receiptId}/history`;
  const verifiedReceipt = { ...receipt, status: "OWNER_VERIFIED" };
  const confirmation = { reason: "CUSTOMER_CONFIRMATION", changedBy: customer, changedAt: "2026-12-29T02:30:00" };
  function decision(reasonCode: ApprovalReason, held = active) {
    return {
      holdId: held.holdId, roomId: held.roomId, expiresAt: held.expiresAt,
      eligible: reasonCode === "ELIGIBLE", reasonCode,
      ...(reasonCode === "ELIGIBLE" ? { verificationReference: reference } : {}),
    };
  }
  function readiness(reason: ApprovalReason, held = active) {
    http.expectOne({ url: readinessUrl(held.holdId), method: "GET" }).flush(decision(reason, held));
  }
  function approveRequest() {
    component.approveHold();
    readiness("ELIGIBLE");
    return http.expectOne({ url: `/api/room-holds/${id}/approve`, method: "POST" });
  }

  function confirmContractEligibility() {
    http.expectOne("/api/rooms/" + room + "/contract-eligibility").flush({
      roomId: room, propertyId: property, customerId: customer, holdId: id,
      eligible: true, requiresHoldId: true, holdStatus: "APPROVED", roomStatus: "RESERVED",
    });
  }

  it("refreshes a cash confirmation through reads and updates the selected receipt badge", () => {
    mount();
    loaded(active, [receipt]);
    expect(component.displayedReceiptStatus()).toBe("REPORTED");
    component.refreshProgress();
    loaded(active, [{ ...receipt, status: "CUSTOMER_CONFIRMED" }]);
    expect(component.displayedReceiptStatus()).toBe("CUSTOMER_CONFIRMED");
    expect(component.progress()[2].state).toBe("done");
    noWrites();
  });

  it("shows STAFF confirmation after owner verification using the receipt response", () => {
    role.set("STAFF");
    mount();
    loaded(active, [{ ...verifiedReceipt, customerConfirmedAt: confirmation.changedAt, cashHandoverStatus: "RECEIVED" }]);
    expect(component.progress()[2].state).toBe("done");
    expect(fixture.nativeElement.textContent).toContain("Đã đối soát");
    expect(fixture.nativeElement.textContent).toContain("Nguyễn Minh Anh");
    http.expectNone(auditUrl);
  });

  it("does not infer confirmation from owner verification when the saved timestamp is null", () => {
    role.set("STAFF");
    mount();
    loaded(active, [{ ...verifiedReceipt, customerConfirmedAt: null }]);
    expect(component.progress()[2].detail).toBe("Chờ khách xác nhận");
    expect(component.progress()[2].state).not.toBe("done");
    http.expectNone(auditUrl);
  });

  it("does not render a name from a hold response with a different customer", () => {
    role.set("STAFF");
    mount();
    loaded(active, [], null, second);
    expect(fixture.nativeElement.textContent).toContain("Khách giữ phòng");
    expect(fixture.nativeElement.textContent).not.toContain("Nguyễn Minh Anh");
    http.expectNone("/api/users");
  });

  it("does not tell the customer to confirm a closed hold", () => {
    mount();
    loaded({ ...active, holdStatus: "EXPIRED", eligible: false, reason: "HOLD_EXPIRED" }, [receipt], null);
    expect(component.progress()[2].state).toBe("unavailable");
    expect(component.currentProgressIndex()).toBe(-1);
    noWrites();
  });

  function noWrites() {
    http.expectNone((req) => req.method !== "GET");
  }

  it("fills the linked scope and Vietnamese names without removable room or hold selectors", () => {
    mount();
    loaded();
    expect(component.propertyId).toBe(property);
    expect(component.roomId).toBe(room);
    expect(component.activeHold()?.customerId).toBe(customer);
    expect(component.holdId).toBe(id);
    expect(fixture.nativeElement.textContent).toContain("Khu trọ An Bình");
    expect(fixture.nativeElement.textContent).toContain("A101 · Studio có ban công");
    expect(fixture.nativeElement.textContent).toContain("Nguyễn Minh Anh");
    expect(fixture.nativeElement.querySelector("app-room-picker, #hold, #history-hold")).toBeNull();
    component.selectHold(second);
    component.selectRoom({ roomId: second, propertyId: second, room: null });
    expect(component.holdId).toBe(id);
    expect(component.roomId).toBe(room);
  });

  it("allows scoped STAFF to create exactly once with a fresh eligibility check and the linked ID", () => {
    role.set("STAFF");
    mount();
    loaded();
    component.amount = receipt.amount;
    component.create();
    component.create();
    http.expectOne(eligibilityUrl()).flush(active);
    const post = http.expectOne({ url: "/api/deposit-receipts", method: "POST" });
    expect(post.request.body).toEqual({
      holdId: id,
      amount: receipt.amount,
      paymentMethod: "CASH",
      evidenceUrl: null,
    });
    post.flush(receipt);
    expect(component.unresolvedCollection()).toBeTruthy();
    component.requestVerification();
    component.approveHold();
    http.expectNone(rentalUrl);
    noWrites();
    expect(fixture.nativeElement.textContent).toContain("Nguyễn Minh Anh");
    http.expectNone("/api/users");
  });

  it("rejects expired links while preserving the correct receipt and translated status", () => {
    mount();
    loaded({ ...active, expiresAt: "2020-12-29T09:30:00+07:00", eligible: false, reason: "HOLD_EXPIRED" }, [
      receipt,
    ]);
    expect(component.canCollect()).toBe(false);
    expect(component.receipt()?.id).toBe(receiptId);
    expect(fixture.nativeElement.textContent).toContain("đã qua hạn thu cọc");
    expect(fixture.nativeElement.textContent).toContain("1.250.000");
    expect(fixture.nativeElement.textContent).toContain("09:30");
    expect(component.canVerifyReceipt()).toBe(false);
    component.create();
    noWrites();
  });

  it.each([403, 404])("handles denied or missing linked holds (%i) without revealing details", (status) => {
    mount();
    lookup().flush([receipt]);
    http.expectOne(eligibilityUrl()).flush({}, { status, statusText: "Fixture error" });
    fixture.detectChanges();
    expect(component.linkedError()).toMatch(status === 403 ? /không có quyền/ : /Không tìm thấy/);
    expect(component.activeHold()).toBeUndefined();
    expect(fixture.nativeElement.textContent).not.toContain("DC-123");
    http.expectNone(`/api/rooms/${room}`);
    noWrites();
  });

  it("keeps a malformed query in linked mode and loads no alternate receipt", () => {
    mount();
    lookup().flush([]);
    http.expectOne(eligibilityUrl()).flush({}, { status: 503, statusText: "Fixture error" });
    params.next(convertToParamMap({ holdId: "invalid" }));
    fixture.detectChanges();
    expect(component.linkedError()).toContain("không hợp lệ");
    expect(fixture.nativeElement.querySelector("app-room-picker")).toBeNull();
    noWrites();
  });

  it("rejects linked receipt data belonging to a different hold", () => {
    mount();
    loaded(active, [{ ...receipt, holdId: second }]);
    expect(component.receipt()).toBeNull();
    expect(component.canCollect()).toBe(false);
    expect(component.selectionError()).toContain("Không kiểm tra được phiếu thu");
    noWrites();
  });

  it("replaces context on query navigation and ignores the earlier lookup", () => {
    mount();
    const earlierReceipt = lookup();
    const earlierEligibility = http.expectOne(eligibilityUrl());
    params.next(convertToParamMap({ holdId: second }));
    loaded({ ...active, holdId: second });
    earlierReceipt.flush([receipt]);
    earlierEligibility.flush(active);
    expect(component.activeHold()?.id).toBe(second);
    expect(component.holdId).toBe(second);
    expect(component.receipt()).toBeNull();
  });

  it("verifies only after explicit OWNER confirmation, and approves only after matching fresh evidence", () => {
    mount();
    loaded(active, [{ ...receipt, status: "CUSTOMER_CONFIRMED" }], "RECEIPT_NOT_OWNER_VERIFIED");
    expect(component.progress()[2].state).toBe("done");
    component.verify();
    component.approveHold();
    noWrites();
    component.requestVerification();
    http.expectOne(rentalUrl).flush({ ...rental, status: "CUSTOMER_CONFIRMED" });
    expect(component.confirmVerification()).toBe(true);
    component.verify();
    http
      .expectOne({ url: `/api/deposit-receipts/${receiptId}/verify`, method: "POST" })
      .flush(verifiedReceipt);
    readiness("ELIGIBLE");
    expect(component.canApproveHold()).toBe(true);
    expect(component.canOpenContract()).toBe(false);

    component.approveHold();
    component.approveHold();
    http.expectNone(rentalUrl);
    http.expectNone(eligibilityUrl());
    noWrites();
    readiness("ELIGIBLE");
    const approve = http.expectOne({ url: `/api/room-holds/${id}/approve`, method: "POST" });
    expect(approve.request.body).toEqual({ verificationReference: reference });
    expect(component.canOpenContract()).toBe(false);
    approve.flush({
      ...active,
      id,
      status: "APPROVED",
      roomStatus: "RESERVED",
      verificationReference: reference,
    });
    expect(component.progress()[4].state).toBe("done");
    confirmContractEligibility();
    http.expectOne("/api/contracts").flush([]);
    expect(component.canOpenContract()).toBe(true);
    fixture.detectChanges();
    const contractLink: HTMLAnchorElement = fixture.nativeElement.querySelector('a[href^="/owner/contracts/new"]');
    const target = new URL(contractLink.href, "http://localhost");
    expect(target.pathname).toBe("/owner/contracts/new");
    expect(target.searchParams.get("roomId")).toBe(room);
    expect(target.searchParams.get("holdId")).toBe(id);
    expect(target.searchParams.has("customerId")).toBe(false);
    noWrites();
  });

  it.each([
    "HOLD_EXPIRED", "HOLD_NOT_APPROVABLE", "ROOM_NOT_RESERVED_PENDING", "RECEIPT_NOT_FOUND",
    "RECEIPT_NOT_OWNER_VERIFIED", "CUSTOMER_CONFIRMATION_REQUIRED", "CASH_HANDOVER_REQUIRED",
    "CASH_HANDOVER_NOT_RECONCILED", "UNKNOWN_COLLECTOR_ROLE", "RECEIPT_NOT_USABLE",
    "RECEIPT_HOLD_MISMATCH",
  ] as const)("shows the server reason %s and blocks approval", (reason) => {
    mount();
    loaded(active, [verifiedReceipt], reason);
    expect(fixture.nativeElement.textContent).toContain(APPROVAL_MESSAGES[reason]);
    expect(component.canApproveHold()).toBe(false);
    component.approveHold();
    noWrites();
  });

  it.each([
    ["OWNER cash", receipt],
    ["reconciled STAFF cash", { ...receipt, collectedBy: second }],
    ["BANK_TRANSFER", { ...receipt, paymentMethod: "BANK_TRANSFER" }],
  ] as const)("uses ELIGIBLE for %s without inferring cash custody", (_scenario, row) => {
    mount();
    loaded(active, [{ ...verifiedReceipt, ...row, status: "OWNER_VERIFIED" }], "ELIGIBLE");
    expect(fixture.nativeElement.textContent).toContain(APPROVAL_MESSAGES.ELIGIBLE);
    expect(component.canApproveHold()).toBe(true);
    http.expectNone(auditUrl);
    http.expectNone(rentalUrl);
    http.expectNone((req) => req.url.startsWith("/api/cash-handovers"));
    noWrites();
  });

  it.each([
    { verificationReference: undefined }, { verificationReference: " " },
    { reasonCode: "UNKNOWN_FUTURE_REASON" }, { roomId: second }, { holdId: second }, { eligible: false },
  ])("fails closed for malformed data %o", (patch) => {
    mount();
    loaded(active, [verifiedReceipt], null);
    http.expectOne(readinessUrl()).flush({ ...decision("ELIGIBLE"), ...patch });
    expect(component.approvalReadiness()).toBeNull();
    expect(component.approvalMessage()).toContain("Dữ liệu điều kiện duyệt không hợp lệ");
    component.approveHold();
    noWrites();
  });

  it("shows authoritative CASH confirmation after opening an already verified receipt", () => {
    mount();
    loaded(active, [verifiedReceipt], "ELIGIBLE");
    expect(component.progress()[2].state).toBe("done");
  });

  it.each([0, 503])("reconciles an approved hold without retrying POST after HTTP %i", (status) => {
    mount();
    loaded(active, [verifiedReceipt], "ELIGIBLE");
    const post = approveRequest();
    if (status === 0) post.error(new ProgressEvent("error"));
    else post.flush({}, { status, statusText: "Unavailable" });
    expect(component.canOpenContract()).toBe(false);
    http.expectOne(eligibilityUrl()).flush({
      ...active, eligible: false, holdStatus: "APPROVED", roomStatus: "RESERVED",
    });
    confirmContractEligibility();
    http.expectOne("/api/contracts").flush([]);
    expect(component.activeHold()?.status).toBe("APPROVED");
    expect(component.canOpenContract()).toBe(true);
    noWrites();
  });

  it("opens the create link after the approval deadline when Property accepts the hold", () => {
    mount();
    loaded({ ...active, expiresAt: "2020-01-01T00:00:00+07:00", eligible: false,
      holdStatus: "APPROVED", roomStatus: "RESERVED" }, [verifiedReceipt]);
    http.expectOne(auditUrl).flush([confirmation]);
    confirmContractEligibility();
    http.expectOne("/api/contracts").flush([]);
    expect(component.canOpenContract()).toBe(true);
    noWrites();
  });

  it("offers an existing contract instead of a second create CTA", () => {
    mount();
    loaded({ ...active, eligible: false, holdStatus: "APPROVED", roomStatus: "RESERVED" }, [verifiedReceipt]);
    http.expectOne(auditUrl).flush([confirmation]);
    confirmContractEligibility();
    http.expectOne("/api/contracts").flush([{ id: second, holdId: id, roomId: room, status: "DRAFT" }]);
    fixture.detectChanges();
    expect(component.canOpenContract()).toBe(false);
    expect(fixture.nativeElement.querySelector(`a[href="/owner/contracts/${second}"]`)).toBeTruthy();
    noWrites();
  });

  it("checks eligibility immediately before POST and blocks changed evidence", () => {
    mount();
    loaded(active, [verifiedReceipt], "ELIGIBLE");
    component.approveHold();
    readiness("RECEIPT_NOT_USABLE");
    expect(component.canApproveHold()).toBe(false);
    expect(component.approvalMessage()).toBe(APPROVAL_MESSAGES.RECEIPT_NOT_USABLE);
    noWrites();
  });

  it("cancels readiness for the previous hold and trusts the current selection", () => {
    mount();
    loaded(active, [verifiedReceipt], null);
    const earlier = http.expectOne(readinessUrl());
    expect(component.approvalLoading()).toBe(true);
    params.next(convertToParamMap({ holdId: second }));
    loaded({ ...active, holdId: second });
    expect(earlier.cancelled).toBe(true);
    expect(component.approvalReadiness()?.holdId).toBe(second);
    expect(component.canApproveHold()).toBe(false);
    noWrites();
  });

  it("refreshes after approval conflict and shows the already approved hold without another POST", () => {
    mount();
    loaded(active, [verifiedReceipt], "ELIGIBLE");
    approveRequest().flush({}, { status: 409, statusText: "Conflict" });
    expect(component.error()).toContain("chưa chấp nhận duyệt");
    loaded({ ...active, eligible: false, holdStatus: "APPROVED", roomStatus: "RESERVED" }, [verifiedReceipt]);
    http.expectOne(auditUrl).flush([confirmation]);
    confirmContractEligibility();
    http.expectOne("/api/contracts").flush([]);
    expect(component.canOpenContract()).toBe(true);
    component.approveHold();
    noWrites();
  });

  it.each(["create", "existing", "ineligible", "ambiguous", "lookup failed"] as const)(
    "reconciles contract actions for an already approved historical hold: %s",
    (scenario) => {
      params.next(convertToParamMap({}));
      mount();
      http.expectOne("/api/properties").flush([]);
      component.selectRoom({ propertyId: property, roomId: room, room: null });
      http.expectOne((req) => req.url === "/api/room-holds" && req.params.get("propertyId") === property)
        .flush([{ id, propertyId: property, roomId: room, customerId: customer,
          status: "APPROVED", expiresAt: "2020-12-29T09:30:00+07:00" }]);
      http.expectNone(eligibilityUrl());

      component.selectHold(id, true);
      lookup().flush([{ ...verifiedReceipt, amount: 5000 }]);
      http.expectOne(auditUrl).flush([confirmation]);
      expect(component.progress().every((step) => step.state === "done")).toBe(true);

      const propertyCheck = http.expectOne("/api/rooms/" + room + "/contract-eligibility");
      const contracts = http.expectOne("/api/contracts");
      component.check();
      http.expectOne(rentalUrl).flush({ ...rental, amount: 5000, status: "OWNER_VERIFIED",
        verified: true, eligible: true, reason: null });
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('a[href^="/owner/contracts/new"]')).toBeNull();

      propertyCheck.flush({
        roomId: room, propertyId: property, customerId: customer, holdId: id,
        eligible: scenario !== "ineligible", requiresHoldId: true,
        holdStatus: "APPROVED", roomStatus: "RESERVED",
      });
      const existing = { id: second, holdId: id, roomId: room, status: "DRAFT" };
      if (scenario === "lookup failed") {
        contracts.flush({}, { status: 503, statusText: "Unavailable" });
      } else {
        contracts.flush(scenario === "existing" ? [existing] :
          scenario === "ambiguous" ? [existing, { ...existing, id: receiptId }] : []);
      }
      fixture.detectChanges();

      const create = fixture.nativeElement.querySelector('a[href^="/owner/contracts/new"]');
      const open = fixture.nativeElement.querySelector('a[href="/owner/contracts/' + second + '"]');
      expect(!!create).toBe(scenario === "create");
      expect(!!open).toBe(scenario === "existing");
      if (create) {
        const target = new URL(create.href, "http://localhost");
        expect(target.searchParams.get("roomId")).toBe(room);
        expect(target.searchParams.get("holdId")).toBe(id);
      }
      if (scenario === "ineligible" || scenario === "ambiguous" || scenario === "lookup failed") {
        expect(component.contractLinkError()).not.toBe("");
      }
      http.expectNone(eligibilityUrl());
      noWrites();
    },
  );

  it("refreshes an already approved hold from unlinked receipt search after a conflict", () => {
    params.next(convertToParamMap({}));
    mount();
    http.expectOne("/api/properties").flush([]);
    component.selectRoom({ propertyId: property, roomId: room, room: null });
    http.expectOne((req) => req.url === "/api/room-holds" && req.params.get("propertyId") === property)
      .flush([{ ...active, id, status: active.holdStatus }]);
    http.expectOne(eligibilityUrl()).flush(active);
    component.selectHold(id, true);
    lookup().flush([verifiedReceipt]);
    readiness("ELIGIBLE");
    http.expectOne(auditUrl).flush([confirmation]);
    expect(component.progress()[2].state).toBe("done");

    approveRequest().flush({}, { status: 409, statusText: "Conflict" });
    http.expectOne(eligibilityUrl()).flush({
      ...active, eligible: false, holdStatus: "APPROVED", roomStatus: "RESERVED",
    });
    confirmContractEligibility();
    http.expectOne("/api/contracts").flush([]);
    expect(component.canOpenContract()).toBe(true);
    expect(component.canApproveHold()).toBe(false);
    noWrites();
  });

  it("clears readiness when a successful POST returns an unrelated result", () => {
    mount();
    loaded(active, [verifiedReceipt], "ELIGIBLE");
    approveRequest().flush({ id: second, status: "APPROVED", roomStatus: "RESERVED" });
    http.expectOne(eligibilityUrl()).flush({}, { status: 503, statusText: "Unavailable" });
    expect(component.approvalMessage()).toContain("Chưa xác định được kết quả duyệt");
    expect(component.canApproveHold()).toBe(false);
    component.approveHold();
    http.expectNone(readinessUrl());
    noWrites();
  });

  it.each([
    [400, "không hợp lệ"], [401, "đăng nhập lại"], [403, "không có quyền"],
    [404, "Không tìm thấy"], [409, "chưa chấp nhận"], [503, "đang gián đoạn"],
  ])("fails closed and allows a fresh preview after HTTP %i", (status, message) => {
    mount();
    loaded(active, [verifiedReceipt], null);
    http.expectOne(readinessUrl()).flush({}, { status, statusText: "Fixture error" });
    expect(component.approvalMessage()).toContain(message);
    expect(component.canApproveHold()).toBe(false);
    component.refreshApprovalReadiness();
    readiness("ELIGIBLE");
    expect(component.canApproveHold()).toBe(true);
    noWrites();
  });

  it("disables approval after a POST outage and refreshes business transitions on focus", () => {
    mount();
    loaded(active, [verifiedReceipt], "ELIGIBLE");
    approveRequest().flush({}, { status: 503, statusText: "Unavailable" });
    http.expectOne(eligibilityUrl()).flush({}, { status: 503, statusText: "Unavailable" });
    expect(component.approvalMessage()).toContain("Chưa xác định được kết quả");
    expect(component.canApproveHold()).toBe(false);
    window.dispatchEvent(new Event("focus"));
    http.expectOne(eligibilityUrl()).flush(active);
    readiness("CASH_HANDOVER_NOT_RECONCILED");
    expect(component.canApproveHold()).toBe(false);
    window.dispatchEvent(new Event("focus"));
    readiness("ELIGIBLE");
    expect(component.canApproveHold()).toBe(true);
    noWrites();
  });

  it.each(["STAFF", "CUSTOMER"])("hides OWNER readiness and sends no request for %s", (userRole) => {
    role.set(userRole);
    mount();
    if (userRole === "STAFF") {
      loaded(active, [verifiedReceipt]);
    } else {
      http.expectOne("/api/properties").flush([]);
      http.expectNone(eligibilityUrl());
    }
    http.expectNone(readinessUrl());
    expect(component.showsApprovalReadiness()).toBe(false);
    expect(component.canApproveHold()).toBe(false);
    component.approveHold();
    noWrites();
  });

  it("localizes OWNER audit entries and uses real confirmation evidence after verification", () => {
    mount();
    loaded({ ...active, holdStatus: "CONSUMED", roomStatus: "OCCUPIED", eligible: false }, [
      { ...receipt, status: "OWNER_VERIFIED" },
    ]);
    expect(component.progress()[2].state).not.toBe("done");
    const history = [
      { reason: "CUSTOMER_CONFIRMATION", changedBy: customer, changedAt: "2026-12-29T02:30:00" },
    ];
    http.expectOne(`/api/deposit-receipts/${receiptId}/history`).flush(history);
    expect(component.progress()[2].state).toBe("done");
    component.loadHistory(receiptId);
    http.expectOne(`/api/deposit-receipts/${receiptId}/history`).flush(history);
    fixture.detectChanges();
    expect(component.progress()[2].state).toBe("done");
    expect(fixture.nativeElement.textContent).toContain("Khách hàng xác nhận biên nhận");
    expect(fixture.nativeElement.textContent).not.toContain("CUSTOMER_CONFIRMATION");
    expect(fixture.nativeElement.querySelector("a[href='/payments/cash-handovers']")).toBeTruthy();
    noWrites();
  });
});
