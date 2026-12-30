import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { authInterceptor } from '../../core/auth/auth.interceptor';
import { ViewingManagementService } from './viewing-management.service';

describe('ViewingManagementService', () => {
  let service: ViewingManagementService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting(), { provide: AuthService, useValue: { token: signal('manager-jwt') } }] });
    service = TestBed.inject(ViewingManagementService); http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  it('loads management history with JWT', () => {
    service.list().subscribe(); const r = http.expectOne('/api/viewings/manage');
    expect(r.request.method).toBe('GET'); expect(r.request.headers.get('Authorization')).toBe('Bearer manager-jwt'); r.flush([]);
  });
  it('claims through POST', () => {
    service.claim('v1').subscribe(); const r = http.expectOne('/api/viewings/v1/claim');
    expect(r.request.method).toBe('POST'); expect(r.request.body).toEqual({}); r.flush({ status: 'CONFIRMED' });
  });
  it('sends only result and notes', () => {
    service.finish('v1', 'COMPLETED', 'QA').subscribe(); const r = http.expectOne('/api/viewings/v1/result');
    expect(r.request.method).toBe('PATCH'); expect(r.request.body).toEqual({ result: 'COMPLETED', notes: 'QA' }); r.flush({ status: 'COMPLETED' });
  });
});
