import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MyViewingsComponent } from './my-viewings.component';
import { Viewing } from './viewing.model';

const item: Viewing = { id: 'v1', roomId: 'r1', propertyId: 'p1', customerId: 'c1', staffId: null, status: 'REQUESTED', startAt: '2099-01-01T09:00:00', endAt: '2099-01-01T09:30:00', resultNotes: null, createdAt: '2026-12-01T00:00:00', updatedAt: '2026-12-01T00:00:00' };

describe('MyViewingsComponent', () => {
  let component: MyViewingsComponent;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [MyViewingsComponent], providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController); component = TestBed.createComponent(MyViewingsComponent).componentInstance;
    http.expectOne('/api/viewings/my').flush([item]);
    http.expectOne('/api/public/rooms').flush([{ id: 'r1', title: 'Phòng A101', propertyName: 'Khu A' }]);
  });
  afterEach(() => http.verify());
  it('shows returned history and uses public room metadata when available', () => {
    expect(component.items()).toEqual([item]); expect(component.roomName('r1')).toBe('Phòng A101');
    expect(component.roomName('unknown')).toContain('unknown');
  });
  it('requires confirmation and updates only after successful cancellation', () => {
    component.cancel(item); http.expectNone('/api/viewings/v1/cancel');
    component.confirmId.set('v1'); component.cancel(item); component.cancel(item);
    const req = http.expectOne('/api/viewings/v1/cancel'); expect(component.items()[0].status).toBe('REQUESTED');
    req.flush({ ...item, status: 'CANCELLED' }); expect(component.items()[0].status).toBe('CANCELLED');
    expect(component.canCancel(component.items()[0])).toBe(false);
  });
  it('keeps current status when cancellation is rejected', () => {
    component.confirmId.set('v1'); component.cancel(item);
    http.expectOne('/api/viewings/v1/cancel').flush({}, { status: 409, statusText: 'Conflict' });
    expect(component.items()[0].status).toBe('REQUESTED'); expect(component.error()).toBeTruthy(); expect(component.busy()).toBeNull();
  });
});
