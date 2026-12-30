import { Component, DestroyRef, computed, inject, signal } from "@angular/core";
import {
  NavigationEnd,
  PRIMARY_OUTLET,
  Router,
  RouterOutlet,
} from "@angular/router";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { EMPTY, catchError, filter, map, merge, switchMap, timer } from "rxjs";

import { AuthService } from "./core/auth/auth.service";
import { AppHeaderComponent } from "./core/layouts/app-header/app-header.component";
import { AiAssistantComponent } from "./features/ai-assistant/ai-assistant.component";
import { NotificationService } from "./features/notifications/notification.service";

@Component({
  selector: "app-root",
  standalone: true,
  imports: [RouterOutlet, AppHeaderComponent, AiAssistantComponent],
  template: `
    @if (showHeader()) {
      <app-header [workspace]="workspaceNavigation()" [class.workspace-header]="workspaceNavigation()" (logoutRequested)="logout()" />
    }
    <main
      class="app-main"
      [class.app-main--workspace]="workspaceNavigation()"
      [class.app-main--auth]="isLoginPage()"
      [class.app-main--full-width]="isFullWidthPage()"
    >
      <router-outlet />
    </main>
    @for (session of assistantSessions(); track session.id) {
      <app-ai-assistant [sessionId]="session.id" />
    }
  `,
  styleUrl: "./app.component.css",
})
export class AppComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly notifications = inject(NotificationService);
  private readonly loggingOut = signal(false);

  readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  // Key the widget by login so even a direct switch between accounts destroys the old chat.
  protected readonly assistantSessions = computed(() => {
    const sessionId = this.auth.activeSessionId();
    return sessionId === null || this.loggingOut() || this.isLoginPage()
      ? []
      : [{ id: sessionId }];
  });

  constructor() {
    // Keep the existing notification polling behavior while the shell is refactored.
    merge(
      timer(0, 30_000),
      this.router.events.pipe(
        filter(
          (event): event is NavigationEnd => event instanceof NavigationEnd,
        ),
      ),
    )
      .pipe(
        switchMap(() => {
          if (!this.auth.isAuthenticated()) {
            this.notifications.clearUnreadCount();
            return EMPTY;
          }
          return this.notifications.getMine().pipe(catchError(() => EMPTY));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  isLoginPage(): boolean {
    const primaryRoute = this.router.parseUrl(this.currentUrl()).root.children[
      PRIMARY_OUTLET
    ];
    const path = primaryRoute?.segments[0]?.path ?? "";
    return ["login", "register", "forgot-password", "reset-password"].includes(
      path,
    );
  }

  /** Expanded layout is shared by every private dashboard and notifications. */
  isPublicPage(): boolean {
    const path = this.currentUrl().split('?')[0].split('#')[0];
    return path === '/rooms' || path.startsWith('/rooms/');
  }

  /** Public landing keeps its guest header only until a session exists. */
  showHeader(): boolean {
    return !this.isLoginPage() && (!this.isPublicPage() || !!this.auth.token());
  }

  workspaceNavigation(): boolean {
    const role = this.auth.role();
    if (!this.auth.token() || (role !== "OWNER" && role !== "STAFF")) return false;
    const path = this.currentUrl().split(/[?#]/)[0];
    return ["/owner", "/staff", "/viewings/manage", "/payments", "/pricing", "/profile", "/notifications"]
      .some((section) => path === section || path.startsWith(section + "/"));
  }

  isFullWidthPage(): boolean {
    if (this.isPublicPage()) return true;
    const path = this.currentUrl().split("?")[0];
    return (
      path === "/viewings/manage" ||
      path === "/payments/deposit-receipts" ||
      path === "/payments/receipts/me" ||
      ["/owner", "/tenant", "/notifications"].some(
        (prefix) => path === prefix || path.startsWith(`${prefix}/`),
      )
    );
  }

  logout(): void {
    this.loggingOut.set(true);
    this.auth.logoutFromServer().subscribe({
      next: () => this.finishLogout(),
      error: () => this.finishLogout(),
    });
  }

  private finishLogout(): void {
    this.auth.logout();
    this.loggingOut.set(false);
    this.notifications.clearUnreadCount();
    void this.router.navigateByUrl("/login", { replaceUrl: true });
  }
}
