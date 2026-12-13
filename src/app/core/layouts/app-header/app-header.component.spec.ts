import { signal, WritableSignal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";

import { AuthService } from "../../auth/auth.service";
import { NotificationService } from "../../../features/notifications/notification.service";
import { AppHeaderComponent } from "./app-header.component";

describe("AppHeaderComponent", () => {
  let fixture: ComponentFixture<AppHeaderComponent>;
  let unreadCount: WritableSignal<number>;
  const token = signal<string | null>("test-token");
  const role = signal<string | null>("TENANT");

  beforeEach(async () => {
    unreadCount = signal(0);
    token.set("test-token");
    role.set("TENANT");
    await TestBed.configureTestingModule({
      imports: [AppHeaderComponent],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { token, role },
        },
        { provide: NotificationService, useValue: { unreadCount } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AppHeaderComponent);
    fixture.detectChanges();
  });

  it("shows CUSTOMER navigation and preserves account actions", () => {
    role.set("CUSTOMER");
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const find = (path: string) => root.querySelector(`a[href="${path}"]`);
    expect(fixture.componentInstance.homeUrl()).toBe("/rooms");
    expect(root.querySelector('.rp-header__desktop-link[href="/rooms"]')?.textContent?.trim()).toBe("Tìm phòng");
    expect(root.querySelector('.rp-header__desktop-link[href="/profile"]')?.textContent?.trim()).toBe("Hồ sơ");
    expect(find("/notifications")).not.toBeNull();
    expect(find("/owner")).toBeNull();
    expect(find("/tenant")).toBeNull();
    expect(find("/payments/deposit-receipts")).toBeNull();
    expect(find("/login")).toBeNull();
    expect(find("/register")).toBeNull();
    root.querySelector<HTMLButtonElement>(".rp-header__account-trigger")!.click();
    fixture.detectChanges();
    expect(root.querySelector('#rp-account-menu a[href="/rooms"]')).not.toBeNull();
    expect(root.querySelector('#rp-account-menu a[href="/profile"]')).not.toBeNull();
    expect(find("/change-password")).not.toBeNull();
    let logoutCount = 0;
    fixture.componentInstance.logoutRequested.subscribe(() => logoutCount++);
    root.querySelector<HTMLButtonElement>(".rp-header__logout")!.click();
    expect(logoutCount).toBe(1);
  });

  it.each([
    ["OWNER", "/owner", "/owner/rooms"],
    ["STAFF", "/profile", "/payments/deposit-receipts"],
    ["TENANT", "/tenant", "/tenant"],
  ])("keeps navigation for %s", (candidate, home, link) => {
    role.set(candidate);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(fixture.componentInstance.homeUrl()).toBe(home);
    expect(root.querySelector(`a[href="${link}"]`)).not.toBeNull();
    expect(root.querySelector('.rp-header__desktop-link[href="/rooms"]')).toBeNull();
    expect(root.querySelector('a[href="/notifications"]')).not.toBeNull();
  });

  it("shows viewing history navigation only for CUSTOMER and TENANT", () => {
    const root: HTMLElement = fixture.nativeElement;
    for (const candidate of ["CUSTOMER", "TENANT", "OWNER", "STAFF"]) {
      role.set(candidate); fixture.detectChanges();
      const link = root.querySelector('.rp-header__desktop-link[href="/viewings/my"]');
      expect(!!link).toBe(candidate === "CUSTOMER" || candidate === "TENANT");
    }
  });

  it("shows management navigation only for OWNER and STAFF, including account menu", () => {
    const root: HTMLElement = fixture.nativeElement;
    for (const candidate of ["CUSTOMER", "TENANT", "OWNER", "STAFF"]) {
      role.set(candidate); fixture.detectChanges();
      const allowed = candidate === "OWNER" || candidate === "STAFF";
      expect(!!root.querySelector('.rp-header__desktop-link[href="/viewings/manage"]')).toBe(allowed);
      root.querySelector<HTMLButtonElement>(".rp-header__account-trigger")!.click();
      fixture.detectChanges();
      expect(!!root.querySelector('#rp-account-menu a[href="/viewings/manage"]')).toBe(allowed);
      root.querySelector<HTMLButtonElement>(".rp-header__account-trigger")!.click();
      fixture.detectChanges();
    }
  });

  it("hides notification badge when unread count is zero", () => {
    expect(fixture.nativeElement.querySelector(".rp-header__badge")).toBeNull();
  });

  it.each([
    ["OWNER", ["/owner/billing", "/payments/deposit-receipts", "/viewings/manage"]],
    ["STAFF", ["/staff/billing", "/payments/deposit-receipts", "/viewings/manage"]],
    ["TENANT", ["/tenant/invoices", "/viewings/my"]],
    ["CUSTOMER", ["/payments/receipts/me", "/viewings/my"]],
  ])("shows only permitted Finance and Viewing links for %s", (candidate, allowed) => {
    const paths = [
      "/owner/billing", "/staff/billing", "/tenant/invoices",
      "/payments/deposit-receipts", "/payments/receipts/me", "/viewings/manage", "/viewings/my",
    ];
    role.set(candidate);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const visible = (scope: string) => paths.filter((path) =>
      root.querySelector(`${scope} a[href="${path}"]`),
    );
    expect(visible("nav").sort()).toEqual([...allowed].sort());
    root.querySelector<HTMLButtonElement>(".rp-header__account-trigger")!.click();
    fixture.detectChanges();
    expect(visible("#rp-account-menu").sort()).toEqual(
      allowed.filter((path) => path !== "/tenant/invoices").sort(),
    );
  });

  it("exposes login while hiding private navigation for guests", () => {
    role.set(null);
    token.set(null);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('a[href="/login"]')).not.toBeNull();
    expect(root.querySelector(".rp-header__account-trigger")).toBeNull();
    expect(root.querySelector('a[href="/notifications"], a[href^="/viewings"], a[href^="/payments"]')).toBeNull();
  });

  it("shows unread badge and caps the displayed count at 99+", () => {
    unreadCount.set(120);
    fixture.detectChanges();
    const badge: HTMLElement | null =
      fixture.nativeElement.querySelector(".rp-header__badge");
    expect(badge?.textContent?.trim()).toBe("99+");
    const bell: HTMLAnchorElement | null =
      fixture.nativeElement.querySelector(".rp-header__bell");
    expect(bell?.getAttribute("aria-label")).toContain("120 chưa đọc");
  });

  it("opens the account menu and emits logout request", () => {
    let logoutCount = 0;
    fixture.componentInstance.logoutRequested.subscribe(() => logoutCount++);
    const trigger: HTMLButtonElement = fixture.nativeElement.querySelector(
      ".rp-header__account-trigger",
    );
    trigger.click();
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector("#rp-account-menu"),
    ).not.toBeNull();
    const logout: HTMLButtonElement =
      fixture.nativeElement.querySelector(".rp-header__logout");
    logout.click();
    fixture.detectChanges();
    expect(logoutCount).toBe(1);
    expect(fixture.componentInstance.menuOpen()).toBe(false);
  });
});
