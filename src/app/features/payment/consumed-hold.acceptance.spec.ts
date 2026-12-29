import { TestBed } from "@angular/core/testing";
import { ActivatedRoute } from "@angular/router";
import { of } from "rxjs";
import { provideHttpClient } from "@angular/common/http";
import {
  provideHttpClientTesting,
  HttpTestingController,
} from "@angular/common/http/testing";
import { provideRouter } from "@angular/router";
import { ComponentFixture } from "@angular/core/testing";
import { afterEach } from "vitest";
import { HoldCollectionEligibility } from "./payment.service";
import { Hold } from "../../shared/demo-data.service";
import { PropertyService } from "../properties/property.service";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { DepositReceiptsComponent } from "./deposit-receipts.component";
import { PaymentService } from "./payment.service";
import { DemoDataService } from "../../shared/demo-data.service";
import { AuthService } from "../../core/auth/auth.service";
import { RentalService } from "../rental/rental.service";

describe("CONSUMED Hold acceptance on exact dev", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  let component: DepositReceiptsComponent;
  let payment: any;
  beforeEach(async () => {
    payment = {
      byHold: vi.fn().mockReturnValue(
        of([
          {
            id: "old",
            holdId: id,
            amount: 1000,
            paymentMethod: "CASH",
            status: "OWNER_VERIFIED",
          },
        ]),
      ),
      create: vi.fn().mockReturnValue(of({ id: "new" })),
    };
    await TestBed.configureTestingModule({
      imports: [DepositReceiptsComponent],
      providers: [
        {
          provide: AuthService,
          useValue: {
            role: () => "OWNER",
            userId: () => "33333333-3333-4333-8333-333333333333",
            token: () => "fixture-token",
            activeSessionId: () => 1,
          },
        },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: { get: () => null } } },
        },
        { provide: PaymentService, useValue: payment },
        { provide: RentalService, useValue: { getContracts: () => of([]) } },
        {
          provide: DemoDataService,
          useValue: {
            users: () => of([]),
            holds: () =>
              of([
                {
                  id,
                  propertyId: "p",
                  roomId: "r",
                  customerId: "c",
                  status: "CONSUMED",
                  expiresAt: "2099-01-01T00:00:00",
                },
              ]),
          },
        },
      ],
    })
      .overrideComponent(DepositReceiptsComponent, { set: { template: "" } })
      .compileComponents();
    component = TestBed.createComponent(
      DepositReceiptsComponent,
    ).componentInstance;
  });
  it("excludes CONSUMED from new-receipt Hold choices", () => {
    component.selectRoom({ propertyId: "p", roomId: "r" } as any);
    expect(component.holds().some((h) => h.status === "CONSUMED")).toBe(false);
  });
  it("blocks a new receipt when selected Hold is CONSUMED", () => {
    payment.byHold.mockReturnValue(of([]));
    component.selectRoom({ propertyId: "p", roomId: "r" } as any);
    component.selectHold(id);
    component.amount = 1000;
    component.create();
    expect(payment.create).not.toHaveBeenCalled();
  });
  it("loads historical receipt by consumed Hold identity", () => {
    component.selectHold(id);
    expect(payment.byHold).toHaveBeenCalledWith(id);
    expect(component.receipt()?.id).toBe("old");
    expect(component.receipt()?.holdId).toBe(id);
  });
});

