import { Component, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { provideRouter, Router } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { beforeEach, describe, expect, it } from "vitest";
import { AuthService } from "./core/auth/auth.service";
import { roleHome } from "./core/auth/role-home";
import { routes } from "./routes";

@Component({ template: "Integration route reached" })
class IntegrationPage {}

const access = [
  { url: "/pricing?propertyId=qa#rates", roles: ["OWNER", "STAFF"] },
  { url: "/owner/settlements?checkoutId=qa", roles: ["OWNER"] },
  { url: "/owner/billing", roles: ["OWNER"] },
  { url: "/staff/billing", roles: ["STAFF"] },
  { url: "/tenant/invoices?paymentReturn=1", roles: ["TENANT"] },
  { url: "/payments/deposit-receipts", roles: ["OWNER", "STAFF"] },
  { url: "/payments/cash-handovers", roles: ["OWNER", "STAFF"] },
  { url: "/payments/receipts/me", roles: ["CUSTOMER", "TENANT"] },
  { url: "/viewings/manage", roles: ["OWNER", "STAFF"], viewing: true },
  { url: "/viewings/new/room-qa", roles: ["CUSTOMER", "TENANT"], viewing: true },
  { url: "/viewings/my", roles: ["CUSTOMER", "TENANT"], viewing: true },
  { url: "/owner/contracts/new", roles: ["OWNER"] },
  { url: "/owner/properties", roles: ["OWNER"] },
  { url: "/notifications", roles: ["OWNER", "STAFF", "TENANT", "CUSTOMER", "UNRECOGNIZED"] },
];

describe("Pricing and Finance merge direct URL authorization", () => {
  const role = signal<string | null>(null);
  const token = signal<string | null>(null);

  beforeEach(() => {
    role.set(null);
    token.set(null);
    TestBed.configureTestingModule({
      providers: [
        // Preserve the production route paths, redirects and real guards.
        // Replace only page bodies so navigation cannot call a business API.
        provideRouter(routes.map(route => route.redirectTo !== undefined ? route : {
          ...route, loadComponent: undefined, component: IntegrationPage,
        })),
        { provide: AuthService, useValue: { role, token, isAuthenticated: () => token() !== null } },
      ],
    });
  });

  it.each(["OWNER", "STAFF", "TENANT", "CUSTOMER", "UNRECOGNIZED", null])(
    "enforces the existing role contract for direct URLs as %s", async candidate => {
      role.set(candidate);
      token.set(candidate === null ? null : "integration-test-token");
      const harness = await RouterTestingHarness.create();
      const router = TestBed.inject(Router);
      for (const entry of access) {
        await harness.navigateByUrl(entry.url);
        const allowed = candidate !== null && entry.roles.includes(candidate);
        const rejected = candidate === null ? "/login" : entry.viewing ? roleHome(candidate) : "/profile";
        expect(router.url, String(candidate) + " at " + entry.url).toBe(allowed ? entry.url : rejected);
        expect(harness.routeNativeElement?.textContent).toContain("Integration route reached");
      }
    },
  );

  it("keeps new-contract matching before the contract ID route and preserves redirects", async () => {
    role.set("OWNER");
    token.set("integration-test-token");
    const harness = await RouterTestingHarness.create();
    const router = TestBed.inject(Router);
    await harness.navigateByUrl("/owner/contracts/new");
    expect(router.routerState.snapshot.root.firstChild?.routeConfig?.path).toBe("owner/contracts/new");
    await harness.navigateByUrl("/");
    expect(router.url).toBe("/rooms");
    await harness.navigateByUrl("/unknown-integration-path");
    expect(router.url).toBe("/owner");
    token.set(null);
    await harness.navigateByUrl("/unknown-integration-path");
    expect(router.url).toBe("/login");
  });
});
