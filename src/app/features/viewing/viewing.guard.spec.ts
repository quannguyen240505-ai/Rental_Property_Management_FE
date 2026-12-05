import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { customerViewingGuard } from './viewing.guard';

describe('customerViewingGuard', () => {
  const authenticated = signal(false), role = signal<string | null>(null);
  beforeEach(() => {
    authenticated.set(false); role.set(null);
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: AuthService, useValue: { isAuthenticated: authenticated, role } }] });
  });
  function result() {
    const value = TestBed.runInInjectionContext(() => customerViewingGuard({} as never, {} as never));
    return typeof value === 'boolean' ? value : TestBed.inject(Router).serializeUrl(value as UrlTree);
  }
  it('redirects guests to login', () => expect(result()).toBe('/login'));
  it.each(['CUSTOMER', 'TENANT'])('allows %s', candidate => { authenticated.set(true); role.set(candidate); expect(result()).toBe(true); });
  it.each([['OWNER','/owner'],['STAFF','/profile']])('blocks %s from customer viewing pages', (candidate, path) => { authenticated.set(true); role.set(candidate); expect(result()).toBe(path); });
});
