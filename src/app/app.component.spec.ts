import { Component, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { Router, provideRouter } from "@angular/router";
import { of, throwError } from "rxjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppComponent } from "./app.component";
import { AuthService } from "./core/auth/auth.service";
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
        provideRouter([
          { path: "rooms", component: TestPage },
          { path: "login", component: TestPage },
          { path: "owner", component: TestPage },
        ]),
        { provide: AuthService, useValue: {
          token, role, isAuthenticated: () => !!token(), logout, logoutFromServer,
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
