import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { roleHome } from '../../core/auth/role-home';

export const managerViewingGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.isAuthenticated()) return router.createUrlTree(['/login']);
  const role = auth.role();
  return role === 'OWNER' || role === 'STAFF' ? true : router.parseUrl(roleHome(role));
};
