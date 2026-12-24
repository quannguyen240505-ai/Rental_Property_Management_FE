import { provideHttpClient, withInterceptors } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AuthService } from "../../core/auth/auth.service";
import { authInterceptor } from "../../core/auth/auth.interceptor";
import { CashReconciliationComponent } from "./cash-reconciliation.component";

describe("Personal receipts across real AuthService session changes", () => {
  let auth: AuthService;
  let http: HttpTestingController;
  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({ providers: [provideRouter([]),
      provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()] });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    sessionStorage.clear();
  });
  function login(userId: string, role: string, token: string) {
    auth.login("test-account", "synthetic-password").subscribe();
    http.expectOne("/api/auth/login").flush({ userId, role, accessToken: token,
      tokenType: "Bearer", expiresAt: "2099-01-01T00:00:00Z" });
  }
  function rows(reference: string) {
    return [{ receipt: { id: reference, receiptReference: reference, amount: 1000,
      paymentMethod: "CASH", status: "OWNER_VERIFIED" }, customerConfirmed: false }];
  }
  function render() {
    const fixture = TestBed.createComponent(CashReconciliationComponent);
    fixture.detectChanges();
    return fixture;
  }
  it("clears receipt and audit state on logout without another API call", () => {
    login("user-a", "CUSTOMER", "token-a");
    const fixture = render();
    http.expectOne("/api/deposit-receipts/me").flush(rows("private-a"));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("private-a");
    auth.logout();
    fixture.detectChanges();
    expect(fixture.componentInstance.receipts()).toEqual([]);
    expect(fixture.nativeElement.textContent).not.toContain("private-a");
    expect(fixture.componentInstance.audit()).toEqual([]);
    fixture.componentInstance.confirm("private-a");
    fixture.componentInstance.create();
    fixture.componentInstance.history("private-a");
    fixture.componentInstance.reconcile("private-a");
    http.expectNone(r => r.url.startsWith("/api/"));
  });
  it("ignores an old response arriving before the session effect and uses the new bearer", () => {
    login("user-a", "CUSTOMER", "token-a");
    const fixture = render();
    const old = http.expectOne("/api/deposit-receipts/me");
    login("user-b", "TENANT", "token-b");
    old.flush(rows("private-a"));
    expect(fixture.componentInstance.receipts()).toEqual([]);
    fixture.detectChanges();
    const fresh = http.expectOne("/api/deposit-receipts/me");
    expect(fresh.request.headers.get("Authorization")).toBe("Bearer token-b");
    fresh.flush(rows("private-b"));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("private-b");
    expect(fixture.nativeElement.textContent).not.toContain("private-a");
    expect(fixture.nativeElement.querySelector("section.panel button")).toBeNull();
  });
  it("cancels pending receipt reads when the access token is replaced", () => {
    login("same-user", "TENANT", "old-token");
    const fixture = render();
    const old = http.expectOne("/api/deposit-receipts/me");
    auth.token.set("refreshed-token");
    fixture.detectChanges();
    expect(old.cancelled).toBe(true);
    const fresh = http.expectOne("/api/deposit-receipts/me");
    expect(fresh.request.headers.get("Authorization")).toBe("Bearer refreshed-token");
    fresh.flush(rows("same-user-history"));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("same-user-history");
  });
  it("reloads the same UUID after promotion and blocks every tenant mutation or audit handler", () => {
    login("same-user", "CUSTOMER", "customer-token");
    const fixture = render();
    http.expectOne("/api/deposit-receipts/me").flush(rows("historical-receipt"));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector("section.panel button")).not.toBeNull();
    login("same-user", "TENANT", "tenant-token");
    fixture.detectChanges();
    expect(fixture.componentInstance.receipts()).toEqual([]);
    const fresh = http.expectOne("/api/deposit-receipts/me");
    expect(fresh.request.headers.get("Authorization")).toBe("Bearer tenant-token");
    expect(fresh.request.params.keys()).toEqual([]);
    fresh.flush(rows("historical-receipt"));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("historical-receipt");
    expect(fixture.nativeElement.querySelector("section.panel button")).toBeNull();
    fixture.componentInstance.confirm("historical-receipt");
    fixture.componentInstance.create();
    fixture.componentInstance.reconcile("historical-receipt");
    fixture.componentInstance.history("historical-receipt");
    http.expectNone(r => r.url.startsWith("/api/"));
  });
  it("drops a previous session error without changing the new session", () => {
    login("user-a", "CUSTOMER", "token-a");
    const fixture = render();
    const old = http.expectOne("/api/deposit-receipts/me");
    login("user-b", "TENANT", "token-b");
    old.flush({}, { status: 401, statusText: "Unauthorized" });
    expect(auth.token()).toBe("token-b");
    expect(fixture.componentInstance.error()).toBe("");
    fixture.detectChanges();
    http.expectOne("/api/deposit-receipts/me").flush([]);
    expect(fixture.componentInstance.busy()).toBe(false);
  });
});
