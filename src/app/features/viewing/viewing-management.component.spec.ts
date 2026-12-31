import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { PropertyService } from '../properties/property.service';
import { ProfileService } from '../users/profile/profile.service';
import { RoomService } from '../rooms/room.service';
import { ViewingManagementService } from './viewing-management.service';
import { ViewingManagementComponent } from './viewing-management.component';
import { Viewing } from './viewing.model';
import { RoomHoldService } from './room-hold.service';
import { HOLD_STATUS_LABELS, RoomHold, RoomHoldStatus } from './room-hold.model';
import { UserManagementService } from '../users/user-management/user-management.service';

const pending: Viewing = {
  id: 'v1',
  roomId: 'r1',
  propertyId: 'p1',
  customerId: 'c1',
  staffId: null,
  status: 'REQUESTED',
  startAt: '2099-01-01T09:00:00',
  endAt: '2099-01-01T09:30:00',
  resultNotes: null,
  createdAt: '2026-12-01T00:00:00',
  updatedAt: '2026-12-01T00:00:00',
};
const own: Viewing = {
  ...pending,
  id: 'v2',
  status: 'CONFIRMED',
  staffId: 's1',
  startAt: '2026-12-01T09:00:00',
  endAt: '2026-12-01T09:30:00',
};
const other: Viewing = { ...own, id: 'v3', staffId: 's2' };
const closed: Viewing = { ...own, id: 'v4', status: 'CANCELLED' };
const completed: Viewing = { ...own, status: 'COMPLETED' };
const room = {
  id: 'r1',
  propertyId: 'p1',
  code: 'A101',
  title: 'Phòng tiêu chuẩn',
  published: false,
  status: 'AVAILABLE',
};
const pendingHold: RoomHold = {
  id: '11111111-1111-4111-8111-111111111111',
  viewingId: completed.id,
  propertyId: completed.propertyId,
  roomId: completed.roomId,
  customerId: completed.customerId,
  createdBy: 's1',
  receiptReference: null,
  expiresAt: '2026-12-05T09:00:00',
  status: 'PENDING_VERIFICATION',
  roomStatus: 'RESERVED_PENDING',
  approvedBy: null,
  approvedAt: null,
  verificationReference: null,
  closedBy: null,
  closedAt: null,
  depositResolutionReference: null,
  createdAt: '2026-12-04T09:00:00',
  updatedAt: '2026-12-04T09:00:00',
};

