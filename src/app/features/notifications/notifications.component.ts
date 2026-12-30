import { DatePipe } from "@angular/common";
import { HttpErrorResponse } from "@angular/common/http";
import { Router } from "@angular/router";
import { AuthService } from "../../core/auth/auth.service";
import { notificationTarget } from "./notification-target";
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { finalize } from "rxjs";
import { UserNotification, NotificationCategory } from "./notification.model";
import { NotificationService } from "./notification.service";
import { UiButtonComponent } from "../../shared/ui/button/ui-button.component";
import { UiBadgeComponent } from "../../shared/ui/badge/ui-badge.component";

type DisplayFilter = "all" | "unread";

const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  SYSTEM: "Hệ thống",
  PROPERTY: "Khu trọ",
  RENTAL: "Hợp đồng",
  BILLING: "Hóa đơn",
  PAYMENT: "Thanh toán",
};

@Component({
  selector: "app-notifications",
  standalone: true,
  imports: [DatePipe, UiButtonComponent, UiBadgeComponent],
  templateUrl: "./notifications.component.html",
  styleUrl: "./notifications.component.css",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationsComponent implements OnInit {
  private readonly api = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly notifications = this.api.items;
  readonly loading = signal(false);
  readonly busyId = signal<string | null>(null);
  readonly error = signal("");
  readonly actionError = signal("");
  readonly filter = signal<DisplayFilter>("all");

  readonly unreadCount = this.api.unreadCount;
  readonly markingAll = this.api.markingAll;
  readonly visible = computed(() =>
    this.filter() === "unread"
      ? this.notifications().filter((item) => !item.read)
      : this.notifications(),
  );

  ngOnInit(): void {
    this.reload();
  }

  markAllRead(): void {
    if (this.loading() || this.busyId() || this.markingAll() || !this.unreadCount()) return;
    const session = this.auth.activeSessionId();
    this.actionError.set("");
    this.api.markAllAsRead().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      error: (error: HttpErrorResponse) => {
        if (session === this.auth.activeSessionId()) this.actionError.set(this.describeError(error));
      },
    });
  }

  reload(): void {
    if (this.loading() || this.busyId() || this.markingAll()) return;
    this.loading.set(true);
    this.error.set("");
    this.actionError.set("");

    this.api
      .getMine()
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        error: (error: HttpErrorResponse) =>
          this.error.set(this.describeError(error)),
      });
  }

  setFilter(value: DisplayFilter): void {
    this.filter.set(value);
    this.actionError.set("");
  }

  viewingTarget(item: UserNotification): string | null {
    return notificationTarget(item, this.auth.role());
  }

  openViewing(item: UserNotification): void {
    if (this.busyId() || this.loading() || this.markingAll()) return;
    const target = this.viewingTarget(item);
    const session = this.auth.activeSessionId();
    if (!target || session === null) return;
    const navigate = () => {
      if (session === this.auth.activeSessionId()) void this.router.navigateByUrl(target);
    };
    if (item.read) navigate(); else this.markRead(item, navigate);
  }

  markRead(item: UserNotification, onRead?: () => void): void {
    if (item.read || this.busyId() || this.loading() || this.markingAll()) return;
    this.busyId.set(item.id);
    this.actionError.set("");

    this.api
      .markAsRead(item.id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busyId.set(null)),
      )
      .subscribe({
        next: (updated) => { if (updated.read) onRead?.(); },
        error: (error: HttpErrorResponse) =>
          this.actionError.set(this.describeError(error)),
      });
  }

  categoryLabel(category: NotificationCategory): string {
    return CATEGORY_LABELS[category] ?? "Thông báo";
  }

  private describeError(error: HttpErrorResponse): string {
    if (error.status === 0)
      return "Không thể kết nối máy chủ. Vui lòng thử lại.";
    if (error.status === 401)
      return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
    if (error.status === 403)
      return "Bạn không có quyền thực hiện thao tác này.";
    if (error.status === 404)
      return "Thông báo không tồn tại hoặc không thuộc tài khoản của bạn.";
    if (error.status === 502 || error.status === 503)
      return "Dịch vụ thông báo đang tạm gián đoạn. Vui lòng thử lại.";
    return "Không thể xử lý thông báo. Vui lòng thử lại.";
  }
}
