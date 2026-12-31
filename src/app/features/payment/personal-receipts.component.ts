import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { catchError, of, Subscription } from "rxjs";
import { AuthService } from "../../core/auth/auth.service";
import { formatVnd } from "../../shared/vnd-money.directive";
import { ViewingRoom } from "../viewing/viewing.model";
import { ViewingService } from "../viewing/viewing.service";
import { paymentDate, receiptStatusLabel } from "./deposit-receipts.presentation";
import { CustomerReceipt, PaymentService } from "./payment.service";

const confirmableStatuses = new Set([
  "REPORTED",
  "CUSTOMER_CONFIRMED",
  "OWNER_VERIFIED",
  "RECONCILED",
  "TRANSFERRED",
]);

function awaitsCashConfirmation(row: CustomerReceipt): boolean {
  return (
    row.customerConfirmed === false &&
    row.receipt.paymentMethod === "CASH" &&
    (row.contractId ? row.receipt.status === "REPORTED" : confirmableStatuses.has(row.receipt.status))
  );
}

@Component({
  selector: "app-personal-receipts",
  standalone: true,
  templateUrl: "./personal-receipts.component.html",
  styleUrl: "./personal-receipts.component.css",
})
export class PersonalReceiptsComponent {
  private readonly auth = inject(AuthService);
  private readonly payment = inject(PaymentService);
  private readonly directory = inject(ViewingService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>("confirmationDialog");
  private readonly feedback = viewChild<ElementRef<HTMLParagraphElement>>("feedback");

  readonly role = this.auth.role;
  private readonly session = computed(() => {
    const role = this.role();
    const version = this.auth.activeSessionId();
    return version !== null && (role === "CUSTOMER" || role === "TENANT")
      ? JSON.stringify([version, role, this.auth.token(), this.auth.userId()])
      : null;
  });
  private readonly records = signal<{ session: string; rows: CustomerReceipt[] } | null>(null);
  private readonly rooms = signal(new Map<string, ViewingRoom>());
  private readonly acknowledged = new Set<string>();
  private readRequest?: Subscription;
  private writeRequest?: Subscription;
  private roomRequest?: Subscription;
  private readonly selectedId = signal<string | null>(null);

  readonly receipts = computed(() => {
    const saved = this.records();
    return saved && saved.session === this.session() ? saved.rows : [];
  });
  readonly loaded = computed(() => this.records()?.session === this.session());
  readonly loading = signal(false);
  readonly submitting = signal(false);
  readonly error = signal("");
  readonly message = signal("");
  readonly dialogError = signal("");
  readonly checked = signal(false);
  readonly selected = computed(() => this.receipts().find((row) => row.receipt.id === this.selectedId()));
  readonly canSubmit = computed(() => {
    const row = this.selected();
    return (
      !!row &&
      this.showConfirm(row) &&
      this.checked() &&
      !this.submitting() &&
      !this.loading() &&
      !this.error()
    );
  });
  readonly summary = computed(() => {
    const rows = this.receipts();
    return {
      total: rows.length,
      pending: rows.filter(awaitsCashConfirmation).length,
      verified: rows.filter(({ receipt }) => receipt.status === "OWNER_VERIFIED").length,
    };
  });
  readonly sections = computed(() => {
    const rows = this.receipts();
    const needsAction = this.role() === "CUSTOMER" ? rows.filter(awaitsCashConfirmation) : [];
    const history = this.role() === "CUSTOMER" ? rows.filter((row) => !awaitsCashConfirmation(row)) : rows;
    return [
      { id: "action-receipts", title: "Cần bạn xác nhận", rows: needsAction },
      { id: "receipt-history", title: "Lịch sử biên nhận", rows: history },
    ].filter(({ rows }) => rows.length);
  });
  readonly money = formatVnd;
  readonly date = paymentDate;

  constructor() {
    let previous = this.session();
    this.reload();
    effect(() => {
      const current = this.session();
      if (current === previous) return;
      previous = current;
      untracked(() => {
        this.readRequest?.unsubscribe();
        this.writeRequest?.unsubscribe();
        this.roomRequest?.unsubscribe();
        this.loading.set(false);
        this.submitting.set(false);
        this.records.set(null);
        this.rooms.set(new Map());
        this.acknowledged.clear();
        this.error.set("");
        this.message.set("");
        this.closeConfirmation();
        this.reload();
      });
    });
  }

  roomFor(row: CustomerReceipt): ViewingRoom | undefined {
    const room = this.rooms().get(row.receipt.roomId);
    return room?.propertyId === row.receipt.propertyId ? room : undefined;
  }

  method(method: string): string {
    if (method === "CASH") return "Tiền mặt";
    if (method === "BANK_TRANSFER") return "Chuyển khoản";
    return "Chưa rõ phương thức";
  }

  statusLabel(row: CustomerReceipt): string {
    if (row.contractId && row.receipt.status === "REPORTED") {
      return awaitsCashConfirmation(row) ? "Chờ xác nhận giao tiền" : "Chờ chủ trọ xác minh";
    }
    return row.receipt.status === "CUSTOMER_CONFIRMED" && !row.customerConfirmed
      ? "Chờ xác nhận giao tiền"
      : receiptStatusLabel(row.receipt.status);
  }

  showConfirm(row: CustomerReceipt): boolean {
    return this.role() === "CUSTOMER" && awaitsCashConfirmation(row);
  }

  reload(): void {
    const session = this.session();
    if (!session || this.loading() || this.submitting()) return;
    this.message.set("");
    this.load(session);
  }

  private load(session: string, reconcileId?: string): void {
    this.loading.set(true);
    this.error.set("");
    this.readRequest = this.payment
      .myReceipts()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          if (session !== this.session()) return;
          const current = rows.map((row) =>
            this.acknowledged.has(row.receipt.id) && !row.customerConfirmed
              ? { ...row, customerConfirmed: true }
              : row,
          );
          this.records.set({ session, rows: current });
          this.loading.set(false);
          this.loadPublicRooms(current, session);
          if (
            reconcileId &&
            this.selectedId() === reconcileId &&
            current.some((row) => row.receipt.id === reconcileId && row.customerConfirmed)
          ) {
            this.acknowledged.add(reconcileId);
            this.showSuccess("Biên nhận đã ghi nhận xác nhận giao tiền mặt của bạn.");
          }
        },
        error: (err) => {
          if (session !== this.session()) return;
          this.loading.set(false);
          if (err.status === 401 || err.status === 403) {
            this.records.set(null);
            this.rooms.set(new Map());
            this.roomRequest?.unsubscribe();
          }
          this.error.set(
            err.status === 403
              ? "Tài khoản hiện tại không có quyền xem danh sách biên nhận."
              : "Không tải được biên nhận. Vui lòng tải lại để kiểm tra trạng thái mới nhất.",
          );
        },
      });
  }

  private loadPublicRooms(rows: CustomerReceipt[], session: string): void {
    this.roomRequest?.unsubscribe();
    if (!rows.some(({ receipt }) => receipt.roomId && receipt.propertyId)) {
      this.rooms.set(new Map());
      return;
    }
    this.roomRequest = this.directory
      .publicRooms()
      .pipe(
        catchError(() => of([])),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((rooms) => {
        if (session !== this.session()) return;
        const allowed = new Map(rows.map(({ receipt }) => [receipt.roomId, receipt.propertyId]));
        this.rooms.set(
          new Map(
            rooms.filter((room) => allowed.get(room.id) === room.propertyId).map((room) => [room.id, room]),
          ),
        );
      });
  }

  openConfirmation(id: string): void {
    const row = this.receipts().find(({ receipt }) => receipt.id === id);
    if (
      !this.session() ||
      this.loading() ||
      this.submitting() ||
      this.error() ||
      !row ||
      !this.showConfirm(row)
    )
      return;
    const modal = this.dialog()?.nativeElement;
    if (!modal || modal.open) return;
    this.selectedId.set(id);
    this.checked.set(false);
    this.dialogError.set("");
    this.message.set("");
    modal.showModal();
  }

  onCancel(event: Event): void {
    if (this.submitting()) event.preventDefault();
  }

  dismiss(): void {
    if (!this.submitting()) this.closeConfirmation();
  }

  resetConfirmation(): void {
    if (this.dialog()?.nativeElement.open) return;
    this.selectedId.set(null);
    this.checked.set(false);
    this.dialogError.set("");
  }

  private closeConfirmation(): void {
    const modal = this.dialog()?.nativeElement;
    if (modal?.open) modal.close();
    this.resetConfirmation();
  }

  retryStatus(): void {
    const session = this.session();
    const id = this.selectedId();
    if (!session || !id || this.loading() || this.submitting()) return;
    this.load(session, id);
  }

  confirm(event: Event): void {
    event.preventDefault();
    const session = this.session();
    const row = this.selected();
    if (!session || !row || !this.canSubmit() || !this.dialog()?.nativeElement.open) return;
    const id = row.receipt.id;
    this.submitting.set(true);
    this.dialogError.set("");
    const request = row.contractId ? this.payment.confirmTopupCash(id) : this.payment.confirmCash(id);
    this.writeRequest = request
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          if (session !== this.session()) return;
          this.submitting.set(false);
          if (updated?.receipt?.id !== id || updated.contractId !== row.contractId || updated.customerConfirmed !== true) {
            this.checkAfterError(
              session,
              id,
              "Chưa xác định được kết quả. Hãy kiểm tra trạng thái trước khi thử lại.",
            );
            return;
          }
          this.acknowledged.add(id);
          this.records.set({
            session,
            rows: this.receipts().map((item) => (item.receipt.id === id ? updated : item)),
          });
          this.showSuccess("Đã ghi nhận xác nhận giao tiền mặt của bạn.");
          this.load(session);
        },
        error: (err) => {
          if (session !== this.session()) return;
          this.submitting.set(false);
          const message =
            err.status === 409
              ? "Biên nhận đã đổi trạng thái hoặc không còn cho phép xác nhận."
              : err.status === 403
                ? "Tài khoản không có quyền xác nhận biên nhận này."
                : err.status === 404
                  ? "Không tìm thấy biên nhận trong tài khoản hiện tại."
                  : "Chưa xác định được kết quả xác nhận. Hãy kiểm tra trạng thái trước khi thử lại.";
          this.checkAfterError(session, id, message);
        },
      });
  }

  private checkAfterError(session: string, id: string, message: string): void {
    this.checked.set(false);
    this.dialogError.set(message);
    this.load(session, id);
  }

  private showSuccess(message: string): void {
    this.closeConfirmation();
    this.message.set(message);
    afterNextRender({ write: () => this.feedback()?.nativeElement.focus() }, { injector: this.injector });
  }
}
