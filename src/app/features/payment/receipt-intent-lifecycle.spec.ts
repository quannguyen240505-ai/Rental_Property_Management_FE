import { TestBed, ComponentFixture } from "@angular/core/testing";
import { provideHttpClient, withInterceptors } from "@angular/common/http";
import {
  HttpTestingController,
  provideHttpClientTesting,
} from "@angular/common/http/testing";
import { provideRouter } from "@angular/router";
import { of } from "rxjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthService } from "../../core/auth/auth.service";
import { authInterceptor } from "../../core/auth/auth.interceptor";
import { DemoDataService } from "../../shared/demo-data.service";
import { PropertyService } from "../properties/property.service";
import { DepositReceiptsComponent } from "./deposit-receipts.component";
import {
  RECEIPT_INTENT_PREFIX,
  ReceiptIntentStore,
} from "./receipt-intent.store";

describe("Durable receipt intents with real Auth lifecycle", () => {
  const a = "33333333-3333-4333-8333-333333333333",
    b = "44444444-4444-4444-8444-444444444444";
  const hold = "11111111-1111-4111-8111-111111111111",
    receiptId = "22222222-2222-4222-8222-222222222222";
  const endpoint = `/api/room-holds/${hold}/deposit-eligibility`,
    receipts = "/api/deposit-receipts";
  let auth: AuthService,
    http: HttpTestingController,
    fixture: ComponentFixture<DepositReceiptsComponent>;
  let component: DepositReceiptsComponent;
  const eligibility = () => ({
    holdId: hold,
    propertyId: "p",
    roomId: "r",
    customerId: "c",
    eligible: true,
    reason: null,
    holdStatus: "PENDING_VERIFICATION",
    roomStatus: "RESERVED_PENDING",
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
  });
  const receipt = (evidenceUrl: string | null = null) => ({
    id: receiptId,
    receiptReference: "DC-DURABLE",
    receiptCode: "DC-DURABLE",
    holdId: hold,
    propertyId: "p",
    roomId: "r",
    customerId: "c",
    collectedBy: a,
    amount: 1000,
    paymentMethod: "CASH",
    evidenceUrl,
    status: "OWNER_VERIFIED",
  });
  const keys = (principal = a) =>
    Object.keys(localStorage).filter((key) =>
      key.startsWith(RECEIPT_INTENT_PREFIX + principal + ":"),
    );
  function configure() {
    TestBed.configureTestingModule({
      imports: [DepositReceiptsComponent],
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: PropertyService, useValue: { list: () => of([]) } },
        {
          provide: DemoDataService,
          useValue: {
            users: () => of([]),
            holds: () =>
              of([
                {
                  id: hold,
                  propertyId: "p",
                  roomId: "r",
                  customerId: "c",
                  status: "PENDING_VERIFICATION",
                  expiresAt: eligibility().expiresAt,
                },
              ]),
          },
        },
      ],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  }
  function login(principal = a, token = "token-a") {
    auth.login("synthetic", "synthetic-password").subscribe();
    http
      .expectOne("/api/auth/login")
      .flush({
        userId: principal,
        role: "OWNER",
        accessToken: token,
        tokenType: "Bearer",
        expiresAt: "2099-01-01T00:00:00Z",
      });
  }
  function mount() {
    fixture = TestBed.createComponent(DepositReceiptsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }
  function prepare() {
    component.selectRoom({ propertyId: "p", roomId: "r" } as any);
    http.expectOne(endpoint).flush(eligibility());
    component.selectHold(hold);
    http
      .expectOne(
        (req) => req.url === receipts && req.params.get("holdId") === hold,
      )
      .flush([]);
    component.amount = 1000;
  }
  function dispatch() {
    prepare();
    component.create();
    http.expectOne(endpoint).flush(eligibility());
    return http.expectOne(receipts);
  }
  function lose() {
    const post = dispatch();
    expect(keys()).toHaveLength(1);
    post.error(new ProgressEvent("error"));
    return keys()[0];
  }
  function reconcile() {
    component.reconcileCollection();
    const get = http.expectOne(
      (req) => req.url === receipts && req.params.get("holdId") === hold,
    );
    expect(get.request.method).toBe("GET");
    return get;
  }
  function noFinancialPost() {
    http.expectNone((req) => req.url === receipts && req.method === "POST");
  }
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    configure();
    login();
    mount();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    http.verify();
    TestBed.resetTestingModule();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("persists minimal principal-scoped metadata before POST, without tokens or raw evidence", () => {
    const post = dispatch(),
      key = keys()[0],
      raw = localStorage.getItem(key)!;
    expect(post.request.method).toBe("POST");
    expect(JSON.parse(raw)).toEqual({
      version: 1,
      intentId: component.unresolvedCollection()!.intentId,
      principalId: a,
      holdId: hold,
      propertyId: "p",
      roomId: "r",
      customerId: "c",
      amount: 1000,
      paymentMethod: "CASH",
      evidenceHash: null,
    });
    expect(raw).not.toContain("token-a");
    expect(raw).not.toContain("password");
    expect(raw).not.toContain("evidenceUrl");
    post.error(new ProgressEvent("timeout"));
  });
  it("survives a full injector reload and reconciles after CONSUMED through GET only", () => {
    const key = lose(),
      raw = localStorage.getItem(key);
    http.verify();
    TestBed.resetTestingModule();
    configure();
    mount();
    expect(component.unresolvedCollection()?.holdId).toBe(hold);
    expect(localStorage.getItem(key)).toBe(raw);
    component.historicalHolds.set([
      {
        id: hold,
        propertyId: "p",
        roomId: "r",
        customerId: "c",
        status: "CONSUMED",
        expiresAt: eligibility().expiresAt,
      },
    ]);
    reconcile().flush([receipt()]);
    expect(component.receipt()?.id).toBe(receiptId);
    expect(component.receipt()?.amount).toBe(1000);
    expect(keys()).toEqual([]);
    expect(component.unresolvedCollection()).toBeNull();
    noFinancialPost();
    http.expectNone(endpoint);
  });
  it("survives navigate away/back without clearing the journal", () => {
    const key = lose(),
      raw = localStorage.getItem(key);
    fixture.destroy();
    mount();
    expect(component.unresolvedCollection()?.amount).toBe(1000);
    expect(localStorage.getItem(key)).toBe(raw);
    reconcile().flush([receipt()]);
    expect(keys()).toEqual([]);
    noFinancialPost();
  });
  it("hides on logout and restores the same user's unresolved intent on login", () => {
    const key = lose(),
      raw = localStorage.getItem(key);
    auth.logout();
    expect(component.unresolvedCollection()).toBeNull();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain(
      "Đang xác định kết quả khoản thu",
    );
    component.reconcileCollection();
    noFinancialPost();
    expect(localStorage.getItem(key)).toBe(raw);
    login(a, "new-login-a");
    fixture.detectChanges();
    expect(component.unresolvedCollection()?.holdId).toBe(hold);
    reconcile().flush([receipt()]);
    expect(keys()).toEqual([]);
  });
  it("does not read or display another principal's intent on account switch", () => {
    const key = lose(),
      raw = localStorage.getItem(key);
    login(b, "token-b");
    const read = vi.spyOn(Storage.prototype, "getItem");
    expect(component.unresolvedCollection()).toBeNull();
    fixture.detectChanges();
    expect(
      read.mock.calls.filter(([name]) =>
        String(name).startsWith(RECEIPT_INTENT_PREFIX + a),
      ),
    ).toEqual([]);
    expect(fixture.nativeElement.textContent).not.toContain(
      "Đang xác định kết quả khoản thu",
    );
    component.reconcileCollection();
    http.expectNone((req) => req.url === receipts);
    noFinancialPost();
    read.mockRestore();
    expect(localStorage.getItem(key)).toBe(raw);
    login(a, "return-a");
    fixture.detectChanges();
    expect(component.unresolvedCollection()?.amount).toBe(1000);
  });
  it("retains the same intent across token refresh and uses the new bearer", () => {
    const key = lose(),
      raw = localStorage.getItem(key);
    auth.token.set("refreshed-a");
    fixture.detectChanges();
    expect(localStorage.getItem(key)).toBe(raw);
    const get = reconcile();
    expect(get.request.headers.get("Authorization")).toBe("Bearer refreshed-a");
    get.flush([receipt()]);
    noFinancialPost();
  });
  it("ignores a stale lookup success arriving before the refresh effect", () => {
    const key = lose();
    const stale = reconcile();
    auth.token.set("refreshed-before-effect");
    stale.flush([receipt()]);
    expect(localStorage.getItem(key)).not.toBeNull();
    expect(component.receipt()).toBeNull();
    fixture.detectChanges();
    reconcile().flush([receipt()]);
    expect(localStorage.getItem(key)).toBeNull();
    noFinancialPost();
  });
  it("retains intent if logout happens after dispatch but before the POST response", () => {
    const post = dispatch(),
      key = keys()[0];
    auth.logout();
    post.flush(receipt());
    expect(localStorage.getItem(key)).not.toBeNull();
    fixture.detectChanges();
    expect(component.receipt()).toBeNull();
    login();
    fixture.detectChanges();
    reconcile().flush([receipt()]);
    noFinancialPost();
  });
  it("keeps a successful POST unresolved until GET confirms the original receipt", () => {
    const post = dispatch(),
      key = keys()[0];
    post.flush(receipt());
    expect(component.receipt()?.id).toBe(receiptId);
    expect(localStorage.getItem(key)).not.toBeNull();
    component.create();
    noFinancialPost();
    reconcile().flush([receipt()]);
    expect(localStorage.getItem(key)).toBeNull();
  });
  it.each([
    [400, "UNKNOWN_BAD_REQUEST"],
    [401, "UNAUTHORIZED"],
    [403, "FORBIDDEN"],
    [404, "NOT_FOUND"],
    [409, "OTHER_CONFLICT"],
    [422, "VALIDATION_UNKNOWN"],
    [429, "RATE_LIMIT"],
    [408, "TIMEOUT"],
    [500, "ERROR"],
    [400, "INVALID_HOLD_STATUS"],
    [409, "INVALID_RECEIPT_REQUEST"],
  ])("retains durable intent on unverified rejection %s/%s", (status, code) => {
    const post = dispatch(),
      key = keys()[0],
      raw = localStorage.getItem(key);
    post.flush({ code }, { status: Number(status), statusText: "Rejected" });
    expect(localStorage.getItem(key)).toBe(raw);
    if (!auth.token()) login(a, "login-after-401");
    fixture.detectChanges();
    expect(component.unresolvedCollection()?.holdId).toBe(hold);
    component.create();
    noFinancialPost();
    reconcile().flush([]);
    expect(localStorage.getItem(key)).toBe(raw);
  });
  it.each([
    [400, "INVALID_RECEIPT_REQUEST"],
    [409, "INVALID_HOLD_STATUS"],
    [409, "INVALID_ROOM_STATUS"],
    [409, "HOLD_EXPIRED"],
    [409, "HOLD_NOT_ELIGIBLE"],
  ])("resolves only reviewed pre-insert rejection %s/%s", (status, code) => {
    const post = dispatch();
    post.flush({ code }, { status: Number(status), statusText: "Rejected" });
    expect(keys()).toEqual([]);
    expect(component.unresolvedCollection()).toBeNull();
    if (status === 409)
      http
        .expectOne(endpoint)
        .flush({
          ...eligibility(),
          eligible: false,
          holdStatus: "CONSUMED",
          roomStatus: "OCCUPIED",
          reason: "INVALID_HOLD_STATUS",
        });
    noFinancialPost();
  });
  it("does not infer definitive rejection from status or prose without a contract code", () => {
    const post = dispatch(),
      key = keys()[0];
    post.flush(
      { message: "INVALID_HOLD_STATUS" },
      { status: 409, statusText: "Conflict" },
    );
    expect(localStorage.getItem(key)).not.toBeNull();
    component.create();
    noFinancialPost();
    http.expectNone(endpoint);
  });
  it("retains an empty/error lookup across remount", () => {
    const key = lose(),
      raw = localStorage.getItem(key);
    reconcile().flush([]);
    fixture.destroy();
    mount();
    expect(component.unresolvedCollection()?.amount).toBe(1000);
    reconcile().flush({}, { status: 503, statusText: "Unavailable" });
    expect(localStorage.getItem(key)).toBe(raw);
    noFinancialPost();
  });
  it("preserves corrupted own records and blocks POST without exposing their bytes", () => {
    const key =
      RECEIPT_INTENT_PREFIX + a + ":55555555-5555-4555-8555-555555555555";
    localStorage.setItem(key, "{corrupted-sensitive-bytes");
    fixture.destroy();
    mount();
    expect(component.intentStorageError()).toBe(true);
    expect(fixture.nativeElement.textContent).not.toContain(
      "corrupted-sensitive-bytes",
    );
    component.holdId = hold;
    component.amount = 1000;
    component.create();
    noFinancialPost();
    http.expectNone(endpoint);
    expect(localStorage.getItem(key)).toBe("{corrupted-sensitive-bytes");
  });
  it("does not parse corrupted records belonging to another principal", () => {
    const key =
      RECEIPT_INTENT_PREFIX + b + ":55555555-5555-4555-8555-555555555555";
    localStorage.setItem(key, "private-b-invalid");
    const read = vi.spyOn(Storage.prototype, "getItem");
    fixture.destroy();
    mount();
    expect(component.intentStorageError()).toBe(false);
    expect(read.mock.calls.some(([name]) => name === key)).toBe(false);
    expect(fixture.nativeElement.textContent).not.toContain(
      "private-b-invalid",
    );
  });
  it("sends no POST when storage write fails", () => {
    prepare();
    const write = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw Error("quota");
      });
    component.create();
    http.expectOne(endpoint).flush(eligibility());
    expect(component.intentStorageError()).toBe(true);
    expect(component.error()).toContain("Chưa gửi");
    noFinancialPost();
    write.mockRestore();
  });
  it("keeps an already persisted intent when read-back fails, without dispatching POST", () => {
    prepare();
    const read = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw Error("denied");
      });
    component.create();
    http.expectOne(endpoint).flush(eligibility());
    noFinancialPost();
    expect(component.unresolvedCollection()?.holdId).toBe(hold);
    expect(component.intentStorageError()).toBe(true);
    read.mockRestore();
    expect(keys()).toHaveLength(1);
  });
  it("keeps intent on lookup confirmation if storage removal fails", () => {
    const key = lose(),
      raw = localStorage.getItem(key);
    const remove = vi
      .spyOn(Storage.prototype, "removeItem")
      .mockImplementation(() => {
        throw Error("denied");
      });
    reconcile().flush([receipt()]);
    expect(component.unresolvedCollection()).not.toBeNull();
    expect(localStorage.getItem(key)).toBe(raw);
    remove.mockRestore();
    reconcile().flush([receipt()]);
    expect(keys()).toEqual([]);
    noFinancialPost();
  });
  it("preserves all journal records instead of overwriting concurrent unresolved intents", () => {
    lose();
    const first = component.unresolvedCollection()!,
      second = {
        ...first,
        intentId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
        amount: 2000,
      };
    localStorage.setItem(
      RECEIPT_INTENT_PREFIX + a + ":" + second.intentId,
      JSON.stringify(second),
    );
    reconcile().flush([receipt()]);
    expect(component.unresolvedCollection()?.amount).toBe(2000);
    expect(keys()).toHaveLength(1);
    noFinancialPost();
  });
  it("stores only an evidence hash and checks it after reload-style remount", async () => {
    const sensitive = "https://example.test/private?secret=bank-proof";
    const digest = vi.fn(
      async (_algorithm: string, data: BufferSource) =>
        new Uint8Array(32).fill(
          new TextDecoder().decode(data as Uint8Array) === sensitive ? 1 : 2,
        ).buffer,
    );
    vi.stubGlobal("crypto", {
      randomUUID: () => "55555555-5555-4555-8555-555555555555",
      subtle: { digest },
    });
    prepare();
    component.evidenceUrl = sensitive;
    component.create();
    http.expectOne(endpoint).flush(eligibility());
    await new Promise((resolve) => setTimeout(resolve, 0));
    const post = http.expectOne(receipts),
      key = keys()[0],
      raw = localStorage.getItem(key)!;
    expect(raw).not.toContain(sensitive);
    expect(raw).not.toContain("secret=");
    expect(JSON.parse(raw).evidenceHash).toBe("01".repeat(32));
    expect(post.request.body.evidenceUrl).toBe(sensitive);
    post.error(new ProgressEvent("error"));
    fixture.destroy();
    mount();
    reconcile().flush([receipt("wrong-evidence")]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(component.unresolvedCollection()).not.toBeNull();
    reconcile().flush([receipt(sensitive)]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(component.unresolvedCollection()).toBeNull();
    expect(keys()).toEqual([]);
    noFinancialPost();
  });
});
