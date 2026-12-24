import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { signal, WritableSignal } from "@angular/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthService } from "../../../core/auth/auth.service";
import { TENANT_ROLE_PROMOTION_ENABLED } from "../../../core/config/tenant-role.config";
import { UserAccount } from "./user-management.model";
import { TenantPromotionComponent } from "./tenant-promotion.component";
import { TenantPromotionIntents } from "./tenant-promotion";

const target = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const contract = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const profile = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const user: UserAccount = {
  id: target, username: "customer", fullName: "Customer Test", email: null, phone: null,
  role: "CUSTOMER", status: "ACTIVE", createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
};
const activeContract = { id: contract, tenantProfileId: profile, status: "ACTIVE",
  roomId: target, startDate: "2026-12-01", endDate: "2027-12-01", rentAmount: 1000, depositRequired: 1000 };
const roleUrl = "/api/users/" + target + "/role";

describe("TenantPromotionComponent", () => {
  let fixture: ComponentFixture<TenantPromotionComponent>;
  let component: TenantPromotionComponent;
  let http: HttpTestingController;
  let session: number | null;
  let role: WritableSignal<string>;
  beforeEach(async () => {
    session = 1;
    role = signal("OWNER");
    await TestBed.configureTestingModule({
      imports: [TenantPromotionComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: AuthService, useValue: { role, activeSessionId: () => session } },
        { provide: TENANT_ROLE_PROMOTION_ENABLED, useValue: true },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    mount();
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  function mount() {
    fixture = TestBed.createComponent(TenantPromotionComponent);
    fixture.componentRef.setInput("account", user);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  function checked() {
    component.changeContract(contract);
    component.verifyContract();
    http.expectOne("/api/contracts/" + contract).flush(activeContract);
    http.expectOne("/api/tenant-profiles/" + profile).flush({ id: profile, userId: target });
    component.reason = "Verified contract";
  }

  it("prechecks exact tenant identity, sends contract and stable UUID header, then reports server success", () => {
    const completed = vi.fn();
    component.completed.subscribe(completed);
    checked();
    component.submit();
    component.submit();
    const req = http.expectOne(roleUrl);
    expect(req.request.method).toBe("PATCH");
    expect(req.request.body).toEqual({ role: "TENANT", reason: "Verified contract",
      contractReference: contract, contractStatusConfirmed: false });
    expect(req.request.headers.get("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/);
    req.flush({ ...user, role: "TENANT" });
    expect(completed).toHaveBeenCalledWith({ ...user, role: "TENANT" });
    expect(component.busy()).toBe(false);
    expect(component.pending()).toBeNull();
  });

  it("does not submit for a wrong identity or inactive contract", () => {
    component.changeContract(contract);
    component.verifyContract();
    http.expectOne("/api/contracts/" + contract).flush({ ...activeContract, status: "DRAFT" });
    http.expectNone("/api/tenant-profiles/" + profile);
    component.verifyContract();
    http.expectOne("/api/contracts/" + contract).flush(activeContract);
    http.expectOne("/api/tenant-profiles/" + profile).flush({ id: profile, userId: profile });
    component.reason = "Wrong user";
    component.submit();
    http.expectNone(roleUrl);
    expect(component.checkedContract()).toBeNull();
  });

  it("retains identical request across ambiguous failure and dialog recreation", () => {
    checked();
    component.submit();
    const first = http.expectOne(roleUrl);
    const key = first.request.headers.get("Idempotency-Key");
    const payload = first.request.body;
    first.flush({}, { status: 503, statusText: "Unavailable" });
    expect(component.pending()?.key).toBe(key);
    fixture.destroy();
    mount();
    expect(component.pending()?.key).toBe(key);
    expect(component.contractId).toBe(contract);
    component.submit();
    const replay = http.expectOne(roleUrl);
    expect(replay.request.headers.get("Idempotency-Key")).toBe(key);
    expect(replay.request.body).toEqual(payload);
    replay.flush({ ...user, role: "TENANT" });
  });

  it("retains uncertain operation even if a later retry returns explicit denial", () => {
    checked();
    component.submit();
    http.expectOne(roleUrl).flush(user);
    expect(component.pending()).not.toBeNull();
    component.submit();
    http.expectOne(roleUrl).flush({ code: "RENTAL_NOT_ELIGIBLE" },
      { status: 409, statusText: "Conflict" });
    expect(component.pending()).not.toBeNull();
    expect(component.retryBlocked()).toBe(true);
  });

  it("releases a first definitive denial without prior uncertainty", () => {
    checked();
    component.submit();
    http.expectOne(roleUrl).flush({ code: "RENTAL_NOT_ELIGIBLE" },
      { status: 409, statusText: "Conflict" });
    expect(component.pending()).toBeNull();
    expect(component.checkedContract()).toBeNull();
  });

  it("requires reconciliation after conflict across dialog recreation and retries only the same operation", () => {
    checked();
    component.submit();
    const first = http.expectOne(roleUrl);
    const key = first.request.headers.get("Idempotency-Key");
    first.flush({ code: "IDEMPOTENCY_CONFLICT" }, { status: 409, statusText: "Conflict" });
    fixture.destroy();
    mount();
    expect(component.retryBlocked()).toBe(true);
    component.submit();
    http.expectNone(roleUrl);
    component.reconcile();
    http.expectOne("/api/users/" + target).flush(user);
    http.expectOne("/api/users/" + target + "/role-history").flush([]);
    expect(component.retryBlocked()).toBe(false);
    expect(component.pending()?.key).toBe(key);
    component.submit();
    const retry = http.expectOne(roleUrl);
    expect(retry.request.headers.get("Idempotency-Key")).toBe(key);
    retry.flush({ ...user, role: "TENANT" });
  });

  it("observes TENANT without claiming the specific operation succeeded", () => {
    const completed = vi.fn();
    component.completed.subscribe(completed);
    checked();
    component.submit();
    http.expectOne(roleUrl).flush({}, { status: 503, statusText: "Unavailable" });
    component.reconcile();
    http.expectOne("/api/users/" + target).flush({ ...user, role: "TENANT" });
    http.expectOne("/api/users/" + target + "/role-history").flush([]);
    expect(component.observedAccount()?.role).toBe("TENANT");
    expect(component.pending()).not.toBeNull();
    expect(component.retryBlocked()).toBe(true);
    expect(completed).not.toHaveBeenCalled();
    component.submit();
    http.expectNone(roleUrl);
  });

  it("keeps the key and blocks mutation when reconciliation fails or returns wrong identity", () => {
    checked();
    component.submit();
    http.expectOne(roleUrl).flush({}, { status: 503, statusText: "Unavailable" });
    const key = component.pending()?.key;
    component.reconcile();
    http.expectOne("/api/users/" + target).flush({ ...user, id: profile });
    http.expectOne("/api/users/" + target + "/role-history").flush([]);
    expect(component.retryBlocked()).toBe(true);
    expect(component.observedAccount()).toBeNull();
    component.reconcile();
    const history = http.expectOne("/api/users/" + target + "/role-history");
    http.expectOne("/api/users/" + target).flush(user);
    history.flush({}, { status: 503, statusText: "Unavailable" });
    expect(component.pending()?.key).toBe(key);
    expect(component.retryBlocked()).toBe(true);
    component.submit();
    http.expectNone(roleUrl);
  });

  it("never submits as non-owner, for locked customer, or after session replacement", () => {
    role.set("CUSTOMER");
    component.changeContract(contract);
    component.verifyContract();
    http.expectNone("/api/contracts/" + contract);
    role.set("OWNER");
    fixture.componentRef.setInput("account", { ...user, status: "LOCKED" });
    component.verifyContract();
    http.expectNone("/api/contracts/" + contract);
    fixture.componentRef.setInput("account", user);
    checked();
    session = 2;
    component.submit();
    http.expectNone(roleUrl);
  });

  it("does not reuse an uncertain intent in another login", () => {
    checked();
    component.submit();
    http.expectOne(roleUrl).flush({}, { status: 503, statusText: "Unavailable" });
    session = 2;
    expect(TestBed.inject(TenantPromotionIntents).get(target)).toBeUndefined();
  });
});
