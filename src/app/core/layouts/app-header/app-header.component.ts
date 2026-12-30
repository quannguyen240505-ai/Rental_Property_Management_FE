import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from "@angular/core";
import { Router, RouterLink, NavigationEnd } from "@angular/router";
import { DatePipe } from "@angular/common";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { filter, finalize, map } from "rxjs";

import { AuthService } from "../../auth/auth.service";
import { roleHome } from "../../auth/role-home";
import { ProfileService } from "../../../features/users/profile/profile.service";
import { NotificationService } from "../../../features/notifications/notification.service";
import { UserNotification } from "../../../features/notifications/notification.model";
import { notificationTarget } from "../../../features/notifications/notification-target";

interface NavigationLink {
  readonly path: string;
  readonly label: string;
  readonly exact?: boolean;
  readonly activeSection?: string;
}

const ACCOUNT_ROLES: Record<string, string> = {
  OWNER: "Chủ trọ",
  STAFF: "Nhân viên",
  CUSTOMER: "Khách hàng",
  TENANT: "Người thuê",
};

type GroupId = "management" | "leasing" | "finance";
type MenuId = GroupId | "navigation" | "account" | "notifications";

interface NavigationGroup {
  readonly id: GroupId;
  readonly label: string;
  readonly links: readonly NavigationLink[];
}

const STAFF_LEASING: NavigationGroup = {
  id: "leasing",
  label: "Cho thuê",
  links: [{ path: "/viewings/manage", label: "Lịch xem phòng" }],
};
const PAYMENT_LINKS: readonly NavigationLink[] = [
  { path: "/payments/deposit-receipts", label: "Phiếu thu cọc" },
  { path: "/payments/cash-handovers", label: "Bàn giao tiền mặt" },
];
const STAFF_FINANCE: NavigationGroup = {
  id: "finance",
  label: "Tài chính",
  links: [
    { path: "/staff/billing", label: "Hóa đơn & điện nước" },
    { path: "/pricing", label: "Bảng giá khu trọ" },
    ...PAYMENT_LINKS,
  ],
};
const OWNER_GROUPS: readonly NavigationGroup[] = [
  {
    id: "management",
    label: "Quản lý",
    links: [
      { path: "/owner/users", label: "Tài khoản" },
      { path: "/owner/properties", label: "Khu trọ" },
      { path: "/owner/rooms", label: "Phòng" },
    ],
  },
  {
    ...STAFF_LEASING,
    links: [...STAFF_LEASING.links, { path: "/owner/contracts", label: "Hợp đồng" }],
  },
  {
    ...STAFF_FINANCE,
    links: [
      { path: "/owner/billing", label: "Hóa đơn & điện nước" },
      { path: "/pricing", label: "Bảng giá khu trọ" },
      { path: "/owner/settlements", label: "Quyết toán trả phòng" },
      ...PAYMENT_LINKS,
    ],
  },
];
const STAFF_GROUPS = [STAFF_LEASING, STAFF_FINANCE];

const VIEWING_HISTORY_LINK: NavigationLink = {
  path: "/viewings/my",
  label: "Lịch xem phòng",
  activeSection: "/viewings",
};
const ROLE_LINKS = new Map<string, readonly NavigationLink[]>([
  ["OWNER", [{ path: "/owner", label: "Tổng quan", exact: true }]],
  ["TENANT", [
    { path: "/tenant", label: "Tổng quan", exact: true },
    { path: "/tenant/invoices", label: "Hóa đơn của tôi" },
    { path: "/payments/receipts/me", label: "Biên nhận tiền cọc" },
    VIEWING_HISTORY_LINK,
  ]],
  ["CUSTOMER", [
    { path: "/rooms", label: "Tìm phòng" },
    { path: "/profile", label: "Hồ sơ" },
    { path: "/payments/receipts/me", label: "Biên nhận tiền cọc" },
    VIEWING_HISTORY_LINK,
  ]],
]);

