import { provideHttpClient, withInterceptors } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AuthService } from "../../core/auth/auth.service";
import { authInterceptor } from "../../core/auth/auth.interceptor";
import { PersonalReceiptsComponent } from "./personal-receipts.component";

describe("Personal receipts across real AuthService session changes", () => {
  let auth: AuthService;
  let http: HttpTestingController;
  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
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
    http
      .expectOne("/api/auth/login")
      .flush({ userId, role, accessToken: token, tokenType: "Bearer", expiresAt: "2099-01-01T00:00:00Z" });
  }
  function rows(reference: string) {
    return [
      {
        receipt: {
          id: reference,
          receiptReference: reference,
          amount: 1000,
          paymentMethod: "CASH",
          status: "OWNER_VERIFIED",
        },
        customerConfirmed: false,
      },
    ];
  }
  function render() {
    const fixture = TestBed.createComponent(PersonalReceiptsComponent);
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector("dialog") as HTMLDialogElement;
    dialog.showModal = () => dialog.setAttribute("open", "");
    dialog.close = () => {
      dialog.removeAttribute("open");
      dialog.dispatchEvent(new Event("close"));
    };
    return fixture;
  }
  it("clears receipt and confirmation state on logout without another API call", () => {
    login("user-a", "CUSTOMER", "token-a");
    const fixture = render();
    http.expectOne("/api/deposit-receipts/me?includeTopups=true").flush(rows("private-a"));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("private-a");
    fixture.componentInstance.openConfirmation("private-a");
    expect(fixture.nativeElement.querySelector("dialog").open).toBe(true);
    auth.logout();
    fixture.detectChanges();
    expect(fixture.componentInstance.receipts()).toEqual([]);
    expect(fixture.nativeElement.textContent).not.toContain("private-a");
    expect(fixture.nativeElement.querySelector("dialog").open).toBe(false);
    fixture.componentInstance.openConfirmation("private-a");
    fixture.componentInstance.confirm(new Event("submit"));
    fixture.componentInstance.reload();
    http.expectNone((r) => r.url.startsWith("/api/"));
  });
  it("ignores an old response arriving before the session effect and uses the new bearer", () => {
    login("user-a", "CUSTOMER", "token-a");
    const fixture = render();
    const old = http.expectOne("/api/deposit-receipts/me?includeTopups=true");
    login("user-b", "TENANT", "token-b");
    old.flush(rows("private-a"));
    expect(fixture.componentInstance.receipts()).toEqual([]);
    fixture.detectChanges();
    const fresh = http.expectOne("/api/deposit-receipts/me?includeTopups=true");
    expect(fresh.request.headers.get("Authorization")).toBe("Bearer token-b");
    fresh.flush(rows("private-b"));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("private-b");
    expect(fixture.nativeElement.textContent).not.toContain("private-a");
    expect(fixture.nativeElement.querySelector(".confirm-action")).toBeNull();
  });
  it("cancels pending receipt reads when the access token is replaced", () => {
    login("same-user", "TENANT", "old-token");
    const fixture = render();
    const old = http.expectOne("/api/deposit-receipts/me?includeTopups=true");
    auth.token.set("refreshed-token");
    fixture.detectChanges();
    expect(old.cancelled).toBe(true);
    const fresh = http.expectOne("/api/deposit-receipts/me?includeTopups=true");
    expect(fresh.request.headers.get("Authorization")).toBe("Bearer refreshed-token");
    fresh.flush(rows("same-user-history"));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("same-user-history");
  });
  it("reloads the same UUID after promotion and blocks tenant confirmation", () => {
    login("same-user", "CUSTOMER", "customer-token");
    const fixture = render();
    http.expectOne("/api/deposit-receipts/me?includeTopups=true").flush(rows("historical-receipt"));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector(".confirm-action")).not.toBeNull();
    login("same-user", "TENANT", "tenant-token");
    fixture.detectChanges();
    expect(fixture.componentInstance.receipts()).toEqual([]);
    const fresh = http.expectOne("/api/deposit-receipts/me?includeTopups=true");
    expect(fresh.request.headers.get("Authorization")).toBe("Bearer tenant-token");
    expect(fresh.request.params.keys()).toEqual(["includeTopups"]);
    fresh.flush(rows("historical-receipt"));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("historical-receipt");
    expect(fixture.nativeElement.querySelector(".confirm-action")).toBeNull();
    fixture.componentInstance.openConfirmation("historical-receipt");
    fixture.componentInstance.confirm(new Event("submit"));
    http.expectNone((r) => r.url.startsWith("/api/"));
  });
  it("drops a previous session error without changing the new session", () => {
    login("user-a", "CUSTOMER", "token-a");
    const fixture = render();
    const old = http.expectOne("/api/deposit-receipts/me?includeTopups=true");
    login("user-b", "TENANT", "token-b");
    old.flush({}, { status: 401, statusText: "Unauthorized" });
    expect(auth.token()).toBe("token-b");
    expect(fixture.componentInstance.error()).toBe("");
    fixture.detectChanges();
    http.expectOne("/api/deposit-receipts/me?includeTopups=true").flush([]);
    expect(fixture.componentInstance.loading()).toBe(false);
  });
  it("cancels the old confirmation request and hides the modal after a session switch", () => {
    login("user-a", "CUSTOMER", "token-a");
    const fixture = render();
    http.expectOne("/api/deposit-receipts/me?includeTopups=true").flush(rows("private-a"));
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.openConfirmation("private-a");
    component.checked.set(true);
    component.confirm(new Event("submit"));
    const post = http.expectOne({ method: "POST", url: "/api/deposit-receipts/private-a/customer-confirm" });
    expect(post.request.body).toEqual({});
    login("user-b", "CUSTOMER", "token-b");
    expect(component.receipts()).toEqual([]);
    fixture.detectChanges();
    expect(post.cancelled).toBe(true);
    expect(fixture.nativeElement.querySelector("dialog").open).toBe(false);
    http.expectOne("/api/deposit-receipts/me?includeTopups=true").flush(rows("private-b"));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("private-b");
    expect(fixture.nativeElement.textContent).not.toContain("private-a");
  });
});
