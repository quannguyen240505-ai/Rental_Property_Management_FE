import { TestBed } from "@angular/core/testing";
import { provideHttpClient } from "@angular/common/http";
import {
  HttpTestingController,
  provideHttpClientTesting,
} from "@angular/common/http/testing";
import { provideRouter } from "@angular/router";
import { of } from "rxjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DepositReceiptsComponent } from "./deposit-receipts.component";
import { DemoDataService } from "../../shared/demo-data.service";
import { PropertyService } from "../properties/property.service";
import { AuthService } from "../../core/auth/auth.service";

describe("Lost receipt response reconciliation", () => {
  const holdId = "11111111-1111-4111-8111-111111111111";
  const receiptId = "22222222-2222-4222-8222-222222222222";
  const collector = "33333333-3333-4333-8333-333333333333";
  const endpoint = `/api/room-holds/${holdId}/deposit-eligibility`;
  const expiresAt = () => new Date(Date.now() + 3600000).toISOString();
  const eligible = () => ({
    holdId,
    propertyId: "p",
    roomId: "r",
    customerId: "c",
    holdStatus: "PENDING_VERIFICATION",
    roomStatus: "RESERVED_PENDING",
    expiresAt: expiresAt(),
    eligible: true,
    reason: null,
  });
  const original = () => ({
    id: receiptId,
    receiptCode: "DC-ORIGINAL",
    receiptReference: "DC-ORIGINAL",
    holdId,
    propertyId: "p",
    roomId: "r",
    customerId: "c",
    collectedBy: collector,
    amount: 1000,
    paymentMethod: "CASH",
    evidenceUrl: null,
    status: "OWNER_VERIFIED",
  });
  let component: DepositReceiptsComponent;
  let http: HttpTestingController;
  let fixture: ReturnType<
    typeof TestBed.createComponent<DepositReceiptsComponent>
  >;
  let serverReceipt: ReturnType<typeof original> | null;
  let postCount: number;
  let consumed: boolean;
  beforeEach(async () => {
    localStorage.clear();
    serverReceipt = null;
    postCount = 0;
    consumed = false;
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
            userId: () => collector,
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
                {
                  id: holdId,
                  propertyId: "p",
                  roomId: "r",
                  customerId: "c",
                  status: consumed ? "CONSUMED" : "PENDING_VERIFICATION",
                  expiresAt: expiresAt(),
                },
              ]),
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(DepositReceiptsComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });
  afterEach(() => {
    http.verify();
    localStorage.clear();
  });
  function loseResponse(failure: string | number = "error") {
    component.selectRoom({ propertyId: "p", roomId: "r" } as any);
    http.expectOne(endpoint).flush(eligible());
    component.selectHold(holdId);
    http
      .expectOne(
        (req) =>
          req.url === "/api/deposit-receipts" &&
          req.params.get("holdId") === holdId,
      )
      .flush([]);
    component.amount = 1000;
    component.create();
    http.expectOne(endpoint).flush(eligible());
    const post = http.expectOne("/api/deposit-receipts");
    expect(post.request.method).toBe("POST");
    postCount++;
    serverReceipt = original(); // Fixture records server success before dropping its response.
    if (typeof failure === "number")
      post.flush({}, { status: failure, statusText: "Unknown result" });
    else post.error(new ProgressEvent(failure));
    consumed = true;
    component.selectRoom({ propertyId: "p", roomId: "r" } as any);
    expect(component.holds()).toEqual([]);
    expect(component.historicalHolds()[0].status).toBe("CONSUMED");
  }
  function lookup() {
    component.reconcileCollection();
    const request = http.expectOne(
      (req) =>
        req.url === "/api/deposit-receipts" &&
        req.params.get("holdId") === holdId,
    );
    expect(request.request.method).toBe("GET");
    return request;
  }
  it("recovers the server receipt after a lost response and CONSUMED using only explicit GET", async () => {
    loseResponse();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const button = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll("button"),
    ).find((element) =>
      element.textContent?.includes("Kiểm tra khoản thu chưa rõ kết quả"),
    );
    expect(button).toBeDefined();
    button!.click();
    const lookup = http.expectOne(
      (req) =>
        req.url === "/api/deposit-receipts" &&
        req.params.get("holdId") === holdId,
    );
    expect(lookup.request.method).toBe("GET");
    expect(consumed).toBe(true);
    lookup.flush([serverReceipt]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(component.receipt()?.id).toBe(receiptId);
    expect(component.receipt()?.amount).toBe(1000);
    expect(component.unresolvedCollection()).toBeNull();
    expect(fixture.nativeElement.textContent).toContain("DC-ORIGINAL");
    expect(fixture.nativeElement.textContent).toContain(receiptId);
    expect(fixture.nativeElement.textContent).toContain("1,000");
    expect(postCount).toBe(1);
    http.expectNone((req) => req.method === "POST");
    http.expectNone(endpoint);
  });
  it("keeps the original POST snapshot and blocks new POSTs while the result is unknown", () => {
    loseResponse();
    component.holdId = holdId;
    component.amount = 9999;
    component.method = "BANK_TRANSFER";
    component.evidenceUrl = "changed";
    component.create();
    const intent = component.unresolvedCollection()!;
    expect({
      holdId: intent.holdId,
      amount: intent.amount,
      paymentMethod: intent.paymentMethod,
      evidenceHash: intent.evidenceHash,
    }).toEqual({
      holdId,
      amount: 1000,
      paymentMethod: "CASH",
      evidenceHash: null,
    });
    expect(component.error()).toContain("Chưa xác định");
    http.expectNone((req) => req.method === "POST");
    http.expectNone(endpoint);
  });
  it("reconciles the captured request after the user changes the room and form", () => {
    loseResponse();
    component.selectRoom({ propertyId: "p", roomId: "different-room" } as any);
    component.holdId = "another-hold";
    component.amount = 9999;
    lookup().flush([serverReceipt]);
    expect(component.receipt()?.id).toBe(receiptId);
    expect(component.receipt()?.amount).toBe(1000);
    expect(component.holdId).toBe("");
    expect(component.historyHoldId).toBe(holdId);
    http.expectNone((req) => req.method === "POST");
  });
  it("keeps an empty lookup unresolved and allows only another explicit GET", () => {
    loseResponse();
    lookup().flush([]);
    expect(component.error()).toContain("Chưa xác định");
    expect(component.unresolvedCollection()?.amount).toBe(1000);
    expect(component.receipt()).toBeNull();
    component.create();
    http.expectNone((req) => req.method === "POST");
    http.expectNone(endpoint);
    lookup().flush([serverReceipt]);
    expect(component.receipt()?.id).toBe(receiptId);
    expect(component.unresolvedCollection()).toBeNull();
  });
  it.each([0, 403, 404, 503])(
    "keeps a lookup failure %s unresolved without retrying POST",
    (status) => {
      loseResponse();
      const request = lookup();
      if (status === 0) request.error(new ProgressEvent("error"));
      else request.flush({}, { status, statusText: "Lookup failed" });
      expect(component.error()).toContain("Chưa xác định");
      expect(component.unresolvedCollection()).not.toBeNull();
      expect(component.busy()).toBe(false);
      component.create();
      http.expectNone((req) => req.method === "POST");
      http.expectNone(endpoint);
    },
  );
  it.each(["timeout", 408, 500, 504])(
    "reconciles ambiguous POST failure %s with GET only",
    (failure) => {
      loseResponse(failure);
      expect(component.unresolvedCollection()).not.toBeNull();
      lookup().flush([serverReceipt]);
      expect(component.receipt()?.id).toBe(receiptId);
      expect(component.receipt()?.amount).toBe(1000);
      expect(postCount).toBe(1);
      http.expectNone((req) => req.method === "POST");
    },
  );
  it.each([
    { amount: 999 },
    { holdId: "different-hold" },
    { propertyId: "different-property" },
    { roomId: "different-room" },
    { customerId: "different-customer" },
    { collectedBy: "different-collector" },
    { paymentMethod: "BANK_TRANSFER" },
    { evidenceUrl: "different-evidence" },
    { id: "malformed-id" },
  ])("does not claim reconciliation for a mismatched receipt %j", (changes) => {
    loseResponse();
    lookup().flush([{ ...serverReceipt, ...changes }]);
    expect(component.error()).toContain("Chưa xác định");
    expect(component.receipt()).toBeNull();
    expect(component.unresolvedCollection()).not.toBeNull();
    http.expectNone((req) => req.method === "POST");
  });
  it("does not choose arbitrarily between multiple lookup rows", () => {
    loseResponse();
    lookup().flush([serverReceipt, serverReceipt]);
    expect(component.unresolvedCollection()).not.toBeNull();
    expect(component.receipt()).toBeNull();
    expect(component.error()).toContain("Chưa xác định");
    http.expectNone((req) => req.method === "POST");
  });
  it.each([null, {}, [{}]])(
    "keeps a malformed lookup unresolved: %j",
    (body) => {
      loseResponse();
      lookup().flush(body);
      expect(component.error()).toContain("Chưa xác định");
      expect(component.unresolvedCollection()).not.toBeNull();
      expect(component.receipt()).toBeNull();
      http.expectNone((req) => req.method === "POST");
    },
  );
  it("does not issue duplicate GETs while reconciliation is in progress", () => {
    loseResponse();
    const request = lookup();
    component.reconcileCollection();
    component.create();
    http.expectNone((req) => req.method === "POST");
    http.expectNone((req) => req.url === "/api/deposit-receipts");
    request.flush([serverReceipt]);
    expect(component.receipt()?.id).toBe(receiptId);
  });
});
