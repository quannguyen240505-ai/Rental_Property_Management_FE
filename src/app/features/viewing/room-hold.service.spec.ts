import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { authInterceptor } from '../../core/auth/auth.interceptor';
import { AuthService } from '../../core/auth/auth.service';
import { holdExpiration } from './room-hold.model';
import { RoomHoldService } from './room-hold.service';

describe('RoomHoldService', () => {
  let service: RoomHoldService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { token: signal('manager-test-token') } },
      ],
    });
    service = TestBed.inject(RoomHoldService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('loads the authorized property collection through the existing gateway route', () => {
    service.byProperty('property-id').subscribe();
    const request = http.expectOne({ method: 'GET', url: '/api/room-holds?propertyId=property-id' });
    expect(request.request.headers.get('Authorization')).toBe('Bearer manager-test-token');
    request.flush([]);
  });

  it('sends only the hold creation fields, with no receipt attached', () => {
    service
      .create({ viewingId: 'viewing-id', receiptReference: null, expiresAt: '2026-12-04T09:00:00' })
      .subscribe();
    const request = http.expectOne({ method: 'POST', url: '/api/room-holds' });
    expect(request.request.headers.get('Authorization')).toBe('Bearer manager-test-token');
    expect(request.request.body).toEqual({
      viewingId: 'viewing-id',
      receiptReference: null,
      expiresAt: '2026-12-04T09:00:00',
    });
    request.flush({ status: 'PENDING_VERIFICATION' }, { status: 201, statusText: 'Created' });
  });
});

describe('hold expiration', () => {
  const now = Date.parse('2026-12-31T16:30:45.432Z');

  it.each([
    [1, '2027-01-01T00:30:45'],
    [6, '2027-01-01T05:30:45'],
    [12, '2027-01-01T11:30:45'],
    [24, '2027-01-01T23:30:45'],
    [48, '2027-01-02T23:30:45'],
    [72, '2027-01-03T23:29:45'],
  ])(
    'serializes the %i-hour preset as a Vietnam LocalDateTime across a year boundary',
    (hours, expiresAt) => {
      expect(holdExpiration(hours, now)).toBe(expiresAt);
    },
  );

  it.each([0, -1, 0.05, 73, Infinity, NaN])('rejects an invalid preset %s', (hours) => {
    expect(holdExpiration(hours, now)).toBeNull();
  });
});
