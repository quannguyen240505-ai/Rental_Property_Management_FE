import { provideHttpClient, withInterceptors } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { Component, inject, provideAppInitializer, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { Router, provideRouter } from "@angular/router";
import { of, throwError } from "rxjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppComponent } from "./app.component";
import { AuthSessionCoordinatorService } from "./core/auth/auth-session-coordinator.service";
import { authInterceptor } from "./core/auth/auth.interceptor";
import { AuthService } from "./core/auth/auth.service";
import { ProfileService } from "./features/users/profile/profile.service";
import { NotificationService } from "./features/notifications/notification.service";

@Component({ standalone: true, template: "<p>Page</p>" })
class TestPage {}

describe("AppComponent public navigation", () => {
  const token = signal<string | null>(null);
  const role = signal<string | null>(null);
  const unreadCount = signal(0);
  const logoutFromServer = vi.fn();
  const logout = vi.fn(() => { token.set(null); role.set(null); });
  const clearUnreadCount = vi.fn(() => unreadCount.set(0));

  beforeEach(() => {
    token.set(null);
    role.set(null);
    logout.mockClear();
    logoutFromServer.mockReset();
    logoutFromServer.mockReturnValue(of(undefined));
    clearUnreadCount.mockClear();
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ProfileService, useValue: { getProfile: () => of(null) } },
        provideRouter([
          { path: "rooms", component: TestPage },
          { path: "login", component: TestPage },
          { path: "owner", component: TestPage },
        ]),
        { provide: AuthService, useValue: {
          token, role, userId: () => null, isAuthenticated: () => !!token(), logout, logoutFromServer,
          activeSessionId: () => token() ? 0 : null,
        } },
        { provide: NotificationService, useValue: {
          unreadCount, clearUnreadCount, getMine: () => of([]),
        } },
      ],
    });
  });

  it("uses the shared header on /rooms only when authenticated", async () => {
    const fixture = TestBed.createComponent(AppComponent);
    const router = TestBed.inject(Router);
    fixture.detectChanges();
    await router.navigateByUrl("/rooms");
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector("app-header")).toBeNull();
    for (const candidate of ["CUSTOMER", "OWNER", "STAFF", "TENANT"]) {
      role.set(candidate);
      token.set("test-token");
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelectorAll("app-header").length).toBe(1);
    }
    token.set(null);
    role.set(null);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector("app-header")).toBeNull();
  });

  it.each(["success", "error"])("keeps logout behavior on server %s", async (result) => {
    const fixture = TestBed.createComponent(AppComponent);
    const router = TestBed.inject(Router);
    token.set("test-token");
    role.set("CUSTOMER");
    fixture.detectChanges();
    await router.navigateByUrl("/rooms");
    fixture.detectChanges();
    if (result === "error") logoutFromServer.mockReturnValue(throwError(() => new Error("offline")));
    const navigate = vi.spyOn(router, "navigateByUrl");
    fixture.componentInstance.logout();
    expect(logoutFromServer).toHaveBeenCalledOnce();
    expect(logout).toHaveBeenCalledOnce();
    expect(clearUnreadCount).toHaveBeenCalled();
    expect(token()).toBeNull();
    expect(navigate).toHaveBeenCalledWith("/login", { replaceUrl: true });
    await navigate.mock.results[0].value;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector("app-header")).toBeNull();
  });
});