describe("Hold collection eligibility HTTP flow", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const endpoint = `/api/room-holds/${id}/deposit-eligibility`;
  const receiptEndpoint = "/api/deposit-receipts";
  const hold = (status = "PENDING_VERIFICATION"): Hold => ({
    id,
    propertyId: "p",
    roomId: "r",
    customerId: "c",
    status,
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
  });
  const eligible = (
    changes: Partial<HoldCollectionEligibility> = {},
  ): HoldCollectionEligibility => ({
    holdId: id,
    propertyId: "p",
    roomId: "r",
    customerId: "c",
    holdStatus: "PENDING_VERIFICATION",
    roomStatus: "RESERVED_PENDING",
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    eligible: true,
    reason: null,
    ...changes,
  });
  const consumed = () =>
    eligible({
      holdStatus: "CONSUMED",
      roomStatus: "OCCUPIED",
      eligible: false,
      reason: "INVALID_HOLD_STATUS",
    });
  const oldReceipt = {
    id: "old",
    holdId: id,
    amount: 1000,
    paymentMethod: "CASH",
    status: "OWNER_VERIFIED",
  };
  let fixture: ComponentFixture<DepositReceiptsComponent>;
  let component: DepositReceiptsComponent;
  let http: HttpTestingController;
  let data: {
    users: ReturnType<typeof vi.fn>;
    holds: ReturnType<typeof vi.fn>;
  };
  beforeEach(async () => {
    data = {
      users: vi.fn().mockReturnValue(of([])),
      holds: vi.fn().mockReturnValue(of([hold()])),
    };
    await TestBed.configureTestingModule({
      imports: [DepositReceiptsComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            role: () => "OWNER",
            userId: () => "33333333-3333-4333-8333-333333333333",
            token: () => "fixture-token",
            activeSessionId: () => 1,
          },
        },
        { provide: DemoDataService, useValue: data },
      ],
    })
      .overrideComponent(DepositReceiptsComponent, { set: { template: "" } })
      .compileComponents();
    fixture = TestBed.createComponent(DepositReceiptsComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  function selectEligible() {
    component.selectRoom({ propertyId: "p", roomId: "r" } as any);
    const request = http.expectOne(endpoint);
    expect(request.request.method).toBe("GET");
    expect(request.request.body).toBeNull();
    request.flush(eligible());
    component.selectHold(id);
    http
      .expectOne(
        (req) => req.url === receiptEndpoint && req.params.get("holdId") === id,
      )
      .flush([]);
    component.amount = 1000;
  }
  function preflight() {
    component.create();
    http.expectNone((req) => req.method === "POST");
    return http.expectOne(endpoint);
  }
  it("creates one receipt only after a fresh authoritative eligibility GET", () => {
    selectEligible();
    preflight().flush(eligible());
    const post = http.expectOne(receiptEndpoint);
    expect(post.request.method).toBe("POST");
    expect(post.request.body).toEqual({
      holdId: id,
      amount: 1000,
      paymentMethod: "CASH",
      evidenceUrl: null,
    });
    post.flush({ ...oldReceipt, status: "REPORTED" });
    expect(component.receipt()?.id).toBe("old");
    expect(component.busy()).toBe(false);
  });
  it.each(["CONSUMED", "APPROVED", "EXPIRED", "CANCELLED", "UNKNOWN"])(
    "excludes %s and sends no create when known ineligible",
    (status) => {
      data.holds.mockReturnValue(of([hold(status)]));
      component.selectRoom({ propertyId: "p", roomId: "r" } as any);
      expect(component.holds()).toEqual([]);
      expect(component.historicalHolds()[0].status).toBe(status);
      component.holdId = id;
      component.amount = 1000;
      component.create();
      http.expectNone(endpoint);
      http.expectNone((req) => req.method === "POST");
      expect(component.holdId).toBe("");
      expect(component.error()).toContain("không còn đủ điều kiện");
    },
  );
  it.each([
    { eligible: false, reason: "INVALID_ROOM_STATUS" },
    { roomStatus: "AVAILABLE" },
    { expiresAt: "2000-01-01T00:00:00Z" },
    { expiresAt: "invalid-date" },
    { holdId: "another-hold" },
    { roomId: "another-room" },
    { propertyId: "another-property" },
    { customerId: "another-customer" },
  ])("fails closed for an ineligible or mismatched snapshot %j", (changes) => {
    component.selectRoom({ propertyId: "p", roomId: "r" } as any);
    http.expectOne(endpoint).flush(eligible(changes));
    expect(component.holds()).toEqual([]);
    component.holdId = id;
    component.amount = 1000;
    component.create();
    http.expectNone((req) => req.method === "POST");
  });
  it("keeps lookup history when collection eligibility cannot be loaded", () => {
    component.selectRoom({ propertyId: "p", roomId: "r" } as any);
    http
      .expectOne(endpoint)
      .flush({}, { status: 503, statusText: "Unavailable" });
    expect(component.holds()).toEqual([]);
    expect(component.historicalHolds().map((h) => h.id)).toEqual([id]);
    expect(component.selectionError()).toContain("Không kiểm tra được");
  });
  it("blocks when the selected Hold becomes CONSUMED before the preflight returns", () => {
    selectEligible();
    preflight().flush(consumed());
    http.expectNone((req) => req.method === "POST");
    expect(component.holdId).toBe("");
    expect(component.holds()).toEqual([]);
    expect(component.historicalHolds()[0].status).toBe("CONSUMED");
    expect(component.busy()).toBe(false);
  });
  it("refreshes eligibility after 409, clears selection and never retries the financial POST", () => {
    selectEligible();
    preflight().flush(eligible());
    http
      .expectOne(receiptEndpoint)
      .flush(
        { code: "INVALID_HOLD_STATUS" },
        { status: 409, statusText: "Conflict" },
      );
    expect(component.holdId).toBe("");
    expect(component.holds()).toEqual([]);
    const refresh = http.expectOne(endpoint);
    expect(refresh.request.method).toBe("GET");
    refresh.flush(consumed());
    expect(component.historicalHolds()[0].status).toBe("CONSUMED");
    expect(component.error()).toContain("không tự gửi lại");
    expect(component.selectionBusy()).toBe(false);
    http.expectNone((req) => req.method === "POST");
  });
  it("stays blocked if the 409 refresh fails", () => {
    selectEligible();
    preflight().flush(eligible());
    http
      .expectOne(receiptEndpoint)
      .flush(
        { code: "INVALID_HOLD_STATUS" },
        { status: 409, statusText: "Conflict" },
      );
    http
      .expectOne(endpoint)
      .flush({}, { status: 503, statusText: "Unavailable" });
    component.holdId = id;
    component.create();
    http.expectNone((req) => req.method === "POST");
    http.expectNone(endpoint);
    expect(component.holdId).toBe("");
    expect(component.selectionError()).toContain("Không tải lại được");
  });
  it("does not silently reselect or retry even if the conflict refresh returns eligible", () => {
    selectEligible();
    preflight().flush(eligible());
    http
      .expectOne(receiptEndpoint)
      .flush(
        { code: "INVALID_HOLD_STATUS" },
        { status: 409, statusText: "Conflict" },
      );
    http.expectOne(endpoint).flush(eligible());
    expect(component.holdId).toBe("");
    expect(component.holds().map((h) => h.id)).toEqual([id]);
    http.expectNone((req) => req.method === "POST");
  });
  it("does not post when the preflight fails", () => {
    selectEligible();
    preflight().flush(
      { code: "PROPERTY_SERVICE_UNAVAILABLE" },
      { status: 503, statusText: "Unavailable" },
    );
    http.expectNone((req) => req.method === "POST");
    expect(component.error()).toContain("Không kết nối được dịch vụ quản lý phòng");
  });
  it("prevents duplicate clicks and selection changes during a financial request", () => {
    selectEligible();
    const pending = preflight();
    component.create();
    component.selectRoom({ propertyId: "other", roomId: "other" } as any);
    component.selectHold("other");
    expect(component.holdId).toBe(id);
    expect(component.roomId).toBe("r");
    pending.flush(eligible());
    http.expectOne(receiptEndpoint).flush(oldReceipt);
    expect(component.receipt()?.id).toBe("old");
  });
  it("discards eligibility returned for a previously selected room", () => {
    component.selectRoom({ propertyId: "p", roomId: "r" } as any);
    const pending = http.expectOne(endpoint);
    component.selectRoom({ propertyId: "p", roomId: "another" } as any);
    pending.flush(eligible());
    expect(component.holds()).toEqual([]);
    expect(component.historicalHolds()).toEqual([]);
  });
  it("reads a historical receipt for CONSUMED without collection eligibility or a financial POST", () => {
    data.holds.mockReturnValue(of([hold("CONSUMED")]));
    component.selectRoom({ propertyId: "p", roomId: "r" } as any);
    component.selectHold(id, true);
    http
      .expectOne(
        (req) => req.url === receiptEndpoint && req.params.get("holdId") === id,
      )
      .flush([oldReceipt]);
    expect(component.receipt()?.id).toBe("old");
    expect(component.receipt()?.holdId).toBe(id);
    expect(component.historyHoldId).toBe(id);
    expect(component.holdId).toBe("");
    http.expectNone(endpoint);
    http.expectNone((req) => req.method === "POST");
  });
  it("retains the original receipt on an explicitly repeated identical request", () => {
    selectEligible();
    const confirmed = {
      ...oldReceipt,
      id: "44444444-4444-4444-8444-444444444444",
      propertyId: "p",
      roomId: "r",
      customerId: "c",
      collectedBy: "33333333-3333-4333-8333-333333333333",
      evidenceUrl: null,
    };
    preflight().flush(eligible());
    const first = http.expectOne(receiptEndpoint);
    const body = first.request.body;
    first.flush(confirmed);
    expect(component.unresolvedCollection()).not.toBeNull();
    component.reconcileCollection();
    http
      .expectOne(
        (req) => req.url === receiptEndpoint && req.params.get("holdId") === id,
      )
      .flush([confirmed]);
    expect(component.unresolvedCollection()).toBeNull();
    component.holdId = id; // Explicitly reselect the same Hold after read-only confirmation.
    preflight().flush(eligible());
    const replay = http.expectOne(receiptEndpoint);
    expect(replay.request.body).toEqual(body);
    replay.flush(confirmed);
    expect(component.receipt()?.id).toBe(confirmed.id);
    expect(component.receipts().length).toBe(1);
  });
  it("checks a deep-linked Hold and keeps its history if it is already CONSUMED", () => {
    component.holdId = id;
    component.ngOnInit();
    http
      .expectOne(
        (req) => req.url === receiptEndpoint && req.params.get("holdId") === id,
      )
      .flush([{ ...oldReceipt, propertyId: "p", roomId: "r", customerId: "c" }]);
    http.expectOne(endpoint).flush(consumed());
    http.expectOne("/api/properties/p").flush({ id: "p", name: "An Bình" });
    http.expectOne("/api/rooms/r").flush({ id: "r", propertyId: "p", code: "A101" });
    expect(component.holdId).toBe("");
    expect(component.holds()).toEqual([]);
    expect(component.receipt()?.id).toBe("old");
  });
  it("allows a valid deep-linked Hold only after checking its current eligibility", () => {
    component.holdId = id;
    component.ngOnInit();
    http
      .expectOne(
        (req) => req.url === receiptEndpoint && req.params.get("holdId") === id,
      )
      .flush([]);
    http.expectOne(endpoint).flush(eligible());
    http.expectOne("/api/properties/p").flush({ id: "p", name: "An Bình" });
    http.expectOne("/api/rooms/r").flush({ id: "r", propertyId: "p", code: "A101" });
    http.expectOne(`/api/room-holds/${id}/approval-readiness`).flush({
      holdId: id,
      roomId: "r",
      expiresAt: eligible().expiresAt,
      eligible: false,
      reasonCode: "RECEIPT_NOT_FOUND",
    });
    expect(component.canCollect()).toBe(true);
    expect(component.holds().map((h) => h.id)).toEqual([id]);
  });
});

