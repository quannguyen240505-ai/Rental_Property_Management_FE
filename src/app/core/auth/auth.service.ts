import { HttpClient } from "@angular/common/http";
import { DestroyRef, Injectable, inject, signal } from "@angular/core";
import { Subject } from "rxjs";
import { tap } from "rxjs";

export interface LoginResponse {
  accessToken: string;
  tokenType: string;
  expiresAt: string;
  role: string;
  userId: string;
}

@Injectable({ providedIn: "root" })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);

  /** Only automatic expiration / revoked sessions emit this event. */
  readonly sessionExpired$ = new Subject<void>();
  private expiryTimer: ReturnType<typeof setTimeout> | null = null;

  readonly token = signal<string | null>(sessionStorage.getItem("accessToken"));

  readonly role = signal<string | null>(sessionStorage.getItem("role"));
  readonly userId = signal<string | null>(sessionStorage.getItem("userId"));

  private readonly expiresAt = signal<string | null>(
    sessionStorage.getItem("expiresAt"),
  );
  private readonly sessionVersion = signal(0);

  constructor() {
    this.isAuthenticated();
    this.scheduleExpiry();
    this.destroyRef.onDestroy(() => this.clearExpiryTimer());
  }

  login(username: string, password: string) {
    return this.http
      .post<LoginResponse>("/api/auth/login", {
        username,
        password,
      })
      .pipe(tap((response) => this.saveSession(response)));
  }

  linkGoogle(idToken: string) {
    return this.http.post<{ message: string }>("/api/auth/google/link", {
      idToken,
    });
  }

  googleLogin(idToken: string) {
    return this.http
      .post<LoginResponse>("/api/auth/google", {
        idToken,
      })
      .pipe(tap((response) => this.saveSession(response)));
  }

  private saveSession(response: LoginResponse): void {
    sessionStorage.setItem("accessToken", response.accessToken);
    sessionStorage.setItem("role", response.role);
    sessionStorage.setItem("expiresAt", response.expiresAt);
    sessionStorage.setItem("userId", response.userId);

    localStorage.removeItem("accessToken");
    localStorage.removeItem("role");

    this.token.set(response.accessToken);
    this.role.set(response.role);
    this.userId.set(response.userId);
    this.expiresAt.set(response.expiresAt);
    this.sessionVersion.update((version) => version + 1);

    this.scheduleExpiry();
  }

  /** Local identity for state that must be discarded when a login is replaced. */
  activeSessionId(): number | null {
    return this.token() && this.expiryTime() > Date.now()
      ? this.sessionVersion()
      : null;
  }

  private expiryTime(): number {
    return Date.parse(this.expiresAt() ?? "");
  }

  isAuthenticated(): boolean {
    const token = this.token();
    const expiryTime = this.expiryTime();

    if (
      !token ||
      !Number.isFinite(expiryTime) ||
      expiryTime <= Date.now()
    ) {
      if (token && Number.isFinite(expiryTime) && expiryTime <= Date.now()) {
        this.expireSession();
      } else {
        this.logout();
      }
      return false;
    }

    return true;
  }

  /** Called when expiry time is reached or a request proves the session invalid. */
  expireSession(): void {
    if (!this.token()) return; // Prevent repeated 401 redirects.
    this.logout();
    this.sessionExpired$.next();
  }

  private clearExpiryTimer(): void {
    if (this.expiryTimer !== null) {
      clearTimeout(this.expiryTimer);
      this.expiryTimer = null;
    }
  }

  private scheduleExpiry(): void {
    this.clearExpiryTimer();
    const expiry = this.expiresAt();
    if (!this.token() || !expiry) return;
    const remaining = Date.parse(expiry) - Date.now();
    if (!Number.isFinite(remaining) || remaining <= 0) {
      this.expireSession();
      return;
    }
    // setTimeout only accepts a signed 32-bit millisecond duration.
    this.expiryTimer = setTimeout(
      () => {
        this.expiryTimer = null;
        if (this.isAuthenticated()) this.scheduleExpiry();
      },
      Math.min(remaining, 2_147_483_647),
    );
  }

  // Yêu cầu Backend thu hồi JWT.
  logoutFromServer() {
    return this.http.post<void>("/api/auth/logout", {});
  }

  // Xóa trạng thái đăng nhập phía trình duyệt.
  logout(): void {
    this.clearExpiryTimer();
    for (const key of ["accessToken", "role", "expiresAt", "userId"]) {
      sessionStorage.removeItem(key);
      localStorage.removeItem(key);
    }

    this.token.set(null);
    this.role.set(null);
    this.userId.set(null);
    this.expiresAt.set(null);
  }
}
