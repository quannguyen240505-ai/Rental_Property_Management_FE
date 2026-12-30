import { Component, signal, WritableSignal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter, Router } from "@angular/router";
import { vi } from "vitest";
import { of, Subject } from "rxjs";
import { UserNotification } from "../../../features/notifications/notification.model";

import { ProfileService } from "../../../features/users/profile/profile.service";
import { UserProfile } from "../../../features/users/profile/profile.model";
import { AuthService } from "../../auth/auth.service";
import { NotificationService } from "../../../features/notifications/notification.service";
import { AppHeaderComponent } from "./app-header.component";

@Component({ template: "" })
class TestPage {}

describe("AppHeaderComponent", () => {
  let fixture: ComponentFixture<AppHeaderComponent>;
  let root: HTMLElement;
  let notifyResize: () => void;
  let unreadCount: WritableSignal<number>;
  const notices = signal<UserNotification[]>([]);
  const getMine = vi.fn(() => of(notices()));
  const markAsRead = vi.fn();
  const markingAll = signal(false);
  const markAllAsRead = vi.fn(() => of(notices()));
  const token = signal<string | null>("test-token");
  const role = signal<string | null>("TENANT");
  const userId = signal("user-1");
  const getProfile = vi.fn();

  beforeEach(async () => {
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) {
        notifyResize = callback;
      }
      observe() {}
      disconnect() {}
    });
    unreadCount = signal(0); notices.set([]); getMine.mockClear(); markAsRead.mockReset(); markingAll.set(false); markAllAsRead.mockClear();
    token.set("test-token");
    role.set("TENANT");
    userId.set("user-1");
    getProfile.mockReset().mockReturnValue(of({ id: "user-1", fullName: "Nguyễn Minh An" }));
    await TestBed.configureTestingModule({
      imports: [AppHeaderComponent],
      providers: [
        provideRouter([
          { path: "owner/contracts/:id", component: TestPage },
          { path: "owner/settlements", component: TestPage },
          { path: "pricing", component: TestPage },
          { path: "profile", component: TestPage },
        ]),
        {
          provide: AuthService,
          useValue: { token, role, userId, activeSessionId: () => token() ? 1 : null },
        },
        { provide: ProfileService, useValue: { getProfile } },
        { provide: NotificationService, useValue: { unreadCount, items:notices, getMine, markAsRead, markingAll, markAllAsRead } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AppHeaderComponent);
    root = fixture.nativeElement;
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function resizeNavigation(availableWidth: number): void {
    const navigation = root.querySelector<HTMLElement>(".rp-header__nav")!;
    const inlineLinks = root.querySelector<HTMLElement>(".rp-header__links")!;
    vi.spyOn(navigation, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, availableWidth, 44));
    vi.spyOn(inlineLinks, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 380, 44));
    notifyResize();
    fixture.detectChanges();
  }

  function movePointer(target: Element, event: "pointerenter" | "pointerleave", relatedTarget?: Element): void {
    const pointer = Object.assign(new MouseEvent(event, { relatedTarget }), { pointerType: "mouse" });
    target.dispatchEvent(pointer);
    fixture.detectChanges();
  }

  function paths(selector: string): (string | null)[] {
    return Array.from(root.querySelectorAll(selector), (link) => link.getAttribute("href"));
  }

  it("shows account initials, Vietnamese role and clears the preceding account", () => {
    expect(root.querySelector(".rp-header__account-label")?.textContent).toContain("Nguyễn Minh An");
    expect(root.querySelector(".rp-header__account-label")?.textContent).toContain("Người thuê");
    expect(root.querySelector(".rp-header__avatar")?.textContent?.trim()).toBe("NA");
    const pending = new Subject<UserProfile>();
    getProfile.mockReturnValue(pending);
    userId.set("user-2");
    role.set("STAFF");
    fixture.detectChanges();
    pending.next({ id: "user-1", fullName: "Tên của phiên cũ" } as UserProfile);
    fixture.detectChanges();
    expect(root.querySelector(".rp-header__account-label")?.textContent?.trim()).toBe("Nhân viên");
    pending.next({ id: "user-2", fullName: "Trần Bảo" } as UserProfile);
    fixture.detectChanges();
    expect(root.querySelector(".rp-header__account-label")?.textContent).toContain("Trần Bảo");
  });

  it("uses role-scoped sidebar groups and marks the active contract route", async () => {
    fixture.componentRef.setInput("workspace", true);
    role.set("OWNER");
    await TestBed.inject(Router).navigateByUrl("/owner/contracts/test");
    fixture.detectChanges();
    expect(root.querySelector('aside a[href="/owner/contracts"][aria-current="page"]')).not.toBeNull();
    role.set("STAFF");
    fixture.detectChanges();
    expect(root.querySelector('aside a[href="/owner/contracts"]')).toBeNull();
    expect(root.querySelector('aside a[href="/viewings/manage"]')).not.toBeNull();
  });

  it("shows CUSTOMER navigation and preserves account actions", () => {
    role.set("CUSTOMER");
    fixture.detectChanges();
    const find = (path: string) => root.querySelector(`a[href="${path}"]`);
    expect(fixture.componentInstance.homeUrl()).toBe("/rooms");
    expect(root.querySelector('.rp-header__desktop-link[href="/rooms"]')?.textContent?.trim()).toBe("Tìm phòng");
    expect(root.querySelector('.rp-header__desktop-link[href="/profile"]')?.textContent?.trim()).toBe("Hồ sơ");
    expect(root.querySelector("button.rp-header__bell")).not.toBeNull();
    expect(find("/owner")).toBeNull();
    expect(find("/tenant")).toBeNull();
    expect(find("/payments/deposit-receipts")).toBeNull();
    expect(find("/login")).toBeNull();
    expect(find("/register")).toBeNull();
    root.querySelector<HTMLButtonElement>(".rp-header__account-trigger")!.click();
    fixture.detectChanges();
    expect(paths("#rp-account-menu a")).toEqual(["/profile", "/change-password"]);
    let logoutCount = 0;
    fixture.componentInstance.logoutRequested.subscribe(() => logoutCount++);
    root.querySelector<HTMLButtonElement>(".rp-header__logout")!.click();
    expect(logoutCount).toBe(1);
  });

  it.each([
    ["OWNER", "/owner"],
    ["STAFF", "/profile"],
    ["TENANT", "/tenant"],
  ])("keeps the brand destination and notifications for %s", (candidate, home) => {
    role.set(candidate);
    fixture.detectChanges();
    expect(paths(".rp-header__brand")).toEqual([home]);
    expect(root.querySelector('.rp-header__desktop-link[href="/rooms"]')).toBeNull();
    expect(root.querySelector("button.rp-header__bell")).not.toBeNull();
  });

  it("shows viewing history navigation only for CUSTOMER and TENANT", () => {
    for (const candidate of ["CUSTOMER", "TENANT", "OWNER", "STAFF"]) {
      role.set(candidate); fixture.detectChanges();
      const link = root.querySelector('.rp-header__desktop-link[href="/viewings/my"]');
      expect(!!link).toBe(candidate === "CUSTOMER" || candidate === "TENANT");
    }
  });

  it("shows the OWNER groups on one row when the navigation fits", () => {
    role.set("OWNER");
    fixture.detectChanges();
    resizeNavigation(700);

    expect(root.querySelector(".rp-header__nav-trigger")).toBeNull();
    const topLevel = Array.from(root.querySelectorAll(".rp-header__links > a, .rp-header__group-trigger"));
    expect(topLevel.map((item) => item.textContent?.trim())).toEqual([
      "Tổng quan", "Quản lý", "Cho thuê", "Tài chính",
    ]);

    const groups = [
      ["management", ["/owner/users", "/owner/properties", "/owner/rooms"]],
      ["leasing", ["/viewings/manage", "/owner/contracts"]],
      ["finance", ["/owner/billing", "/pricing", "/owner/settlements", "/payments/deposit-receipts", "/payments/cash-handovers"]],
    ] as const;
    for (const [id, expectedPaths] of groups) {
      root.querySelector<HTMLButtonElement>(`button[aria-controls="rp-${id}-menu"]`)!.click();
      fixture.detectChanges();
      expect(paths(`#rp-${id}-menu a`)).toEqual(expectedPaths);
      expect(root.querySelectorAll(".rp-header__group-menu")).toHaveLength(1);
    }
  });

  it("limits the STAFF groups to permitted routes and hides them for CUSTOMER and TENANT", () => {
    role.set("STAFF");
    fixture.detectChanges();
    resizeNavigation(700);

    expect(root.querySelectorAll(".rp-header__group-trigger")).toHaveLength(2);
    expect(root.querySelector('button[aria-controls="rp-management-menu"]')).toBeNull();
    root.querySelector<HTMLButtonElement>('button[aria-controls="rp-leasing-menu"]')!.click();
    fixture.detectChanges();
    expect(paths("#rp-leasing-menu a")).toEqual(["/viewings/manage"]);
    root.querySelector<HTMLButtonElement>('button[aria-controls="rp-finance-menu"]')!.click();
    fixture.detectChanges();
    expect(paths("#rp-finance-menu a")).toEqual(["/staff/billing", "/pricing", "/payments/deposit-receipts", "/payments/cash-handovers"]);
    expect(root.querySelector('a[href="/owner/billing"]')).toBeNull();

    for (const candidate of ["CUSTOMER", "TENANT"]) {
      role.set(candidate);
      fixture.detectChanges();
      expect(root.querySelector(".rp-header__group")).toBeNull();
    }
  });

  it("keeps a hovered dropdown open when the pointer moves to its links and supports click", () => {
    role.set("OWNER");
    fixture.detectChanges();
    resizeNavigation(700);

    const trigger = root.querySelector<HTMLButtonElement>('button[aria-controls="rp-management-menu"]')!;
    const group = trigger.parentElement!;
    movePointer(group, "pointerenter");
    const menu = group.querySelector("#rp-management-menu")!;
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    movePointer(trigger, "pointerleave", menu.querySelector("a")!);
    expect(group.contains(menu)).toBe(true);
    movePointer(group, "pointerleave");
    expect(root.querySelector("#rp-management-menu")).toBeNull();

    movePointer(group, "pointerenter");
    trigger.click();
    fixture.detectChanges();
    movePointer(group, "pointerleave");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    document.body.click();
    fixture.detectChanges();
    expect(root.querySelector("#rp-management-menu")).toBeNull();
  });

  it("highlights the group containing the current route", async () => {
    role.set("OWNER");
    fixture.detectChanges();
    resizeNavigation(700);
    const router = TestBed.inject(Router);

    await router.navigateByUrl("/owner/contracts/42?tab=details#start");
    fixture.detectChanges();
    const leasing = root.querySelector<HTMLButtonElement>('button[aria-controls="rp-leasing-menu"]')!;
    expect(root.querySelector(".rp-header__links .is-current")).toBe(leasing);
    leasing.click();
    fixture.detectChanges();
    expect(paths('#rp-leasing-menu a[aria-current="page"]')).toEqual(["/owner/contracts"]);

    await router.navigateByUrl("/profile");
    fixture.detectChanges();
    expect(root.querySelector(".rp-header__links .is-current")).toBeNull();
    expect(root.querySelector(".rp-header__account-trigger.is-current")).not.toBeNull();
  });

  it("exposes pricing in compact navigation only for OWNER and STAFF", () => {
    for (const candidate of ["OWNER", "STAFF", "CUSTOMER", "TENANT"]) {
      role.set(candidate);
      fixture.detectChanges();
      resizeNavigation(96);
      const trigger = root.querySelector<HTMLButtonElement>(".rp-header__nav-trigger")!;
      trigger.click();
      fixture.detectChanges();
      expect(!!root.querySelector('#rp-main-menu a[href="/pricing"]'))
        .toBe(candidate === "OWNER" || candidate === "STAFF");
      trigger.click();
      fixture.detectChanges();
    }
    token.set(null);
    fixture.detectChanges();
    expect(root.querySelector('a[href="/pricing"]')).toBeNull();
  });

  it("hides notification badge when unread count is zero", () => {
    expect(fixture.nativeElement.querySelector(".rp-header__badge")).toBeNull();
  });

  it("opens OWNER navigation independently of the account menu", () => {
    role.set("OWNER");
    fixture.detectChanges();
    resizeNavigation(96);
    const navigation = root.querySelector<HTMLButtonElement>(".rp-header__nav-trigger")!;
    const account = root.querySelector<HTMLButtonElement>(".rp-header__account-trigger")!;

    navigation.click();
    fixture.detectChanges();
    expect(navigation.getAttribute("aria-expanded")).toBe("true");
    expect(root.querySelectorAll("#rp-main-menu a")).toHaveLength(11);
    expect(root.querySelector('#rp-main-menu a[href="/profile"]')).toBeNull();

    account.click();
    fixture.detectChanges();
    expect(root.querySelector("#rp-main-menu")).toBeNull();
    expect(paths("#rp-account-menu a")).toEqual(["/profile", "/change-password"]);

    navigation.click();
    fixture.detectChanges();
    expect(root.querySelector("#rp-account-menu")).toBeNull();
    const link = root.querySelector<HTMLAnchorElement>('#rp-main-menu a[href="/owner/rooms"]')!;
    link.focus();
    link.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    fixture.detectChanges();
    expect(root.querySelector("#rp-main-menu")).toBeNull();
    expect(document.activeElement).toBe(navigation);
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

  it("offers mark all in the dropdown only while unread notifications exist", () => {
    unreadCount.set(2);
    root.querySelector<HTMLButtonElement>(".rp-header__bell")!.click(); fixture.detectChanges();
    const all = root.querySelector<HTMLButtonElement>(".rp-notice-read-all")!;
    expect(all.disabled).toBe(false);
    all.click(); fixture.detectChanges(); expect(markAllAsRead).toHaveBeenCalledOnce();
    markingAll.set(true); fixture.detectChanges(); expect(all.disabled).toBe(true);
    markingAll.set(false); unreadCount.set(0); fixture.detectChanges(); expect(all.disabled).toBe(true);
  });
  it("opens recent notifications, refreshes, and closes with Escape", () => {
    notices.set([{id:"n1",title:"Lịch xem mới",message:"A101",category:"PROPERTY",read:false,createdAt:"2026-12-14T00:00:00Z",readAt:null}]);
    const bell=root.querySelector<HTMLButtonElement>(".rp-header__bell")!;
    bell.click();fixture.detectChanges();
    expect(getMine).toHaveBeenCalledOnce();
    expect(root.querySelector("#rp-notification-menu")?.textContent).toContain("Lịch xem mới");
    expect(root.querySelector('#rp-notification-menu a[href="/notifications"]')).not.toBeNull();
    const row=root.querySelector<HTMLButtonElement>(".rp-notice-item")!;
    row.focus();row.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));fixture.detectChanges();
    expect(root.querySelector("#rp-notification-menu")).toBeNull();expect(document.activeElement).toBe(bell);
  });

  it("shows the published pricing notice and its effective date to a tenant", () => {
    notices.set([{
      id: "pricing-1", title: "Thay đổi bảng giá dịch vụ",
      message: "Bảng giá phiên bản 2 thay đổi từ ngày 2027-01-01.", category: "PROPERTY",
      eventType: "PRICING_POLICY_CHANGED", entityId: "2588a34c-49b3-4dd6-9058-94aff24d0edc",
      read: false, createdAt: "2026-12-18T10:00:00Z", readAt: null,
    }]);
    root.querySelector<HTMLButtonElement>(".rp-header__bell")!.click();
    fixture.detectChanges();
    const row = root.querySelector(".rp-notice-item");
    expect(row?.textContent).toContain("Thay đổi bảng giá dịch vụ");
    expect(row?.textContent).toContain("2027-01-01");
  });

  it("opens exact authorized viewing only after marking it read", async () => {
    role.set("STAFF");
    const item:UserNotification={id:"n1",title:"Lịch xem",message:"A101",category:"PROPERTY",read:false,createdAt:"2026-12-14T00:00:00Z",readAt:null,eventType:"VIEWING_REQUESTED",entityId:"2588a34c-49b3-4dd6-9058-94aff24d0edc"};
    notices.set([item]);markAsRead.mockReturnValue(of({...item,read:true}));
    const navigate=vi.spyOn(TestBed.inject(Router),"navigateByUrl").mockResolvedValue(true);
    root.querySelector<HTMLButtonElement>(".rp-header__bell")!.click();fixture.detectChanges();
    root.querySelector<HTMLButtonElement>(".rp-notice-item")!.click();fixture.detectChanges();
    expect(markAsRead).toHaveBeenCalledWith("n1");
    expect(navigate).toHaveBeenCalledWith(`/viewings/manage?viewingId=${item.entityId}`);
    expect(root.querySelector("#rp-notification-menu")).toBeNull();
  });

  it("opens the account menu and emits logout request", () => {
    let logoutCount = 0;
    fixture.componentInstance.logoutRequested.subscribe(() => logoutCount++);
    const trigger: HTMLButtonElement = fixture.nativeElement.querySelector(
      ".rp-header__account-trigger",
    );
    movePointer(trigger.parentElement!, "pointerenter");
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

  it.each([
    ["OWNER", ["/owner", "/owner/users", "/owner/properties", "/owner/rooms", "/viewings/manage", "/owner/contracts", "/owner/billing", "/pricing", "/owner/settlements", "/payments/deposit-receipts", "/payments/cash-handovers"]],
    ["STAFF", ["/viewings/manage", "/staff/billing", "/pricing", "/payments/deposit-receipts", "/payments/cash-handovers"]],
    ["TENANT", ["/tenant", "/tenant/invoices", "/payments/receipts/me", "/viewings/my"]],
    ["CUSTOMER", ["/rooms", "/profile", "/payments/receipts/me", "/viewings/my"]],
  ] as const)("preserves the complete compact menu without duplicates for %s", (candidate, expected) => {
    role.set(candidate);
    fixture.detectChanges();
    resizeNavigation(96);
    root.querySelector<HTMLButtonElement>(".rp-header__nav-trigger")!.click();
    fixture.detectChanges();
    const actual = paths("#rp-main-menu a");
    expect(actual).toEqual([...expected]);
    expect(new Set(actual).size).toBe(actual.length);
    const bell = root.querySelector<HTMLButtonElement>("button.rp-header__bell");
    expect(bell).not.toBeNull();
    expect(bell?.getAttribute("aria-expanded")).toBe("false");

    bell!.click();
    fixture.detectChanges();

    expect(bell?.getAttribute("aria-expanded")).toBe("true");
    expect(root.querySelector("#rp-main-menu")).toBeNull();
    expect(root.querySelector('#rp-notification-menu a[href="/notifications"]')).not.toBeNull();
  });

  it.each([
    ["OWNER", "/pricing?propertyId=qa#rates", "/pricing"],
    ["STAFF", "/pricing?propertyId=qa#rates", "/pricing"],
    ["OWNER", "/owner/settlements?checkoutId=qa", "/owner/settlements"],
  ])("keeps the finance group active for %s at %s", async (candidate, url, currentLink) => {
    role.set(candidate);
    fixture.detectChanges();
    resizeNavigation(700);
    await TestBed.inject(Router).navigateByUrl(url);
    fixture.detectChanges();
    const trigger = root.querySelector<HTMLButtonElement>('button[aria-controls="rp-finance-menu"]')!;
    expect(trigger.classList.contains("is-current")).toBe(true);
    trigger.click();
    fixture.detectChanges();
    expect(paths('#rp-finance-menu a[aria-current="page"]')).toEqual([currentLink]);
  });

});