describe("AppComponent AI assistant integration", () => {
  const chatEndpoint = "/api/ai/chat";
  const notificationsEndpoint = "/api/notifications/me";
  const question = "Hóa đơn được phát hành như thế nào?";
  const oldAnswer = "Một câu trả lời của phiên trước";
  const widget = "app-ai-assistant";
  const launcher = `${widget} button[aria-label="Mở trợ lý Rental"]`;
  const authPages = ["login", "register", "forgot-password", "reset-password"];
  let http: HttpTestingController;
  let router: Router;
  let auth: AuthService;
  let fixture: ComponentFixture<AppComponent> | undefined;

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter(
          ["rooms", "owner", ...authPages].map((path) => ({ path, component: TestPage })),
        ),
        provideAppInitializer(() => { inject(AuthSessionCoordinatorService); }),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: ProfileService, useValue: { getProfile: () => of(null) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => {
    fixture?.destroy();
    fixture = undefined;
    http.match(notificationsEndpoint);
    http.verify();
    TestBed.resetTestingModule();
    vi.useRealTimers();
    vi.restoreAllMocks();
    sessionStorage.clear();
    localStorage.clear();
  });

  function startApp(): ComponentFixture<AppComponent> {
    fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    return fixture;
  }

  function login(role: string, accessToken = `${role}-jwt-fixture`, expiresAt = "2099-01-01T00:00:00Z"): string {
    auth.login("user-fixture", "password-fixture").subscribe();
    http.expectOne("/api/auth/login").flush({
      accessToken, tokenType: "Bearer", role, expiresAt, userId: "user-fixture",
    });
    return accessToken;
  }

  function click(app: ComponentFixture<AppComponent>, selector: string): void {
    const host: HTMLElement = app.nativeElement;
    const button = host.querySelector<HTMLButtonElement>(selector);
    if (!button) throw new Error(`Missing button "${selector}"`);
    button.click();
    app.detectChanges();
  }

  function ask(app: ComponentFixture<AppComponent>, value = question): void {
    const host: HTMLElement = app.nativeElement;
    const input = host.querySelector<HTMLTextAreaElement>(`${widget} textarea`)!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    app.detectChanges();
    click(app, `${widget} button[type="submit"]`);
  }

  it("ẩn trợ lý với khách, kể cả khi tín hiệu role có giá trị", async () => {
    const app = startApp();
    auth.role.set("OWNER");
    await router.navigateByUrl("/rooms");
    app.detectChanges();

    expect(app.nativeElement.querySelector(widget)).toBeNull();
    expect(app.nativeElement.querySelector("app-header")).toBeNull();
    expect(app.nativeElement.querySelector("main").textContent).toContain("Page");
    http.expectNone(chatEndpoint);
  });

  it.each(["OWNER", "STAFF", "CUSTOMER", "TENANT"])("cho phép phiên %s sử dụng trợ lý", async (role) => {
    const app = startApp();
    await router.navigateByUrl("/rooms");
    expect(app.nativeElement.querySelector(widget)).toBeNull();
    const token = login(role);
    app.detectChanges();
    const sessionBeforeChat = Object.fromEntries(
      Object.keys(sessionStorage).map((key) => [key, sessionStorage.getItem(key)]),
    );
    expect(sessionBeforeChat).toEqual({
      accessToken: token, expiresAt: "2099-01-01T00:00:00Z", role, userId: "user-fixture",
    });

    click(app, launcher);
    http.expectNone(chatEndpoint);
    ask(app);
    const request = http.expectOne({ method: "POST", url: chatEndpoint });
    expect(request.request.headers.get("Authorization")).toBe(`Bearer ${token}`);
    expect(request.request.body).toEqual({ question });
    request.flush({ answer: "Phản hồi của trợ lý", sources: [] });
    app.detectChanges();

    expect(app.nativeElement.querySelector(widget).textContent).toContain("Phản hồi của trợ lý");
    expect(app.nativeElement.querySelector("app-header")).not.toBeNull();
    expect(app.nativeElement.querySelector("main").textContent).toContain("Page");
    expect(Object.fromEntries(
      Object.keys(sessionStorage).map((key) => [key, sessionStorage.getItem(key)]),
    )).toEqual(sessionBeforeChat);
    expect(localStorage.length).toBe(0);
  });

  it.each(authPages)("ẩn trợ lý trên trang %s có query và fragment", async (path) => {
    login("CUSTOMER");
    const app = startApp();
    await router.navigateByUrl(`/${path}?from=fixture#form`);
    app.detectChanges();

    expect(app.nativeElement.querySelector(widget)).toBeNull();
    expect(app.nativeElement.querySelector("app-header")).toBeNull();
    expect(app.nativeElement.querySelector(".app-main--auth").textContent).toContain("Page");
  });

  it("hủy chat khi bấm đăng xuất và bắt đầu lại bằng phiên mới", async () => {
    login("CUSTOMER");
    const app = startApp();
    await router.navigateByUrl("/rooms");
    app.detectChanges();
    click(app, launcher);
    ask(app);
    const pending = http.expectOne(chatEndpoint);

    click(app, 'app-header button[aria-label="Mở tùy chọn tài khoản"]');
    const navigate = vi.spyOn(router, "navigateByUrl");
    click(app, "app-header .rp-header__logout");
    const logoutRequest = http.expectOne("/api/auth/logout");
    expect(pending.cancelled).toBe(true);
    expect(app.nativeElement.querySelector(widget)).toBeNull();
    logoutRequest.flush(null);
    await navigate.mock.results[0].value;

    expect(router.url).toBe("/login");
    login("TENANT");
    await router.navigateByUrl("/rooms");
    app.detectChanges();
    click(app, launcher);
    expect(app.nativeElement.querySelector('[role="log"]').textContent.trim()).toBe("");
    expect(app.nativeElement.querySelector('[role="alert"]')).toBeNull();
    expect(app.nativeElement.querySelector(".pending")).toBeNull();
    expect(app.nativeElement.querySelector("textarea").value).toBe("");
    http.expectNone(chatEndpoint);
  });

  it("bỏ phản hồi cũ khi đổi phiên ngay cả khi đăng nhập trả lại cùng chuỗi token", async () => {
    const token = login("CUSTOMER");
    const app = startApp();
    await router.navigateByUrl("/rooms");
    app.detectChanges();
    click(app, launcher);
    ask(app);
    const pending = http.expectOne(chatEndpoint);
    const oldWidget = app.nativeElement.querySelector(widget);

    login("CUSTOMER", token);
    pending.flush({ answer: oldAnswer, sources: [] });
    app.detectChanges();
    expect(app.nativeElement.querySelector(widget)).not.toBe(oldWidget);
    click(app, launcher);
    expect(app.nativeElement.querySelector('[role="log"]').textContent.trim()).toBe("");
    expect(app.nativeElement.textContent).not.toContain(oldAnswer);

    ask(app, "Câu hỏi của phiên thứ hai");
    const newRequest = http.expectOne(chatEndpoint);
    login("OWNER");
    app.detectChanges();
    expect(newRequest.cancelled).toBe(true);
    click(app, launcher);
    expect(app.nativeElement.querySelector('[role="log"]').textContent.trim()).toBe("");
  });

  it("tự hủy chat khi thời hạn JWT kết thúc", async () => {
    const app = startApp();
    await router.navigateByUrl("/rooms");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    login("TENANT", "short-lived-fixture", new Date(Date.now() + 1_000).toISOString());
    app.detectChanges();
    click(app, launcher);
    ask(app);
    const pending = http.expectOne(chatEndpoint);
    const navigate = vi.spyOn(router, "navigateByUrl");

    vi.advanceTimersByTime(1_000);
    app.detectChanges();
    expect(pending.cancelled).toBe(true);
    expect(app.nativeElement.querySelector(widget)).toBeNull();
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/login?reason=expired", { replaceUrl: true });
    vi.useRealTimers();
    await navigate.mock.results[0].value;
  });

  it("dùng interceptor và coordinator để xử lý 401 bằng một lần chuyển trang", async () => {
    login("CUSTOMER");
    const app = startApp();
    await router.navigateByUrl("/rooms");
    app.detectChanges();
    click(app, launcher);
    ask(app);
    const navigate = vi.spyOn(router, "navigateByUrl");
    http.expectOne(chatEndpoint).flush(null, { status: 401, statusText: "Unauthorized" });
    app.detectChanges();

    expect(auth.token()).toBeNull();
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/login?reason=expired", { replaceUrl: true });
    await navigate.mock.results[0].value;
    expect(router.url).toBe("/login?reason=expired");
    expect(app.nativeElement.querySelector(widget)).toBeNull();
  });

  it("giữ header, nội dung route và polling thông báo khi chat xuyên route", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    login("OWNER");
    const app = startApp();
    vi.advanceTimersByTime(0);
    http.expectOne(notificationsEndpoint).flush([]);
    await router.navigateByUrl("/rooms");
    http.expectOne(notificationsEndpoint).flush([]);
    app.detectChanges();
    click(app, launcher);
    ask(app);
    http.expectOne(chatEndpoint).flush({ answer: oldAnswer, sources: [] });

    await router.navigateByUrl("/owner");
    http.expectOne(notificationsEndpoint).flush([]);
    app.detectChanges();
    expect(app.nativeElement.querySelector('app-header a[href="/owner"][aria-current="page"]')).not.toBeNull();
    expect(app.nativeElement.querySelector("main").textContent).toContain("Page");
    expect(app.nativeElement.querySelector(widget).textContent).toContain(oldAnswer);

    vi.advanceTimersByTime(30_000);
    const poll = http.expectOne({ method: "GET", url: notificationsEndpoint });
    expect(poll.request.headers.get("Authorization")).toBe("Bearer OWNER-jwt-fixture");
    poll.flush([{ read: false }]);
    app.detectChanges();
    expect(app.nativeElement.querySelector(".rp-header__badge").textContent.trim()).toBe("1");
    http.expectNone(chatEndpoint);
  });
});
