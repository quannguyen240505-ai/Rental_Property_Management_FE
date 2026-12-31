import { InjectionToken } from "@angular/core";

/**
 * Feature gate for DRAFT edit/cancel UI.
 * Default OFF until cross-service Payment TOPUP vs Rental DRAFT race protection is finalized.
 */
export const DRAFT_MANAGEMENT_ENABLED = new InjectionToken<boolean>(
  "DRAFT_MANAGEMENT_ENABLED",
  { providedIn: "root", factory: () => false },
);
