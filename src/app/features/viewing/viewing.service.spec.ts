import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { authInterceptor } from '../../core/auth/auth.interceptor';
import { ViewingService } from './viewing.service';

const SAMPLE_VIEWING = {
  id: 'v1', roomId: 'r1', propertyId: 'p1', customerId: 'c1', staffId: null,
  status: 'REQUESTED' as const, startAt: '2099-01-01T09:00:00', endAt: '2099-01-01T09:30:00',
  resultNotes: null, createdAt: '2026-12-01T00:00:00', updatedAt: '2026-12-01T00:00:00',
};

describe('ViewingService', () => {
  let service: ViewingService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting(),
      { provide: AuthService, useValue: { token: signal('test-jwt') } },
    ] });
    service = TestBed.inject(ViewingService); http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  it('loads public room details without JWT', () => {
    service.getPublicRoom('r1').subscribe();
    const req = http.expectOne('/api/public/rooms/r1'); expect(req.request.method).toBe('GET');
    expect(req.request.headers.has('Authorization')).toBe(false); req.flush({ id: 'r1' });
  });
  it('creates a viewing with original JWT and only the API DTO fields', () => {
    const payload = { roomId: 'r1', startAt: SAMPLE_VIEWING.startAt, endAt: SAMPLE_VIEWING.endAt };
    service.create(payload).subscribe(v => expect(v.status).toBe('REQUESTED'));
    const req = http.expectOne('/api/viewings'); expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(payload); expect(req.request.headers.get('Authorization')).toBe('Bearer test-jwt');
    req.flush(SAMPLE_VIEWING, { status: 201, statusText: 'Created' });
  });
  it('loads only the authenticated customer history endpoint', () => {
    service.mine().subscribe(items => expect(items.length).toBe(1));
    const req = http.expectOne('/api/viewings/my'); expect(req.request.method).toBe('GET');
    expect(req.request.headers.get('Authorization')).toBe('Bearer test-jwt'); req.flush([SAMPLE_VIEWING]);
  });
  it('cancels a viewing through POST and returns the updated record', () => {
    service.cancel('v1').subscribe(v => expect(v.status).toBe('CANCELLED'));
    const req = http.expectOne('/api/viewings/v1/cancel'); expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('Authorization')).toBe('Bearer test-jwt'); req.flush({ ...SAMPLE_VIEWING, status: 'CANCELLED' });
  });
});
