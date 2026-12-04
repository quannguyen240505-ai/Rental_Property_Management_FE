import { Component, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, finalize, of, switchMap, tap } from 'rxjs';
import { Viewing, ViewingRoom, validateViewingTimes, vietnamNow, viewingError, viewingTime } from './viewing.model';
import { ViewingService } from './viewing.service';

@Component({
  selector: 'app-viewing-create', standalone: true, imports: [RouterLink],
  template: `
    <div class="page">
      <a class="back" routerLink="/rooms">← Quay lại tìm phòng</a>
      <div class="heading"><span>RENTAL PROPERTY / LỊCH XEM</span><h1>Đặt lịch xem phòng</h1><p>Chọn thời gian phù hợp. Nhân viên sẽ tiếp nhận yêu cầu của bạn.</p></div>
      @if (loading()) { <p class="panel" role="status">Đang tải thông tin phòng...</p> }
      @else if (!room()) { <div class="panel"><p role="alert" class="error">{{ error() }}</p><a class="secondary" routerLink="/rooms">Chọn phòng khác</a></div> }
      @else if (created()) {
        <div class="panel success" role="status"><h2>Đã gửi yêu cầu xem phòng</h2><p>Trạng thái: Chờ tiếp nhận. Lịch xem không phải là xác nhận giữ phòng.</p><p>Mã lịch: {{ created()?.id }}</p><a class="primary" routerLink="/viewings/my">Xem lịch của tôi</a></div>
      } @else {
        <div class="layout">
          <aside class="panel room-summary"><span class="eyebrow">PHÒNG BẠN ĐÃ CHỌN</span><h2>{{ room()?.title || room()?.code }}</h2><p>{{ room()?.propertyName }} · {{ room()?.code }}</p><strong class="rent">{{ rent() }} / tháng</strong><p class="note">Yêu cầu xem phòng chưa khóa phòng và chưa phát sinh khoản cọc.</p></aside>
          <form class="panel" (submit)="$event.preventDefault(); submit()">
            <h2>Thời gian xem phòng</h2><p class="note">Tất cả thời gian theo giờ Việt Nam (UTC+7).</p>
            <label for="view-start">Ngày và giờ bắt đầu</label><input id="view-start" type="datetime-local" required [min]="minTime()" [value]="startAt()" (input)="startAt.set($any($event.target).value)" [disabled]="saving()">
            <label for="view-end">Ngày và giờ kết thúc</label><input id="view-end" type="datetime-local" required [min]="startAt() || minTime()" [value]="endAt()" (input)="endAt.set($any($event.target).value)" [disabled]="saving()">
            @if (error()) { <p role="alert" class="error">{{ error() }}</p> }
            <div class="actions"><a class="secondary" routerLink="/rooms">Quay lại</a><button class="primary" type="submit" [disabled]="saving()">{{ saving() ? 'Đang gửi...' : 'Xác nhận đặt lịch' }}</button></div>
          </form>
        </div>
      }
    </div>
  `,
  styleUrls: ['./viewing.css'],
})
export class ViewingCreateComponent {
  private readonly service = inject(ViewingService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  readonly room = signal<ViewingRoom | null>(null);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly startAt = signal('');
  readonly endAt = signal('');
  readonly created = signal<Viewing | null>(null);

  constructor() {
    this.route.paramMap.pipe(
      tap(() => { this.loading.set(true); this.room.set(null); this.error.set(''); this.created.set(null); this.startAt.set(''); this.endAt.set(''); }),
      switchMap(params => {
        const id = params.get('roomId');
        if (!id) { this.error.set('Không tìm thấy mã phòng.'); return of(null); }
        return this.service.getPublicRoom(id).pipe(catchError(error => { this.error.set(viewingError(error)); return of(null); }));
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(room => { this.room.set(room); this.loading.set(false); });
  }

  minTime(): string { return vietnamNow().slice(0, 16); }
  rent(): string { return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(this.room()?.monthlyRent ?? 0); }
  submit(): void {
    const room = this.room();
    if (!room || this.saving() || this.created()) return;
    const message = validateViewingTimes(this.startAt(), this.endAt());
    if (message) { this.error.set(message); return; }
    this.error.set(''); this.saving.set(true);
    this.service.create({ roomId: room.id, startAt: viewingTime(this.startAt())!, endAt: viewingTime(this.endAt())! })
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.saving.set(false)))
      .subscribe({ next: item => { if (this.room()?.id === room.id) this.created.set(item); }, error: error => { if (this.room()?.id === room.id) this.error.set(viewingError(error)); } });
  }
}
