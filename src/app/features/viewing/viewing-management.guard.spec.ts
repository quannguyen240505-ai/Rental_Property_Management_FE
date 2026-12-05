import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { managerViewingGuard } from './viewing-management.guard';

describe('managerViewingGuard', () => {
  const authenticated = signal(false), role = signal<string | null>(null);
  beforeEach(() => {
    authenticated.set(false); role.set(null);
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: AuthService, useValue: { isAuthenticated: authenticated, role } }] });
  });
  function result() {
    const value = TestBed.runInInjectionContext(() => managerViewingGuard({} as never, {} as never));
    return typeof value === 'boolean' ? value : TestBed.inject(Router).serializeUrl(value as UrlTree);
  }
  it('redirects guests', () => expect(result()).toBe('/login'));
  it.each(['OWNER', 'STAFF'])('allows %s', r => { authenticated.set(true); role.set(r); expect(result()).toBe(true); });
  it.each([['CUSTOMER','/rooms'],['TENANT','/tenant']])('blocks %s', (r,path) => { authenticated.set(true); role.set(r); expect(result()).toBe(path); });
});