describe('ViewingManagementComponent', () => {
  const role = signal<string | null>('STAFF');
  const session = signal(1);
  const query = new BehaviorSubject(convertToParamMap({}));
  const api = { list: vi.fn(), claim: vi.fn(), finish: vi.fn(), cancel: vi.fn() };
  const roomApi = { getById: vi.fn() };
  const holdApi = { byProperty: vi.fn(), create: vi.fn() };
  const getUsers = vi.fn();
  const getProfile = vi.fn();
  beforeEach(() => {
    vi.resetAllMocks();
    role.set('STAFF');
    session.set(1);
    query.next(convertToParamMap({}));
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-04T09:00:00+07:00'));
    api.list.mockReturnValue(of([pending, own, other, closed]));
    roomApi.getById.mockReturnValue(of(room));
    holdApi.byProperty.mockReturnValue(of([]));
    getUsers.mockReturnValue(of([{ id: 'c1', fullName: 'Đỗ Minh Anh' }]));
    getProfile.mockReturnValue(of({ id: 's1' }));
    api.claim.mockReturnValue(of({ ...pending, status: 'CONFIRMED', staffId: 's1' }));
    api.finish.mockReturnValue(of({ ...own, status: 'COMPLETED', resultNotes: 'QA' }));
    TestBed.configureTestingModule({
      imports: [ViewingManagementComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: query } },
        { provide: AuthService, useValue: { role, activeSessionId: session } },
        { provide: ViewingManagementService, useValue: api },
        { provide: ProfileService, useValue: { getProfile } },
        { provide: PropertyService, useValue: { list: () => of([{ id: 'p1', name: 'Khu trọ An Bình' }]) } },
        { provide: RoomService, useValue: roomApi },
        { provide: RoomHoldService, useValue: holdApi },
        { provide: UserManagementService, useValue: { getUsers } },
      ],
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('uses only the scoped names and drops a pending response when switching STAFF session', () => {
    api.list.mockReturnValueOnce(of([{ ...pending, customerName: 'Đỗ Minh Anh' }]));
    const f = create();
    expect(f.nativeElement.textContent).toContain('Đỗ Minh Anh');
    expect(getUsers).not.toHaveBeenCalled();

    const stale = new Subject<Viewing[]>();
    api.list.mockReturnValueOnce(stale).mockReturnValueOnce(of([]));
    f.componentInstance.load();
    session.set(2);
    f.detectChanges();
    stale.next([{ ...pending, customerName: 'Tên từ phiên cũ' }]);
    stale.complete();
    f.detectChanges();
    expect(f.nativeElement.textContent).not.toContain('Đỗ Minh Anh');
    expect(f.nativeElement.textContent).not.toContain('Tên từ phiên cũ');
  });

  function create() {
    const f = TestBed.createComponent(ViewingManagementComponent);
    f.detectChanges();
    const dialog = f.nativeElement.querySelector('dialog') as HTMLDialogElement;
    dialog.showModal = () => dialog.setAttribute('open', '');
    dialog.close = () => {
      dialog.removeAttribute('open');
      dialog.dispatchEvent(new Event('close'));
    };
    return f;
  }

  function holdAction(element: HTMLElement) {
    return Array.from(element.querySelectorAll<HTMLButtonElement>('article button')).find(
      (button) => button.textContent?.trim() === 'Giữ phòng',
    );
  }

  function viewCompleted(item = completed) {
    api.list.mockReturnValue(of([item]));
    return create();
  }
  it('opens only the authorized viewing matching the notification query', () => {
    const c = create().componentInstance;
    c.filter.set('REQUESTED');
    query.next(convertToParamMap({ viewingId: 'v4' }));
    expect(c.filtered()).toEqual([closed]);
    query.next(convertToParamMap({ viewingId: 'foreign' }));
    expect(c.filtered()).toEqual([]);
    query.next(convertToParamMap({}));
    expect(c.filtered()).toEqual([pending]);
  });
  it('allows staff to cancel pending requests only after confirmation', () => {
    const c = create().componentInstance;
    api.cancel.mockReturnValue(of({ ...pending, status: 'CANCELLED' }));
    c.cancelManaged(pending);
    expect(api.cancel).not.toHaveBeenCalled();
    c.askCancel(pending);
    expect(c.cancelId()).toBe(pending.id);
    c.cancelManaged(pending);
    expect(api.cancel).toHaveBeenCalledWith(pending.id);
    expect(c.items()[0].status).toBe('CANCELLED');
    expect(c.cancelId()).toBeNull();
  });
  it('shows overdue requests as unclaimable but cancellable', () => {
    const c = create().componentInstance;
    const overdue: Viewing = { ...pending, startAt: '2026-12-03T09:00:00' };
    expect(c.canClaim(overdue)).toBe(false);
    expect(c.canCancelManaged(overdue)).toBe(true);
  });
  it('does not allow staff to cancel another handler or an already started appointment', () => {
    const c = create().componentInstance;
    expect(c.canCancelManaged(own)).toBe(false);
    expect(c.canCancelManaged({ ...other, startAt: pending.startAt })).toBe(false);
    expect(c.canCancelManaged({ ...own, startAt: pending.startAt })).toBe(true);
  });
  it('loads all statuses and filters', () => {
    const c = create().componentInstance;
    expect(c.items().length).toBe(4);
    c.filter.set('CANCELLED');
    expect(c.filtered()).toEqual([closed]);
  });
  it('updates a claimed record without removing it from history', () => {
    const c = create().componentInstance;
    c.claim(pending);
    expect(api.claim).toHaveBeenCalledWith('v1');
    expect(c.items()[0].status).toBe('CONFIRMED');
  });
  it('staff cannot finish a record claimed by another actor', () => {
    const c = create().componentInstance;
    c.openResult(other);
    c.finish(other, 'COMPLETED');
    expect(c.canFinish(other)).toBe(false);
    expect(api.finish).not.toHaveBeenCalled();
  });
  it('owner can finish records handled by another actor', () => {
    role.set('OWNER');
    const c = create().componentInstance;
    expect(c.canFinish(other)).toBe(true);
  });
  it('staff can finish their own viewing and check its current hold eligibility', () => {
    const f = create();
    const c = f.componentInstance;
    c.openResult(own);
    c.notes.set('QA');
    c.finish(own, 'COMPLETED');
    f.detectChanges();
    expect(api.finish).toHaveBeenCalledWith('v2', 'COMPLETED', 'QA');
    expect(c.items()[1].status).toBe('COMPLETED');
    expect(holdApi.byProperty).toHaveBeenCalledExactlyOnceWith('p1');
    expect(holdAction(f.nativeElement)).toBeDefined();
  });
  it('blocks notes over 1000 characters', () => {
    const c = create().componentInstance;
    c.openResult(own);
    c.notes.set('x'.repeat(1001));
    c.finish(own, 'NO_SHOW');
    expect(api.finish).not.toHaveBeenCalled();
  });
  it('clears old records and shows error on denied list', () => {
    const c = create().componentInstance;
    api.list.mockReturnValue(throwError(() => ({ status: 403 })));
    c.load();
    expect(c.items()).toEqual([]);
    expect(c.loadError()).toContain('không có quyền');
  });

  it('blocks both results before appointment start', () => {
    const c = create().componentInstance;
    const future: Viewing = { ...own, startAt: '2026-12-04T09:01:00', endAt: '2026-12-04T09:30:00' };
    expect(c.canFinish(future, 'COMPLETED')).toBe(false);
    expect(c.canFinish(future, 'NO_SHOW')).toBe(false);
    c.openResult(future);
    expect(c.editor()).toBeNull();
    c.finish(future, 'COMPLETED');
    expect(api.finish).not.toHaveBeenCalled();
  });

  it('permits completed at start but blocks premature no-show', () => {
    const c = create().componentInstance;
    const current: Viewing = { ...own, startAt: '2026-12-04T09:00:00', endAt: '2026-12-04T09:30:00' };
    expect(c.canFinish(current, 'COMPLETED')).toBe(true);
    expect(c.canFinish(current, 'NO_SHOW')).toBe(false);
    c.openResult(current);
    c.finish(current, 'NO_SHOW');
    expect(api.finish).not.toHaveBeenCalled();
    c.finish(current, 'COMPLETED');
    expect(api.finish).toHaveBeenCalledWith('v2', 'COMPLETED', '');
  });

  it('permits no-show exactly at appointment end', () => {
    const c = create().componentInstance;
    const ended: Viewing = { ...own, startAt: '2026-12-04T08:30:00', endAt: '2026-12-04T09:00:00' };
    api.finish.mockReturnValue(of({ ...ended, status: 'NO_SHOW' }));
    expect(c.canFinish(ended, 'NO_SHOW')).toBe(true);
    c.openResult(ended);
    c.finish(ended, 'NO_SHOW');
    expect(api.finish).toHaveBeenCalledWith('v2', 'NO_SHOW', '');
  });

  it('updates result availability when the current time changes', () => {
    const c = create().componentInstance;
    const future: Viewing = { ...own, startAt: '2026-12-04T09:01:00', endAt: '2026-12-04T09:30:00' };
    expect(c.canFinish(future, 'COMPLETED')).toBe(false);
    c.currentTime.set(Date.parse('2026-12-04T09:01:00+07:00'));
    expect(c.canFinish(future, 'COMPLETED')).toBe(true);
    expect(c.canFinish(future, 'NO_SHOW')).toBe(false);
    c.currentTime.set(Date.parse('2026-12-04T09:30:00+07:00'));
    expect(c.canFinish(future, 'NO_SHOW')).toBe(true);
  });

  it('rejects invalid result timestamps', () => {
    const c = create().componentInstance;
    expect(c.canFinish({ ...own, startAt: 'invalid' }, 'COMPLETED')).toBe(false);
    expect(c.canFinish({ ...own, endAt: 'invalid' }, 'NO_SHOW')).toBe(false);
  });

  it('shows room name even when the room is unpublished', () => {
    const c = create().componentInstance;
    expect(c.roomName(own)).toBe('A101 - Phòng tiêu chuẩn');
  });

  it('loads each distinct room only once', () => {
    create();
    expect(roomApi.getById).toHaveBeenCalledTimes(1);
    expect(roomApi.getById).toHaveBeenCalledWith('r1');
  });

  it('preserves appointment history when room lookup is denied', () => {
    roomApi.getById.mockReturnValue(throwError(() => ({ status: 403 })));
    const c = create().componentInstance;
    expect(c.items().length).toBe(4);
    expect(c.roomName(own)).toBe('Chưa có tên phòng');
  });

  it('searches available labels without diacritics and combines property and status filters', () => {
    role.set('OWNER');
    const c = create().componentInstance;
    c.search.set('do minh');
    c.filter.set('CANCELLED');
    expect(c.filtered()).toEqual([closed]);
    c.propertyFilter.set('p2');
    expect(c.filtered()).toEqual([]);
    c.resetFilters();
    c.search.set('phong tieu chuan');
    expect(c.filtered()).toHaveLength(4);
  });

  it('lets OWNER hold a completed viewing handled by someone else and shows the authorized customer name', () => {
    role.set('OWNER');
    const f = viewCompleted({ ...completed, staffId: 'another-user' });
    holdAction(f.nativeElement)?.click();
    f.detectChanges();
    expect(f.nativeElement.querySelector('dialog').open).toBe(true);
    expect(f.nativeElement.querySelector('dialog').textContent).toContain('Đỗ Minh Anh');
  });

  it('lets the assigned STAFF start a hold without fetching the private user directory', () => {
    const f = viewCompleted();
    expect(holdAction(f.nativeElement)).toBeDefined();
    expect(getUsers).not.toHaveBeenCalled();
    expect(f.nativeElement.textContent).not.toContain('Đỗ Minh Anh');
  });

  it.each([
    ['another handler', { ...completed, staffId: 'another-user' }],
    ['no handler', { ...completed, staffId: null }],
    ['an uncompleted viewing', own],
  ])('suppresses hold actions for STAFF on %s', (_, item) => {
    const f = viewCompleted(item);
    expect(holdAction(f.nativeElement)).toBeUndefined();
    f.componentInstance.openHold(item.id);
    expect(f.nativeElement.querySelector('dialog').open).toBe(false);
  });

  it('blocks creation when the STAFF identity or property scope cannot be verified', () => {
    getProfile.mockReturnValue(throwError(() => ({ status: 503 })));
    const f = viewCompleted();
    expect(holdAction(f.nativeElement)).toBeUndefined();
    getProfile.mockReturnValue(of({ id: 's1' }));
    holdApi.byProperty.mockReturnValue(throwError(() => ({ status: 403 })));
    f.componentInstance.load();
    f.detectChanges();
    expect(holdAction(f.nativeElement)).toBeUndefined();
    expect(f.nativeElement.textContent).toContain('Chưa kiểm tra được lượt giữ phòng');
  });

  it('blocks creation for a room that is not available', () => {
    roomApi.getById.mockReturnValue(of({ ...room, status: 'OCCUPIED' }));
    const f = viewCompleted();
    expect(holdAction(f.nativeElement)).toBeUndefined();
    expect(f.nativeElement.textContent).toContain('Phòng hiện không còn trống');
  });

  it('suppresses a second viewing’s action when a live hold already reserves the same room', () => {
    holdApi.byProperty.mockReturnValue(of([{ ...pendingHold, viewingId: 'v-other' }]));
    const f = viewCompleted();
    expect(holdAction(f.nativeElement)).toBeUndefined();
    expect(f.nativeElement.textContent).toContain('Phòng hiện không còn trống');
  });

  it('prevents unrelated roles from opening a hold or proceeding to payment', () => {
    role.set('CUSTOMER');
    holdApi.byProperty.mockReturnValue(of([pendingHold]));
    const f = viewCompleted();
    f.componentInstance.openHold(completed.id);
    expect(f.nativeElement.querySelector('dialog').open).toBe(false);
    expect(f.nativeElement.querySelector('article a')).toBeNull();
  });

  it('creates one hold with the selected duration, refreshes data, and links the returned hold', () => {
    const response = new Subject<RoomHold>();
    holdApi.create.mockReturnValue(response);
    const f = viewCompleted();
    const c = f.componentInstance;
    const dialog = f.nativeElement.querySelector('dialog');
    holdAction(f.nativeElement)?.click();
    f.detectChanges();
    expect(dialog.querySelector('select').value).toBe('24');
    expect(dialog.textContent).toContain('09:00');
    c.createHold(2);
    expect(c.holdError()).toContain('thời hạn');
    expect(holdApi.create).not.toHaveBeenCalled();

    const select = dialog.querySelector('select') as HTMLSelectElement;
    select.value = '6';
    select.dispatchEvent(new Event('change'));
    f.detectChanges();
    expect(dialog.textContent).toContain('15:00');
    dialog.querySelector('button[type=submit]').click();
    c.createHold(6);
    f.detectChanges();
    expect(dialog.querySelector('button[type=submit]').disabled).toBe(true);
    expect(holdApi.create).toHaveBeenCalledExactlyOnceWith({
      viewingId: completed.id,
      receiptReference: null,
      expiresAt: '2026-12-04T15:00:00',
    });

    const created = { ...pendingHold, expiresAt: '2026-12-04T15:00:00' };
    holdApi.byProperty.mockReturnValue(of([created]));
    roomApi.getById.mockReturnValue(of({ ...room, status: 'RESERVED_PENDING' }));
    response.next(created);
    response.complete();
    f.detectChanges();
    expect(dialog.open).toBe(false);
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(holdApi.byProperty).toHaveBeenCalledTimes(2);
    expect(f.nativeElement.textContent).toContain('Đã tạo lượt giữ phòng');
    expect(f.nativeElement.textContent).toContain('Chờ xác minh');
    expect(holdAction(f.nativeElement)).toBeUndefined();
    expect(f.nativeElement.querySelector('article a').getAttribute('href')).toBe(
      '/payments/deposit-receipts?holdId=' + created.id,
    );
  });

  it('offers staff receipt history and the owner contract action on approved holds', () => {
    holdApi.byProperty.mockReturnValue(of([{ ...pendingHold, status: 'APPROVED', roomStatus: 'RESERVED', approvedAt: '2026-12-04T10:00:00' }]));
    const f = viewCompleted();
    expect(f.nativeElement.querySelector('article a').textContent).toContain('Tra cứu phiếu thu');
    role.set('OWNER');
    f.componentInstance.currentTime.set(Date.parse('2026-12-05T09:01:00+07:00'));
    f.detectChanges();
    expect(f.nativeElement.textContent).not.toContain('Đã qua hạn giữ');
    const link: HTMLAnchorElement = f.nativeElement.querySelector('article a');
    expect(link.textContent?.trim()).toBe('Xem phiếu thu và hợp đồng');
    expect(link.getAttribute('href')).toBe('/payments/deposit-receipts?holdId=' + pendingHold.id);
  });

  it.each(Object.keys(HOLD_STATUS_LABELS) as RoomHoldStatus[])(
    'restores the persisted %s state on reload',
    (status) => {
      holdApi.byProperty.mockReturnValue(of([{ ...pendingHold, status, approvedAt: status === 'APPROVED' ? '2026-12-04T10:00:00' : null, roomStatus: status === 'APPROVED' ? 'RESERVED' : pendingHold.roomStatus }]));
      if (status === 'APPROVED') role.set('OWNER');
      const f = viewCompleted();
      expect(f.nativeElement.querySelector('.hold-summary').textContent).toContain(
        HOLD_STATUS_LABELS[status],
      );
      expect(holdAction(f.nativeElement)).toBeUndefined();
      expect(f.nativeElement.querySelector('article a').getAttribute('href')).toContain(pendingHold.id);
      expect(holdApi.byProperty).toHaveBeenCalledExactlyOnceWith('p1');
    },
  );

  it('keeps history available after the collection deadline', () => {
    holdApi.byProperty.mockReturnValue(of([pendingHold]));
    const f = viewCompleted();
    f.componentInstance.currentTime.set(Date.parse('2026-12-05T09:00:00+07:00'));
    f.detectChanges();
    expect(f.nativeElement.querySelector('.hold-summary').textContent).toContain('Chờ xác minh');
    expect(f.nativeElement.textContent).toContain('Đã qua hạn giữ');
    expect(f.nativeElement.querySelector('article a').textContent).toContain('Tra cứu phiếu thu');
  });

  it('reconciles a conflict and prevents retry when a hold was created elsewhere', () => {
    holdApi.create.mockReturnValue(throwError(() => ({ status: 409 })));
    const f = viewCompleted();
    holdAction(f.nativeElement)?.click();
    holdApi.byProperty.mockReturnValue(of([pendingHold]));
    f.componentInstance.createHold(24);
    f.detectChanges();
    expect(f.nativeElement.querySelector('dialog[open] [role=alert]').textContent).toContain('đã được giữ');
    expect(f.nativeElement.querySelector('dialog button[type=submit]').disabled).toBe(true);
    expect(holdAction(f.nativeElement)).toBeUndefined();
    expect(holdApi.create).toHaveBeenCalledTimes(1);
  });

  it('blocks retry of an uncertain write while the hold list is unavailable', () => {
    holdApi.create.mockReturnValue(throwError(() => ({ status: 0 })));
    const f = viewCompleted();
    holdAction(f.nativeElement)?.click();
    holdApi.byProperty.mockReturnValue(throwError(() => ({ status: 503 })));
    f.componentInstance.createHold(24);
    f.detectChanges();
    expect(f.nativeElement.querySelector('dialog[open] [role=alert]').textContent).toContain('Chưa xác nhận');
    expect(f.nativeElement.querySelector('dialog button[type=submit]').disabled).toBe(true);
    f.componentInstance.createHold(24);
    expect(holdApi.create).toHaveBeenCalledTimes(1);
  });

  it('keeps the creation response visible when the subsequent hold collection is temporarily unavailable', () => {
    holdApi.create.mockReturnValue(of(pendingHold));
    const f = viewCompleted();
    holdAction(f.nativeElement)?.click();
    holdApi.byProperty.mockReturnValue(throwError(() => ({ status: 503 })));
    f.componentInstance.createHold(24);
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Đã tạo lượt giữ phòng');
    expect(f.nativeElement.querySelector('.hold-summary').textContent).toContain('Chờ xác minh');
    expect(holdAction(f.nativeElement)).toBeUndefined();
  });

  it('shows validation errors in the dialog and allows correction without reloading the page', () => {
    holdApi.create.mockReturnValue(throwError(() => ({ status: 400 })));
    const f = viewCompleted();
    holdAction(f.nativeElement)?.click();
    f.componentInstance.createHold(24);
    f.detectChanges();
    expect(f.nativeElement.querySelector('dialog[open] [role=alert]').textContent).toContain('không hợp lệ');
    expect(f.nativeElement.querySelector('dialog button[type=submit]').disabled).toBe(false);
    expect(api.list).toHaveBeenCalledTimes(1);
  });
});
