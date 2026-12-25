import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { PropertyService } from '../properties/property.service';
import { ProfileService } from '../users/profile/profile.service';
import { RoomService } from '../rooms/room.service';
import { ViewingManagementService } from './viewing-management.service';
import { ViewingManagementComponent } from './viewing-management.component';
import { Viewing } from './viewing.model';

const pending: Viewing = { id:'v1', roomId:'r1', propertyId:'p1', customerId:'c1', staffId:null, status:'REQUESTED', startAt:'2099-01-01T09:00:00', endAt:'2099-01-01T09:30:00', resultNotes:null, createdAt:'2026-12-01T00:00:00', updatedAt:'2026-12-01T00:00:00' };
const own: Viewing = {...pending, id:'v2', status:'CONFIRMED', staffId:'s1', startAt:'2026-12-01T09:00:00', endAt:'2026-12-01T09:30:00'};
const other: Viewing = {...own, id:'v3', staffId:'s2'};
const closed: Viewing = {...own, id:'v4', status:'CANCELLED'};
describe('ViewingManagementComponent', () => {
  const role = signal<string | null>('STAFF');
  const query = new BehaviorSubject(convertToParamMap({}));
  const api = { list: vi.fn(), claim: vi.fn(), finish: vi.fn(), cancel: vi.fn() };
  const roomApi = { getById: vi.fn() };
  beforeEach(() => {
    vi.resetAllMocks(); role.set('STAFF'); query.next(convertToParamMap({}));
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-04T09:00:00+07:00'));
    api.list.mockReturnValue(of([pending, own, other, closed]));
    roomApi.getById.mockReturnValue(of({
      id: 'r1',
      propertyId: 'p1',
      code: 'A101',
      title: 'Phòng tiêu chuẩn',
      published: false,
    }));
    api.claim.mockReturnValue(of({...pending, status:'CONFIRMED', staffId:'s1'}));
    api.finish.mockReturnValue(of({...own, status:'COMPLETED', resultNotes:'QA'}));
    TestBed.configureTestingModule({ imports:[ViewingManagementComponent], providers:[
      provideRouter([]), {provide:ActivatedRoute,useValue:{queryParamMap:query}},
      {provide: AuthService, useValue:{role}}, {provide: ViewingManagementService, useValue:api},
      {provide: ProfileService, useValue:{getProfile:()=>of({id:'s1'})}},
      {provide: PropertyService, useValue:{list:()=>of([])}},
      {provide: RoomService, useValue:roomApi},
    ] });
  });
  afterEach(() => vi.restoreAllMocks());

  function create() { const f = TestBed.createComponent(ViewingManagementComponent); f.detectChanges(); return f; }
  it('opens only the authorized viewing matching the notification query', () => {
    const c=create().componentInstance;
    c.filter.set('REQUESTED'); query.next(convertToParamMap({viewingId:'v4'})); expect(c.filtered()).toEqual([closed]);
    query.next(convertToParamMap({viewingId:'foreign'})); expect(c.filtered()).toEqual([]);
    query.next(convertToParamMap({})); expect(c.filtered()).toEqual([pending]);
  });
  it('allows staff to cancel pending requests only after confirmation', () => {
    const c=create().componentInstance;
    api.cancel.mockReturnValue(of({...pending,status:'CANCELLED'}));
    c.cancelManaged(pending); expect(api.cancel).not.toHaveBeenCalled();
    c.askCancel(pending); expect(c.cancelId()).toBe(pending.id);
    c.cancelManaged(pending); expect(api.cancel).toHaveBeenCalledWith(pending.id);
    expect(c.items()[0].status).toBe('CANCELLED'); expect(c.cancelId()).toBeNull();
  });
  it('shows overdue requests as unclaimable but cancellable', () => {
    const c=create().componentInstance;
    const overdue: Viewing={...pending,startAt:'2026-12-03T09:00:00'};
    expect(c.canClaim(overdue)).toBe(false); expect(c.canCancelManaged(overdue)).toBe(true);
  });
  it('does not allow staff to cancel another handler or an already started appointment', () => {
    const c=create().componentInstance;
    expect(c.canCancelManaged(own)).toBe(false);
    expect(c.canCancelManaged({...other,startAt:pending.startAt})).toBe(false);
    expect(c.canCancelManaged({...own,startAt:pending.startAt})).toBe(true);
  });
  it('loads all statuses and filters', () => { const c=create().componentInstance; expect(c.items().length).toBe(4); c.filter.set('CANCELLED'); expect(c.filtered()).toEqual([closed]); });
  it('updates a claimed record without removing it from history', () => { const c=create().componentInstance; c.claim(pending); expect(api.claim).toHaveBeenCalledWith('v1'); expect(c.items()[0].status).toBe('CONFIRMED'); });
  it('staff cannot finish a record claimed by another actor', () => { const c=create().componentInstance; c.openResult(other); c.finish(other,'COMPLETED'); expect(c.canFinish(other)).toBe(false); expect(api.finish).not.toHaveBeenCalled(); });
  it('owner can finish records handled by another actor', () => { role.set('OWNER'); const c=create().componentInstance; expect(c.canFinish(other)).toBe(true); });
  it('staff can finish own confirmed viewing', () => { const c=create().componentInstance; c.openResult(own); c.notes.set('QA'); c.finish(own,'COMPLETED'); expect(api.finish).toHaveBeenCalledWith('v2','COMPLETED','QA'); expect(c.items()[1].status).toBe('COMPLETED'); });
  it('blocks notes over 1000 characters', () => { const c=create().componentInstance; c.openResult(own); c.notes.set('x'.repeat(1001)); c.finish(own,'NO_SHOW'); expect(api.finish).not.toHaveBeenCalled(); });
  it('clears old records and shows error on denied list', () => { const c=create().componentInstance; api.list.mockReturnValue(throwError(()=>({status:403}))); c.load(); expect(c.items()).toEqual([]); expect(c.error()).toContain('không có quyền'); });

  it('blocks both results before appointment start', () => {
    const c = create().componentInstance;
    const future: Viewing = {...own, startAt:'2026-12-04T09:01:00', endAt:'2026-12-04T09:30:00'};
    expect(c.canFinish(future, 'COMPLETED')).toBe(false);
    expect(c.canFinish(future, 'NO_SHOW')).toBe(false);
    c.openResult(future);
    expect(c.editor()).toBeNull();
    c.finish(future, 'COMPLETED');
    expect(api.finish).not.toHaveBeenCalled();
  });

  it('permits completed at start but blocks premature no-show', () => {
    const c = create().componentInstance;
    const current: Viewing = {...own, startAt:'2026-12-04T09:00:00', endAt:'2026-12-04T09:30:00'};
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
    const ended: Viewing = {...own, startAt:'2026-12-04T08:30:00', endAt:'2026-12-04T09:00:00'};
    api.finish.mockReturnValue(of({...ended, status:'NO_SHOW'}));
    expect(c.canFinish(ended, 'NO_SHOW')).toBe(true);
    c.openResult(ended);
    c.finish(ended, 'NO_SHOW');
    expect(api.finish).toHaveBeenCalledWith('v2', 'NO_SHOW', '');
  });

  it('updates result availability when the current time changes', () => {
    const c = create().componentInstance;
    const future: Viewing = {...own, startAt:'2026-12-04T09:01:00', endAt:'2026-12-04T09:30:00'};
    expect(c.canFinish(future, 'COMPLETED')).toBe(false);
    c.currentTime.set(Date.parse('2026-12-04T09:01:00+07:00'));
    expect(c.canFinish(future, 'COMPLETED')).toBe(true);
    expect(c.canFinish(future, 'NO_SHOW')).toBe(false);
    c.currentTime.set(Date.parse('2026-12-04T09:30:00+07:00'));
    expect(c.canFinish(future, 'NO_SHOW')).toBe(true);
  });

  it('rejects invalid result timestamps', () => {
    const c = create().componentInstance;
    expect(c.canFinish({...own, startAt:'invalid'}, 'COMPLETED')).toBe(false);
    expect(c.canFinish({...own, endAt:'invalid'}, 'NO_SHOW')).toBe(false);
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
    roomApi.getById.mockReturnValue(throwError(() => ({status:403})));
    const c = create().componentInstance;
    expect(c.items().length).toBe(4);
    expect(c.roomName(own)).toBe('Phòng r1');
  });
});