@Component({
  selector: "app-header",
  standalone: true,
  imports: [RouterLink, DatePipe],
  templateUrl: "./app-header.component.html",
  styleUrl: "./app-header.component.css",
})
export class AppHeaderComponent {
  readonly workspace = input(false);
  readonly auth = inject(AuthService);
  private readonly profile = inject(ProfileService);
  private readonly account = signal<{ session: number; userId: string; name: string } | null>(null);
  protected readonly accountRole = computed(() => ACCOUNT_ROLES[this.auth.role() ?? ""] ?? "Tài khoản");
  protected readonly accountName = computed(() => {
    const account = this.account();
    return account?.session === this.auth.activeSessionId() && account.userId === this.auth.userId() ? account.name : "";
  });
  protected readonly accountInitials = computed(() => {
    const words = (this.accountName() || this.accountRole()).split(/\s+/);
    const last = words[words.length - 1];
    return (words.length > 1 ? words[0][0] + last[0] : last[0]).toLocaleUpperCase("vi");
  });
  readonly notifications = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly navigation = viewChild.required<ElementRef<HTMLElement>>("navigation");
  private readonly inlineLinks = viewChild.required<ElementRef<HTMLElement>>("inlineLinks");
  private readonly menu = signal<{ id: MenuId; pinned: boolean } | null>(null);

  readonly logoutRequested = output<void>();
  protected readonly recentNotices = computed(() => this.notifications.items().slice(0, 6));
  protected readonly noticeLoading = signal(false);
  protected readonly noticeError = signal("");
  protected readonly noticeBusy = signal<string | null>(null);
  protected readonly openMenu = computed(() => this.menu()?.id ?? null);
  readonly menuOpen = computed(() => this.openMenu() === "account");
  protected readonly navigationOpen = computed(() => this.openMenu() === "navigation");
  protected readonly compactNavigation = signal(true);
  protected readonly links = computed(() =>
    this.auth.token() ? (ROLE_LINKS.get(this.auth.role() ?? "") ?? []) : [],
  );
  protected readonly groups = computed(() => {
    if (!this.auth.token()) return [];
    switch (this.auth.role()) {
      case "OWNER":
        return OWNER_GROUPS;
      case "STAFF":
        return STAFF_GROUPS;
      default:
        return [];
    }
  });

  readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  private readonly currentPath = computed(() => this.currentUrl().split(/[?#]/)[0]);

  constructor() {
    // Prevent one account seeing a menu left open by the preceding account.
    effect(() => { this.auth.activeSessionId(); this.closeMenu(); });
    effect((onCleanup) => {
      const session = this.auth.activeSessionId();
      const userId = this.auth.userId();
      this.account.set(null);
      if (session === null || !userId) return;
      const request = this.profile.getProfile().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (profile) => {
          if (session === this.auth.activeSessionId() && userId === this.auth.userId() && profile?.id === userId) {
            this.account.set({ session, userId, name: profile.fullName?.trim() || profile.username?.trim() || "" });
          }
        },
        error: () => { /* Keep the role label when the profile is unavailable. */ },
      });
      onCleanup(() => request.unsubscribe());
    });
    this.router.events.pipe(filter(event => event instanceof NavigationEnd), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => { if (this.openMenu() === "notifications") this.closeMenu(); });
    afterNextRender({
      read: () => {
        if (typeof ResizeObserver === "undefined") return;

        const navigation = this.navigation().nativeElement;
        const inlineLinks = this.inlineLinks().nativeElement;
        const observer = new ResizeObserver(() => {
          const needsMenu = inlineLinks.getBoundingClientRect().width >
            navigation.getBoundingClientRect().width;
          if (needsMenu === this.compactNavigation()) return;

          this.compactNavigation.set(needsMenu);
          if (!this.menuOpen()) this.closeMenu();
        });

        observer.observe(navigation);
        observer.observe(inlineLinks);
        this.destroyRef.onDestroy(() => observer.disconnect());
      },
    });
  }

  homeUrl(): string {
    return roleHome(this.auth.role());
  }

  isActive(path: string): boolean {
    const current = this.currentPath();
    return current === path || current.startsWith(`${path}/`);
  }

  protected isCurrentLink(link: NavigationLink): boolean {
    return link.exact ? this.currentPath() === link.path : this.isActive(link.path);
  }

  protected isHighlightedLink(link: NavigationLink): boolean {
    return link.activeSection ? this.isActive(link.activeSection) : this.isCurrentLink(link);
  }

  protected isGroupActive(group: NavigationGroup): boolean {
    return group.links.some((link) => this.isHighlightedLink(link));
  }

  protected openOnHover(id: MenuId, event: PointerEvent): void {
    if (event.pointerType === "mouse" && this.openMenu() !== id) {
      this.menu.set({ id, pinned: false });
    }
  }

  protected closeOnPointerLeave(id: MenuId, event: PointerEvent): void {
    const menu = this.menu();
    const wrapper = event.currentTarget as HTMLElement;
    if (event.pointerType === "mouse" && menu?.id === id && !menu.pinned &&
        !wrapper.contains(wrapper.ownerDocument.activeElement)) {
      this.closeMenu();
    }
  }

  protected toggleMenu(id: MenuId): void {
    this.menu.update((open) => open?.id === id && open.pinned ? null : { id, pinned: true });
  }

  protected toggleNotifications(): void {
    this.toggleMenu("notifications");
    if (this.openMenu() === "notifications") this.refreshNotices();
  }

  protected markAllNoticesRead(): void {
    if (this.noticeLoading() || this.noticeBusy() || this.notifications.markingAll() || !this.notifications.unreadCount()) return;
    const session = this.auth.activeSessionId();
    this.noticeError.set("");
    this.notifications.markAllAsRead().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({error: () => {
      if (session === this.auth.activeSessionId()) this.noticeError.set("Không thể đánh dấu tất cả đã đọc. Vui lòng thử lại.");
    }});
  }

  protected refreshNotices(): void {
    if (this.noticeLoading() || this.noticeBusy() || this.notifications.markingAll()) return;
    const session = this.auth.activeSessionId();
    this.noticeError.set(""); this.noticeLoading.set(true);
    this.notifications.getMine().pipe(takeUntilDestroyed(this.destroyRef),
      finalize(() => this.noticeLoading.set(false)))
      .subscribe({error: () => {
        if (session === this.auth.activeSessionId()) this.noticeError.set("Không tải được thông báo. Vui lòng thử lại.");
      }});
  }

  protected openNotice(item: UserNotification): void {
    if (this.noticeBusy() || this.notifications.markingAll()) return;
    const session = this.auth.activeSessionId();
    const target = notificationTarget(item, this.auth.role()) ?? "/notifications";
    const navigate = () => {
      if (session === null || session !== this.auth.activeSessionId()) return;
      this.closeMenu(); void this.router.navigateByUrl(target);
    };
    if (item.read) { navigate(); return; }
    this.noticeBusy.set(item.id); this.noticeError.set("");
    this.notifications.markAsRead(item.id).pipe(takeUntilDestroyed(this.destroyRef),
      finalize(() => this.noticeBusy.set(null)))
      .subscribe({next: navigate, error: () => {
        if (session === this.auth.activeSessionId()) this.noticeError.set("Không thể đánh dấu đã đọc. Vui lòng thử lại.");
      }});
  }

  closeMenu(): void {
    this.menu.set(null);
    this.noticeError.set("");
  }

  requestLogout(): void {
    this.closeMenu();
    this.logoutRequested.emit();
  }

  @HostListener("document:keydown.escape")
  onEscape(): void {
    const menu = this.openMenu();
    if (!menu) return;

    const wrapper = this.menuWrapper(menu);
    if (wrapper?.contains(wrapper.ownerDocument.activeElement)) {
      wrapper.querySelector<HTMLButtonElement>(":scope > button[aria-controls]")?.focus();
    }
    this.closeMenu();
  }

  @HostListener("document:click", ["$event"])
  onOutsideClick(event: MouseEvent): void {
    const menu = this.openMenu();
    if (menu && !this.menuWrapper(menu)?.contains(event.target as Node)) {
      this.closeMenu();
    }
  }

  private menuWrapper(id: MenuId): HTMLElement | null {
    return this.host.nativeElement.querySelector(`[data-header-menu="${id}"]`);
  }
}
