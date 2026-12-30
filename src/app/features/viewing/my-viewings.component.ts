import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { catchError, finalize, map, of } from 'rxjs';
import { Viewing, ViewingRoom, VIEWING_LABELS, canCancelViewing, viewingError } from './viewing.model';
import { ViewingService } from './viewing.service';

@Component({
  selector: 'app-my-viewings', standalone: true, imports: [RouterLink],
  template: `
    <div class="page">
      <a class="back" routerLink="/rooms">← Tìm phòng</a>
      <div class="heading"><span>RENTAL PROPERTY / TÀI KHOẢN</span><h1>Lịch xem phòng của tôi</h1><p>Theo dõi yêu cầu, lịch đã xác nhận và lịch sử xem phòng. Giờ Việt Nam (UTC+7).</p></div>
      <div class="toolbar"><a class="primary" routerLink="/rooms">Tìm phòng mới</a><button class="secondary" type="button" (click)="load()" [disabled]="loading() || busy() !== null">Tải lại</button></div>
      @if (selectedViewingId()) { <div class="panel toolbar"><span>Đang mở lịch từ thông báo.</span><a class="secondary" routerLink="/viewings/my">Xem tất cả lịch</a></div> }
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
      @if (message()) { <p class="success panel" role="status">{{ message() }}</p> }
      @if (loading()) { <p class="panel" role="status">Đang tải lịch xem...</p> }
      @else if (!error() || items().length) {
        <div class="history">
          @for (item of visible(); track item.id) {
            <article class="panel history-card">
              <div class="history-head"><div><span class="eyebrow">{{ propertyName(item.roomId) }}</span><h2>{{ roomName(item.roomId) }}</h2></div><span class="status" [attr.data-status]="item.status">{{ labels[item.status] }}</span></div>
              <p><strong>Bắt đầu:</strong> {{ displayTime(item.startAt) }}</p><p><strong>Kết thúc:</strong> {{ displayTime(item.endAt) }}</p>
              <p class="note">Mã phòng: {{ item.roomId }}</p><p class="note">Mã lịch: {{ item.id }}</p>
              @if (item.resultNotes) { <p>Ghi chú: {{ item.resultNotes }}</p> }
              @if (canCancel(item)) {
                @if (confirmId() === item.id) {
                  <p>Bạn có chắc muốn hủy lịch xem này?</p><div class="actions"><button class="secondary" (click)="confirmId.set(null)" [disabled]="busy() !== null">Quay lại</button><button class="danger" (click)="cancel(item)" [disabled]="busy() !== null">{{ busy() === item.id ? 'Đang hủy...' : 'Xác nhận hủy' }}</button></div>
                } @else { <button class="secondary" (click)="confirmId.set(item.id)" [disabled]="busy() !== null">Hủy lịch xem</button> }
              }
            </article>
          } @empty { <div class="panel empty"><h2>{{ selectedViewingId() ? "Lịch không tồn tại hoặc không thuộc tài khoản" : "Bạn chưa có lịch xem phòng" }}</h2><p>{{ selectedViewingId() ? "Quay lại danh sách lịch xem của bạn." : "Khám phá các phòng đang cho thuê để bắt đầu." }}</p><a class="primary" routerLink="/rooms">Tìm phòng</a></div> }
        </div>
      }
    </div>
  `,
  styleUrls: ['./viewing.css'],
})
export class MyViewingsComponent {
  private readonly service = inject(ViewingService);
  private readonly destroyRef = inject(DestroyRef);
  readonly items = signal<Viewing[]>([]);
  private readonly route = inject(ActivatedRoute, {optional:true});
  readonly selectedViewingId = toSignal(this.route?.queryParamMap.pipe(map(params => params.get('viewingId'))) ?? of(null), {initialValue:null});
  readonly visible = computed(() => this.items().filter(item => !this.selectedViewingId() || item.id === this.selectedViewingId()));
  readonly rooms = signal<ViewingRoom[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly busy = signal<string | null>(null);
  readonly confirmId = signal<string | null>(null);
  readonly labels = VIEWING_LABELS;
  constructor() {
    this.load();
    // Optional display enrichment; historical rooms may no longer be public.
    this.service.publicRooms().pipe(catchError(() => of([])), takeUntilDestroyed(this.destroyRef))
      .subscribe(rooms => this.rooms.set(rooms));
  }
  load(): void {
    if (this.loading() || this.busy()) return;
    this.loading.set(true); this.error.set(''); this.message.set(''); this.confirmId.set(null);
    this.service.mine().pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.loading.set(false)))
      .subscribe({ next: items => this.items.set(items), error: error => this.error.set(viewingError(error)) });
  }
  canCancel(item: Viewing): boolean { return canCancelViewing(item); }
  roomName(id: string): string { const room = this.rooms().find(r => r.id === id); return room?.title || room?.code || 'Phòng ' + id.slice(0, 8); }
  propertyName(id: string): string { return this.rooms().find(r => r.id === id)?.propertyName || 'Lịch xem phòng'; }
  displayTime(value: string): string { return value.slice(0, 16).replace('T', ' '); }
  cancel(item: Viewing): void {
    if (this.busy() || this.loading() || !this.canCancel(item) || this.confirmId() !== item.id) return;
    this.busy.set(item.id); this.error.set(''); this.message.set('');
    this.service.cancel(item.id).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.busy.set(null)))
      .subscribe({
        next: updated => { this.items.update(items => items.map(v => v.id === updated.id ? updated : v)); this.confirmId.set(null); this.message.set('Đã hủy lịch xem phòng.'); },
        error: error => this.error.set(viewingError(error)),
      });
  }
}
