import { InjectionToken } from "@angular/core";

/** Enable only in an isolated integration build after Backend/Rental acceptance. */
export const TENANT_ROLE_PROMOTION_ENABLED = new InjectionToken<boolean>(
  "TENANT_ROLE_PROMOTION_ENABLED",
  { providedIn: "root", factory: () => false },
);
