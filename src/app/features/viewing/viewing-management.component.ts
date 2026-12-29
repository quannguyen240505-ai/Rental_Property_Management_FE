import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, finalize, forkJoin, map, of, switchMap } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { ProfileService } from '../users/profile/profile.service';
import { PropertyService } from '../properties/property.service';
import { PropertyItem } from '../properties/property.model';
import { Viewing, ViewingStatus, VIEWING_LABELS, viewingError } from './viewing.model';
import { RoomService } from '../rooms/room.service';
import { RoomItem } from '../rooms/room.model';
import { ViewingManagementService, ViewingResult } from './viewing-management.service';
import { UserManagementService } from '../users/user-management/user-management.service';
import { HOLD_STATUS_LABELS, RoomHold, holdExpiration, roomHoldError } from './room-hold.model';
import { RoomHoldService } from './room-hold.service';
import { RoomHoldDialogComponent } from './room-hold-dialog.component';
import { viewingDate, viewingDateTime, viewingTimestamp, viewingTimeRange } from './viewing-management-time';

type Filter = 'ALL' | ViewingStatus;

function searchText(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
}

@Component({
  selector: 'app-viewing-management',
  standalone: true,
  imports: [RouterLink, RoomHoldDialogComponent],
  templateUrl: './viewing-management.component.html',
  styleUrl: './viewing-management.component.css',
})
export class ViewingManagementComponent {
  private readonly api = inject(ViewingManagementService);
  private readonly auth = inject(AuthService);
  private readonly profile = inject(ProfileService);
  private readonly properties = inject(PropertyService);
  private readonly roomApi = inject(RoomService);
  private readonly holdApi = inject(RoomHoldService);
  private readonly users = inject(UserManagementService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly holdDialog = viewChild.required(RoomHoldDialogComponent);
  private readonly title = viewChild.required<ElementRef<HTMLHeadingElement>>('title');
  private readonly createdHoldStatus = viewChild<ElementRef<HTMLParagraphElement>>('createdHoldStatus');
  private readonly cancelPrompt = viewChild<ElementRef<HTMLParagraphElement>>('cancelPrompt');
  private readonly resultField = viewChild<ElementRef<HTMLTextAreaElement>>('resultField');
  readonly role = this.auth.role;
  readonly actorId = signal<string | null>(null);
  readonly currentTime = signal(Date.now());
  readonly items = signal<Viewing[]>([]);
  readonly rooms = signal(new Map<string, RoomItem | null>());
  readonly propertyItems = signal<PropertyItem[]>([]);
  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly busy = signal<string | null>(null);
  readonly error = signal('');
  readonly loadError = signal('');
  readonly message = signal('');
  readonly filter = signal<Filter>('ALL');
  readonly propertyFilter = signal('');
  readonly search = signal('');
  readonly editor = signal<string | null>(null);
  readonly cancelId = signal<string | null>(null);
  readonly notes = signal('');
  readonly labels = VIEWING_LABELS;
  readonly holdLabels = HOLD_STATUS_LABELS;
  readonly date = viewingDate;
  readonly dateTime = viewingDateTime;
  readonly timeRange = viewingTimeRange;
  readonly filters: Filter[] = ['ALL', 'REQUESTED', 'CONFIRMED', 'COMPLETED', 'NO_SHOW', 'CANCELLED'];
  readonly metrics = ['ALL', 'REQUESTED', 'CONFIRMED', 'COMPLETED'] as const;
  private readonly names = signal(new Map<string, string>());
  private readonly holdLists = signal(new Map<string, RoomHold[] | null>());
  private readonly confirmedHold = signal<RoomHold | null>(null);
  private readonly holdViewingId = signal<string | null>(null);
  readonly holdBusy = signal(false);
  readonly holdError = signal('');
  readonly createdHoldId = signal<string | null>(null);
  readonly actionsPending = computed(() => this.loading() || this.busy() !== null || this.holdBusy());
  readonly holdViewing = computed(() => this.items().find((item) => item.id === this.holdViewingId()));
  readonly holdDetails = computed(() => {
    const item = this.holdViewing();
    return item
      ? {
          property: this.propertyName(item),
          room: this.roomName(item),
          appointment: viewingDateTime(item.startAt),
          customer: this.customerName(item),
        }
      : null;
  });
  readonly holdDialogBlock = computed(() => {
    const item = this.holdViewing();
    return item && this.isHoldActor(item)
      ? this.holdBlock(item)
      : 'Lịch xem không còn đủ điều kiện giữ phòng.';
  });
  private readonly holdsByViewing = computed(() => {
    const rows = Array.from(this.holdLists().values()).flatMap((holds) => holds ?? []);
    const byViewing = new Map(rows.map((hold) => [hold.viewingId, hold]));
    const recent = this.confirmedHold();
    if (recent && !byViewing.has(recent.viewingId)) byViewing.set(recent.viewingId, recent);
    return byViewing;
  });
  private readonly currentHoldsByRoom = computed(
    () =>
      new Set(
        [...this.holdLists().values()]
          .flatMap((holds) => holds ?? [])
          .filter((hold) => hold.status === 'PENDING_VERIFICATION' || hold.status === 'APPROVED')
          .map((hold) => hold.roomId),
      ),
  );
  private readonly propertiesById = computed(() => new Map(this.propertyItems().map((p) => [p.id, p.name])));
  readonly propertyOptions = computed(() => {
    const options = new Map(this.propertiesById());
    for (const item of this.items()) {
      if (!options.has(item.propertyId)) {
        options.set(item.propertyId, 'Khu trọ · ' + item.propertyId.slice(0, 8));
      }
    }
    return [...options].map(([id, name]) => ({ id, name }));
  });
  private readonly counts = computed(() => {
    const result = {
      ALL: this.items().length,
      REQUESTED: 0,
      CONFIRMED: 0,
      COMPLETED: 0,
      NO_SHOW: 0,
      CANCELLED: 0,
    };
    for (const item of this.items()) result[item.status]++;
    return result;
  });
  private readonly route = inject(ActivatedRoute, { optional: true });
  readonly selectedViewingId = toSignal(
    this.route?.queryParamMap.pipe(map((params) => params.get('viewingId'))) ?? of(null),
    { initialValue: null },
  );
  readonly filtered = computed(() => {
    const query = searchText(this.search().trim());
    const selected = this.selectedViewingId();
    const filter = this.filter();
    const property = this.propertyFilter();
    return this.items().filter((item) => {
      if (selected) return item.id === selected;
      if ((filter !== 'ALL' && item.status !== filter) || (property && item.propertyId !== property))
        return false;
      if (!query) return true;
      const room = this.rooms().get(item.roomId);
      return [
        room?.code,
        room?.title,
        this.propertiesById().get(item.propertyId),
        this.customerName(item),
        item.id,
      ].some((value) => value && searchText(value).includes(query));
    });
  });
  readonly showCreatedHoldBanner = computed(() => {
    const id = this.createdHoldId();
    return !!id && !this.filtered().some((item) => this.holdFor(item)?.id === id);
  });

  constructor() {
    this.load();
    const timer = setInterval(() => this.currentTime.set(Date.now()), 1000);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }
  load(): void {
    if (this.actionsPending()) return;
    this.error.set('');
    this.message.set('');
    this.createdHoldId.set(null);
    this.editor.set(null);
    this.cancelId.set(null);
    this.loadPage();
  }

  private loadPage(recentHold?: RoomHold): void {
    this.loading.set(true);
    this.loadError.set('');
    forkJoin({
      items: this.api
        .list()
        .pipe(
          switchMap((items) => this.readHoldContext(items).pipe(map((context) => ({ items, ...context })))),
        ),
      profile: this.profile.getProfile().pipe(catchError(() => of(null))),
      properties: this.properties.list().pipe(catchError(() => of([]))),
      users: this.role() === 'OWNER' ? this.users.getUsers().pipe(catchError(() => of([]))) : of([]),
    })
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: ({ items: data, profile, properties, users }) => {
          this.items.set(data.items);
          this.actorId.set(profile?.id ?? null);
          this.propertyItems.set(properties);
          this.names.set(new Map(users.map((user) => [user.id, user.fullName])));
          this.rooms.set(new Map(data.rooms));
          this.holdLists.set(new Map(data.holds));
          const knownHolds = recentHold && this.holdLists().get(recentHold.propertyId);
          if (!recentHold || knownHolds) this.confirmedHold.set(null);
          if (!this.propertyOptions().some((p) => p.id === this.propertyFilter()))
            this.propertyFilter.set('');
          this.loaded.set(true);
        },
        error: (err) => {
          this.loaded.set(false);
          this.loadError.set(viewingError(err));
          this.items.set([]);
          this.rooms.set(new Map());
          this.holdLists.set(new Map());
          this.confirmedHold.set(null);
          this.actorId.set(null);
          this.names.set(new Map());
          this.propertyItems.set([]);
        },
      });
  }

  private readHoldContext(items: Viewing[]) {
    const rooms = [...new Set(items.map((item) => item.roomId))].map((id) =>
      this.roomApi.getById(id).pipe(
        catchError(() => of(null)),
        map((room) => [id, room] as const),
      ),
    );
    const holds = [
      ...new Set(items.filter((item) => item.status === 'COMPLETED').map((item) => item.propertyId)),
    ].map((id) =>
      this.holdApi.byProperty(id).pipe(
        catchError((err) => {
          if (this.confirmedHold()?.propertyId === id && (err?.status === 401 || err?.status === 403)) {
            this.confirmedHold.set(null);
          }
          return of(null);
        }),
        map((rows) => [id, rows] as const),
      ),
    );
    return forkJoin({
      rooms: rooms.length ? forkJoin(rooms) : of([]),
      holds: holds.length ? forkJoin(holds) : of([]),
    });
  }

  filterLabel(status: Filter): string {
    return status === 'ALL' ? 'Tất cả' : this.labels[status];
  }
  count(status: Filter): number {
    return this.counts()[status];
  }
  resetFilters(): void {
    this.filter.set('ALL');
    this.propertyFilter.set('');
    this.search.set('');
  }
  propertyName(item: Viewing): string {
    return this.propertiesById().get(item.propertyId) || 'Chưa có tên khu trọ';
  }
  roomName(item: Viewing): string {
    const r = this.rooms().get(item.roomId);
    if (!r) return 'Chưa có tên phòng';
    if (r.code && r.title && r.code !== r.title) {
      return r.code + ' - ' + r.title;
    }
    return r.title || r.code || 'Chưa có tên phòng';
  }
  customerName(item: Viewing): string | null {
    return this.role() === 'OWNER' ? this.names().get(item.customerId) || null : null;
  }
  staffName(item: Viewing): string {
    if (!item.staffId) return 'Chưa tiếp nhận';
    if (item.staffId === this.actorId()) return 'Bạn';
    return (this.role() === 'OWNER' && this.names().get(item.staffId)) || 'Đã có người tiếp nhận';
  }
  private beforeStart(item: Viewing, now: number): boolean {
    const start = viewingTimestamp(item.startAt);
    return Number.isFinite(start) && now < start;
  }
  isManager(): boolean {
    return this.role() === 'OWNER' || this.role() === 'STAFF';
  }
  canClaim(item: Viewing, now = this.currentTime()): boolean {
    return this.isManager() && item.status === 'REQUESTED' && this.beforeStart(item, now);
  }
  canCancelManaged(item: Viewing, now = this.currentTime()): boolean {
    return (
      this.isManager() &&
      (item.status === 'REQUESTED' ||
        (item.status === 'CONFIRMED' &&
          this.beforeStart(item, now) &&
          (this.role() === 'OWNER' || (!!this.actorId() && item.staffId === this.actorId()))))
    );
  }
  askCancel(item: Viewing): void {
    if (this.actionsPending() || !this.canCancelManaged(item, Date.now())) return;
    this.editor.set(null);
    this.cancelId.set(item.id);
    this.error.set('');
    this.message.set('');
    afterNextRender({ write: () => this.cancelPrompt()?.nativeElement.focus() }, { injector: this.injector });
  }
  cancelManaged(item: Viewing): void {
    if (this.actionsPending() || this.cancelId() !== item.id || !this.canCancelManaged(item, Date.now()))
      return;
    this.busy.set(item.id);
    this.error.set('');
    this.message.set('');
    this.api
      .cancel(item.id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(null)),
      )
      .subscribe({
        next: (updated) => this.apply(updated, 'Đã hủy lịch xem phòng.'),
        error: (err) => this.error.set(viewingError(err)),
      });
  }
  canManageResult(item: Viewing): boolean {
    return (
      item.status === 'CONFIRMED' &&
      (this.role() === 'OWNER' ||
        (this.role() === 'STAFF' && !!this.actorId() && item.staffId === this.actorId()))
    );
  }

  canFinish(item: Viewing, result: ViewingResult = 'COMPLETED', now = this.currentTime()): boolean {
    if (!this.canManageResult(item)) return false;

    const value = result === 'NO_SHOW' ? item.endAt : item.startAt;
    const deadline = viewingTimestamp(value);

    return Number.isFinite(deadline) && now >= deadline;
  }
  openResult(item: Viewing): void {
    if (this.actionsPending() || !this.canFinish(item, 'COMPLETED', Date.now())) return;
    this.cancelId.set(null);
    this.editor.set(item.id);
    this.notes.set('');
    this.error.set('');
    this.message.set('');
    afterNextRender({ write: () => this.resultField()?.nativeElement.focus() }, { injector: this.injector });
  }
  claim(item: Viewing): void {
    if (this.actionsPending() || !this.canClaim(item, Date.now())) return;
    this.editor.set(null);
    this.cancelId.set(null);
    this.busy.set(item.id);
    this.error.set('');
    this.message.set('');
    this.api
      .claim(item.id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(null)),
      )
      .subscribe({
        next: (updated) => this.apply(updated, 'Đã tiếp nhận lịch xem phòng.'),
        error: (err) => this.error.set(viewingError(err)),
      });
  }
  finish(item: Viewing, result: ViewingResult): void {
    if (this.actionsPending() || !this.canFinish(item, result, Date.now()) || this.editor() !== item.id)
      return;
    if (this.notes().length > 1000) {
      this.error.set('Ghi chú tối đa 1000 ký tự.');
      return;
    }
    this.busy.set(item.id);
    this.error.set('');
    this.message.set('');
    this.api
      .finish(item.id, result, this.notes().trim())
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(null)),
      )
      .subscribe({
        next: (updated) => {
          this.apply(updated, 'Đã cập nhật kết quả xem phòng.');
          if (updated.status === 'COMPLETED') this.refreshCompletedViewing(updated);
        },
        error: (err) => this.error.set(viewingError(err)),
      });
  }

  private refreshCompletedViewing(item: Viewing): void {
    this.loading.set(true);
    this.readHoldContext([item])
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loading.set(false)),
      )
      .subscribe(({ rooms, holds }) => {
        this.rooms.update((existing) => new Map([...existing, ...rooms]));
        this.holdLists.update((existing) => new Map([...existing, ...holds]));
      });
  }

  holdFor(item: Viewing): RoomHold | undefined {
    return this.isManager() ? this.holdsByViewing().get(item.id) : undefined;
  }

  holdListUnavailable(item: Viewing): boolean {
    return item.status === 'COMPLETED' && !this.holdLists().get(item.propertyId);
  }

  isHoldActor(item: Viewing): boolean {
    return (
      item.status === 'COMPLETED' &&
      (this.role() === 'OWNER' ||
        (this.role() === 'STAFF' && !!this.actorId() && item.staffId === this.actorId()))
    );
  }

  holdBlock(item: Viewing): string {
    if (this.holdFor(item)) return 'Lịch xem này đã có lượt giữ phòng.';
    if (this.holdListUnavailable(item)) return 'Chưa kiểm tra được lượt giữ phòng. Vui lòng tải lại.';
    const room = this.rooms().get(item.roomId);
    if (!room) return 'Chưa kiểm tra được trạng thái phòng. Vui lòng tải lại.';
    if (room.status !== 'AVAILABLE' || this.currentHoldsByRoom().has(item.roomId))
      return 'Phòng hiện không còn trống để giữ.';
    return '';
  }

  isPastHoldDeadline(hold: RoomHold): boolean {
    return (
      (hold.status === 'PENDING_VERIFICATION' || hold.status === 'APPROVED') &&
      viewingTimestamp(hold.expiresAt) <= this.currentTime()
    );
  }

  canContinueToDeposit(hold: RoomHold): boolean {
    return (
      this.isManager() &&
      viewingTimestamp(hold.expiresAt) > this.currentTime() &&
      ((hold.status === 'PENDING_VERIFICATION' && hold.roomStatus === 'RESERVED_PENDING') ||
        (this.role() === 'OWNER' && hold.status === 'APPROVED' && hold.roomStatus === 'RESERVED'))
    );
  }

  openHold(id: string): void {
    const item = this.items().find((viewing) => viewing.id === id);
    if (this.actionsPending() || !item || !this.isHoldActor(item) || this.holdBlock(item)) return;
    this.holdViewingId.set(id);
    this.holdError.set('');
    this.currentTime.set(Date.now());
    this.holdDialog().open();
  }

  dismissHold(): void {
    this.holdViewingId.set(null);
    this.holdError.set('');
  }

  createHold(hours: number): void {
    const item = this.holdViewing();
    if (this.actionsPending() || !item || !this.isHoldActor(item) || this.holdBlock(item)) return;
    const expiresAt = holdExpiration(hours, Date.now());
    if (!expiresAt) {
      this.holdError.set('Vui lòng chọn thời hạn giữ phòng hợp lệ.');
      return;
    }
    this.holdBusy.set(true);
    this.holdError.set('');
    this.error.set('');
    this.message.set('');
    this.createdHoldId.set(null);
    this.holdApi
      .create({ viewingId: item.id, receiptReference: null, expiresAt })
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.holdBusy.set(false)),
      )
      .subscribe({
        next: (hold) => {
          this.confirmedHold.set(hold);
          this.createdHoldId.set(hold.id);
          this.holdDialog().close();
          this.dismissHold();
          afterNextRender(
            { write: () => (this.createdHoldStatus()?.nativeElement ?? this.title().nativeElement).focus() },
            { injector: this.injector },
          );
          this.loadPage(hold);
        },
        error: (err) => {
          this.holdError.set(roomHoldError(err));
          if (err?.status !== 400 && err?.status !== 401) this.loadPage();
        },
      });
  }
  private apply(updated: Viewing, message: string): void {
    this.items.update((items) => items.map((v) => (v.id === updated.id ? updated : v)));
    this.editor.set(null);
    this.cancelId.set(null);
    this.notes.set('');
    this.message.set(message);
  }
}
