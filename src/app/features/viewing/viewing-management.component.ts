import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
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

type Filter = 'ALL' | ViewingStatus;
@Component({
  selector: 'app-viewing-management', standalone: true, imports: [RouterLink],
  templateUrl: './viewing-management.component.html',
  styleUrls: ['./viewing.css', './viewing-management.component.css'],
})
export class ViewingManagementComponent {
  private readonly api = inject(ViewingManagementService);
  private readonly auth = inject(AuthService);
  private readonly profile = inject(ProfileService);
  private readonly properties = inject(PropertyService);
  private readonly roomApi = inject(RoomService);
  private readonly destroyRef = inject(DestroyRef);
  readonly role = this.auth.role;
  readonly actorId = signal<string | null>(null);
  readonly currentTime = signal(Date.now());
  readonly items = signal<Viewing[]>([]);
  readonly rooms = signal<RoomItem[]>([]);
  readonly propertyItems = signal<PropertyItem[]>([]);
  readonly loading = signal(false);
  readonly busy = signal<string | null>(null);
  readonly error = signal('');
  readonly message = signal('');
  readonly filter = signal<Filter>('ALL');
  readonly propertyFilter = signal('');
  readonly editor = signal<string | null>(null);
  readonly cancelId = signal<string | null>(null);
  readonly notes = signal('');
  readonly labels = VIEWING_LABELS;
  readonly filters: Filter[] = ['ALL', 'REQUESTED', 'CONFIRMED', 'COMPLETED', 'NO_SHOW', 'CANCELLED'];
  private readonly route = inject(ActivatedRoute, {optional:true});
  readonly selectedViewingId = toSignal(this.route?.queryParamMap.pipe(map(params => params.get('viewingId'))) ?? of(null), {initialValue:null});
  readonly filtered = computed(() => this.items().filter(v => this.selectedViewingId()
    ? v.id === this.selectedViewingId()
    : (this.filter() === 'ALL' || v.status === this.filter()) &&
      (!this.propertyFilter() || v.propertyId === this.propertyFilter())));
  constructor() {
    this.load();
    const timer = setInterval(() => this.currentTime.set(Date.now()), 1000);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }
  load(): void {
    if (this.loading() || this.busy()) return;
    this.loading.set(true); this.error.set(''); this.message.set(''); this.editor.set(null); this.cancelId.set(null);
    this.actorId.set(null); this.items.set([]); this.rooms.set([]); this.propertyItems.set([]);
    forkJoin({
      items: this.api.list(),
      profile: this.profile.getProfile().pipe(catchError(() => of(null))),
      properties: this.properties.list().pipe(catchError(() => of([]))),
    }).pipe(
      switchMap(data => {
        const ids = [...new Set(data.items.map(v => v.roomId))];

        const rooms$ = ids.length
          ? forkJoin(ids.map(id =>
              this.roomApi.getById(id).pipe(catchError(() => of(null)))))
          : of([]);

        return rooms$.pipe(map(rooms => ({
          ...data,
          rooms: rooms.filter((r): r is RoomItem => r !== null),
        })));
      }),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading.set(false)),
    )
      .subscribe({ next: data => {
        this.items.set(data.items); this.actorId.set(data.profile?.id ?? null);
        this.propertyItems.set(data.properties); this.rooms.set(data.rooms);
        if (!data.properties.some(p => p.id === this.propertyFilter())) this.propertyFilter.set('');
      }, error: err => this.error.set(viewingError(err)) });
  }
  filterLabel(status: Filter): string { return status === 'ALL' ? 'Tất cả' : this.labels[status]; }
  count(status: Filter): number { return this.items().filter(v => status === 'ALL' || v.status === status).length; }
  propertyName(item: Viewing): string {
    return this.propertyItems().find(p => p.id === item.propertyId)?.name ||
      'Khu trọ ' + item.propertyId.slice(0, 8);
  }
  roomName(item: Viewing): string {
    const r = this.rooms().find(room => room.id === item.roomId);
    if (!r) return 'Phòng ' + item.roomId.slice(0, 8);
    if (r.code && r.title && r.code !== r.title) {
      return r.code + ' - ' + r.title;
    }
    return r.title || r.code || 'Phòng ' + item.roomId.slice(0, 8);
  }
  displayTime(value: string): string { return value.slice(0, 16).replace('T', ' '); }
  private beforeStart(item: Viewing, now: number): boolean {
    const start = Date.parse(item.startAt + '+07:00');
    return Number.isFinite(start) && now < start;
  }
  isManager(): boolean { return this.role() === 'OWNER' || this.role() === 'STAFF'; }
  canClaim(item: Viewing, now = this.currentTime()): boolean {
    return this.isManager() && item.status === 'REQUESTED' && this.beforeStart(item, now);
  }
  canCancelManaged(item: Viewing, now = this.currentTime()): boolean {
    return this.isManager() && (item.status === 'REQUESTED' ||
      (item.status === 'CONFIRMED' && this.beforeStart(item, now) &&
        (this.role() === 'OWNER' || (!!this.actorId() && item.staffId === this.actorId()))));
  }
  askCancel(item: Viewing): void {
    if (this.loading() || this.busy() || !this.canCancelManaged(item, Date.now())) return;
    this.editor.set(null); this.cancelId.set(item.id); this.error.set(''); this.message.set('');
  }
  cancelManaged(item: Viewing): void {
    if (this.loading() || this.busy() || this.cancelId() !== item.id || !this.canCancelManaged(item, Date.now())) return;
    this.busy.set(item.id); this.error.set(''); this.message.set('');
    this.api.cancel(item.id).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.busy.set(null)))
      .subscribe({ next: updated => this.apply(updated, 'Đã hủy lịch xem phòng.'), error: err => this.error.set(viewingError(err)) });
  }
  canManageResult(item: Viewing): boolean {
    return item.status === 'CONFIRMED' && (this.role() === 'OWNER' ||
      (this.role() === 'STAFF' && !!this.actorId() && item.staffId === this.actorId()));
  }

  canFinish(
    item: Viewing,
    result: ViewingResult = 'COMPLETED',
    now = this.currentTime(),
  ): boolean {
    if (!this.canManageResult(item)) return false;

    const value = result === 'NO_SHOW' ? item.endAt : item.startAt;
    const deadline = Date.parse(value + '+07:00');

    return Number.isFinite(deadline) && now >= deadline;
  }
  openResult(item: Viewing): void {
    if (this.loading() || this.busy() || !this.canFinish(item, 'COMPLETED', Date.now())) return;
    this.cancelId.set(null); this.editor.set(item.id); this.notes.set(''); this.error.set(''); this.message.set('');
  }
  claim(item: Viewing): void {
    if (this.loading() || this.busy() || !this.canClaim(item, Date.now())) return;
    this.editor.set(null); this.cancelId.set(null); this.busy.set(item.id); this.error.set(''); this.message.set('');
    this.api.claim(item.id).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.busy.set(null)))
      .subscribe({ next: updated => this.apply(updated, 'Đã tiếp nhận lịch xem phòng.'), error: err => this.error.set(viewingError(err)) });
  }
  finish(item: Viewing, result: ViewingResult): void {
    if (this.loading() || this.busy() || !this.canFinish(item, result, Date.now()) || this.editor() !== item.id) return;
    if (this.notes().length > 1000) { this.error.set('Ghi chú tối đa 1000 ký tự.'); return; }
    this.busy.set(item.id); this.error.set(''); this.message.set('');
    this.api.finish(item.id, result, this.notes().trim())
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.busy.set(null)))
      .subscribe({ next: updated => this.apply(updated, 'Đã cập nhật kết quả xem phòng.'), error: err => this.error.set(viewingError(err)) });
  }
  private apply(updated: Viewing, message: string): void {
    this.items.update(items => items.map(v => v.id === updated.id ? updated : v));
    this.editor.set(null); this.cancelId.set(null); this.notes.set(''); this.message.set(message);
  }
}
