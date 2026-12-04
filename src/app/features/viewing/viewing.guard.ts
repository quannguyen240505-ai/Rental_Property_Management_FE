import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { roleHome } from '../../core/auth/role-home';

export const customerViewingGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.isAuthenticated()) return router.createUrlTree(['/login']);
  const role = auth.role();
  return role === 'CUSTOMER' || role === 'TENANT' ? true : router.parseUrl(roleHome(role));
};
