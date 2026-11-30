import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { PropertyService } from '../properties/property.service';
import { ProfileService } from '../users/profile/profile.service';
import { ViewingService } from './viewing.service';
import { ViewingManagementService } from './viewing-management.service';
import { ViewingManagementComponent } from './viewing-management.component';
import { Viewing } from './viewing.model';

const pending: Viewing = { id:'v1', roomId:'r1', propertyId:'p1', customerId:'c1', staffId:null, status:'REQUESTED', startAt:'2099-01-01T09:00:00', endAt:'2099-01-01T09:30:00', resultNotes:null, createdAt:'2026-12-01T00:00:00', updatedAt:'2026-12-01T00:00:00' };
const own: Viewing = {...pending, id:'v2', status:'CONFIRMED', staffId:'s1'};
const other: Viewing = {...own, id:'v3', staffId:'s2'};
const closed: Viewing = {...own, id:'v4', status:'CANCELLED'};
describe('ViewingManagementComponent', () => {
  const role = signal<string | null>('STAFF');
  const api = { list: vi.fn(), claim: vi.fn(), finish: vi.fn() };
  beforeEach(() => {
    vi.resetAllMocks(); role.set('STAFF');
    api.list.mockReturnValue(of([pending, own, other, closed]));
    api.claim.mockReturnValue(of({...pending, status:'CONFIRMED', staffId:'s1'}));
    api.finish.mockReturnValue(of({...own, status:'COMPLETED', resultNotes:'QA'}));
    TestBed.configureTestingModule({ imports:[ViewingManagementComponent], providers:[
      {provide: AuthService, useValue:{role}}, {provide: ViewingManagementService, useValue:api},
      {provide: ProfileService, useValue:{getProfile:()=>of({id:'s1'})}},
      {provide: PropertyService, useValue:{list:()=>of([])}},
      {provide: ViewingService, useValue:{publicRooms:()=>of([])}},
    ] });
  });
  function create() { const f = TestBed.createComponent(ViewingManagementComponent); f.detectChanges(); return f; }
  it('loads all statuses and filters', () => { const c=create().componentInstance; expect(c.items().length).toBe(4); c.filter.set('CANCELLED'); expect(c.filtered()).toEqual([closed]); });
  it('updates a claimed record without removing it from history', () => { const c=create().componentInstance; c.claim(pending); expect(api.claim).toHaveBeenCalledWith('v1'); expect(c.items()[0].status).toBe('CONFIRMED'); });
  it('staff cannot finish a record claimed by another actor', () => { const c=create().componentInstance; c.openResult(other); c.finish(other,'COMPLETED'); expect(c.canFinish(other)).toBe(false); expect(api.finish).not.toHaveBeenCalled(); });
  it('owner can finish records handled by another actor', () => { role.set('OWNER'); const c=create().componentInstance; expect(c.canFinish(other)).toBe(true); });
  it('staff can finish own confirmed viewing', () => { const c=create().componentInstance; c.openResult(own); c.notes.set('QA'); c.finish(own,'COMPLETED'); expect(api.finish).toHaveBeenCalledWith('v2','COMPLETED','QA'); expect(c.items()[1].status).toBe('COMPLETED'); });
  it('blocks notes over 1000 characters', () => { const c=create().componentInstance; c.openResult(own); c.notes.set('x'.repeat(1001)); c.finish(own,'NO_SHOW'); expect(api.finish).not.toHaveBeenCalled(); });
  it('clears old records and shows error on denied list', () => { const c=create().componentInstance; api.list.mockReturnValue(throwError(()=>({status:403}))); c.load(); expect(c.items()).toEqual([]); expect(c.error()).toContain('không có quyền'); });
});