describe("Receipt collection and historical Hold dropdowns", () => {
  it("renders only eligible choices for creation while preserving consumed receipt lookup", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const historicalId = "22222222-2222-4222-8222-222222222222";
    const expiresAt = new Date(Date.now() + 3600000).toISOString();
    const pending = {
      id,
      propertyId: "p",
      roomId: "r",
      customerId: "c",
      status: "PENDING_VERIFICATION",
      expiresAt,
    };
    await TestBed.configureTestingModule({
      imports: [DepositReceiptsComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            role: () => "OWNER",
            userId: () => "33333333-3333-4333-8333-333333333333",
            token: () => "fixture-token",
            activeSessionId: () => 1,
          },
        },
        { provide: PropertyService, useValue: { list: () => of([]) } },
        {
          provide: DemoDataService,
          useValue: {
            users: () => of([]),
            holds: () =>
              of([
                pending,
                { ...pending, id: historicalId, status: "CONSUMED" },
              ]),
          },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(DepositReceiptsComponent);
    const component = fixture.componentInstance;
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    component.selectRoom({ propertyId: "p", roomId: "r" } as any);
    http.expectOne(`/api/room-holds/${id}/deposit-eligibility`).flush({
      holdId: id,
      propertyId: "p",
      roomId: "r",
      customerId: "c",
      holdStatus: "PENDING_VERIFICATION",
      roomStatus: "RESERVED_PENDING",
      expiresAt,
      eligible: true,
      reason: null,
    });
    fixture.detectChanges();
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const choices = Array.from(
      root.querySelectorAll<HTMLOptionElement>("#hold option"),
    ).map((option) => option.value);
    expect(choices).toEqual(["", id]);
    const history = Array.from(
      root.querySelectorAll<HTMLOptionElement>("#history-hold option"),
    ).map((option) => option.value);
    expect(history).toEqual(["", id, historicalId]);
    const historySelect =
      root.querySelector<HTMLSelectElement>("#history-hold")!;
    historySelect.value = historicalId;
    historySelect.dispatchEvent(new Event("change"));
    http
      .expectOne(
        (req) =>
          req.url === "/api/deposit-receipts" &&
          req.params.get("holdId") === historicalId,
      )
      .flush([
        {
          id: "old",
          holdId: historicalId,
          receiptCode: "DC-HISTORY",
          receiptReference: "DC-HISTORY",
          amount: 1000,
          paymentMethod: "CASH",
          status: "OWNER_VERIFIED",
        },
      ]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.textContent).toContain("DC-HISTORY");
    expect(component.holdId).toBe("");
    expect(
      root.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled,
    ).toBe(true);
    http.expectNone((req) => req.method === "POST");
    http.verify();
  });
});

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());
