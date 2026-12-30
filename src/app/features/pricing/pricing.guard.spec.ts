import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  Router,
  RouterStateSnapshot,
  provideRouter,
} from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { pricingGuard } from './pricing.guard';

describe('PricingGuard', () => {
  const auth = {
    isAuthenticated: vi.fn(),
    role: vi.fn(),
  };

  beforeEach(() => {
    vi.resetAllMocks();
    auth.isAuthenticated.mockReturnValue(true);

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {provide: AuthService, useValue: auth},
      ],
    });
  });

  afterEach(() => TestBed.resetTestingModule());

  function run() {
    return TestBed.runInInjectionContext(() =>
      pricingGuard(
        {} as ActivatedRouteSnapshot,
        {} as RouterStateSnapshot,
      ),
    );
  }

  it.each(['OWNER', 'STAFF'])('allows %s', role => {
    auth.role.mockReturnValue(role);
    expect(run()).toBe(true);
  });

  it.each(['CUSTOMER', 'TENANT'])('denies %s', role => {
    auth.role.mockReturnValue(role);
    expect(run()).toEqual(
      TestBed.inject(Router).createUrlTree(['/profile']),
    );
  });

  it('redirects guests to login', () => {
    auth.isAuthenticated.mockReturnValue(false);
    expect(run()).toEqual(
      TestBed.inject(Router).createUrlTree(['/login']),
    );
  });
});