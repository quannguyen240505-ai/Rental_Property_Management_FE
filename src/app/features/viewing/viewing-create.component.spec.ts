import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ViewingCreateComponent } from './viewing-create.component';

const room = { id: 'r1', propertyId: 'p1', code: 'A101', title: 'Phòng A101', propertyName: 'Khu A', monthlyRent: 1000000 };
const record = { id: 'v1', roomId: 'r1', status: 'REQUESTED', startAt: '2099-01-01T09:00:00', endAt: '2099-01-01T09:30:00' };

describe('ViewingCreateComponent', () => {
  let http: HttpTestingController;
  let component: ViewingCreateComponent;
  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([{ path: 'viewings/new/:roomId', component: ViewingCreateComponent }])] });
    http = TestBed.inject(HttpTestingController);
    const harness = await RouterTestingHarness.create();
    component = await harness.navigateByUrl('/viewings/new/r1', ViewingCreateComponent);
    http.expectOne('/api/public/rooms/r1').flush(room);
  });
  afterEach(() => http.verify());
  function fill() { component.startAt.set('2099-01-01T09:00'); component.endAt.set('2099-01-01T09:30'); }
  it('rejects incomplete or reversed date input without POST', () => {
    component.submit(); expect(component.error()).toBeTruthy();
    fill(); component.endAt.set('2099-01-01T08:00'); component.submit();
    expect(component.error()).toBeTruthy(); http.expectNone('/api/viewings');
  });
  it('sends one request and prevents double-submit and repeated booking after success', () => {
    fill(); component.submit(); component.submit();
    const req = http.expectOne('/api/viewings'); expect(req.request.body).toEqual({ roomId: 'r1', startAt: record.startAt, endAt: record.endAt });
    req.flush(record, { status: 201, statusText: 'Created' });
    expect(component.created()?.status).toBe('REQUESTED'); expect(component.saving()).toBe(false);
    component.submit(); http.expectNone('/api/viewings');
  });
  it('reports conflict and allows a new attempt', () => {
    fill(); component.submit(); http.expectOne('/api/viewings').flush({}, { status: 409, statusText: 'Conflict' });
    expect(component.error()).toBeTruthy(); expect(component.saving()).toBe(false); expect(component.created()).toBeNull();
    component.submit(); http.expectOne('/api/viewings').flush(record);
  });
});
