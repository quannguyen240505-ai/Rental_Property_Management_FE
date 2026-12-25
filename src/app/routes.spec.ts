import { pricingGuard } from './features/pricing/pricing.guard';
import { describe, expect, it } from "vitest";
import { authGuard, guestGuard, ownerGuard, staffBillingGuard, tenantGuard } from "./core/auth/auth.guard";
import { customerReceiptGuard, paymentGuard } from "./features/payment/payment.guard";
import { managerViewingGuard } from "./features/viewing/viewing-management.guard";
import { customerViewingGuard } from "./features/viewing/viewing.guard";
import { routes } from "./routes";

describe("Application routing after foundation refactor", () => {
  it("protects and lazy-loads the pricing route", () => {
    const pricing = routes.find(route => route.path === "pricing");
    expect(pricing?.canActivate).toContain(pricingGuard);
    expect(pricing?.loadComponent).toBeTypeOf("function");
  });
  it("giữ URL và guard của hai dashboard", () => {
    const owner = routes.find((route) => route.path === "owner");
    const tenant = routes.find((route) => route.path === "tenant");
    expect(owner?.canActivate).toContain(ownerGuard);
    expect(tenant?.canActivate).toContain(tenantGuard);
    expect(owner?.loadComponent).toBeTypeOf("function");
    expect(tenant?.loadComponent).toBeTypeOf("function");
  });

  it("giữ route quản lý tài khoản OWNER và chuyển sang lazy loading", () => {
    const users = routes.find((route) => route.path === "owner/users");
    expect(users?.canActivate).toContain(ownerGuard);
    expect(users?.loadComponent).toBeTypeOf("function");
    expect(users?.component).toBeUndefined();
  });

  it("giữ nguyên route Profile và Notification", () => {
    expect(routes.some((route) => route.path === "profile")).toBe(true);
    expect(routes.some((route) => route.path === "notifications")).toBe(true);
  });

  it.each([
    ["viewings/manage", managerViewingGuard],
    ["viewings/new/:roomId", customerViewingGuard],
    ["viewings/my", customerViewingGuard],
    ["owner/billing", ownerGuard],
    ["owner/settlements", ownerGuard],
    ["staff/billing", staffBillingGuard],
    ["tenant/invoices", tenantGuard],
    ["payments/receipts/me", customerReceiptGuard],
    ["payments/cash-handovers", paymentGuard],
    ["payments/deposit-receipts", paymentGuard],
  ])("keeps %s lazy and protected by its role guard", (path, guard) => {
    const route = routes.find((entry) => entry.path === path);
    expect(route?.canActivate).toEqual([guard]);
    expect(route?.loadComponent).toBeTypeOf("function");
  });

  it("preserves public entry, auth redirects and route matching order", () => {
    const paths = routes.map((route) => route.path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(routes.find((route) => route.path === "rooms")?.canActivate).toBeUndefined();
    expect(routes.find((route) => route.path === "")).toMatchObject({ redirectTo: "rooms", pathMatch: "full" });
    expect(routes.find((route) => route.path === "login")?.canActivate).toEqual([guestGuard]);
    expect(routes.find((route) => route.path === "notifications")?.canActivate).toEqual([authGuard]);
    expect(paths.indexOf("owner/contracts/new")).toBeLessThan(paths.indexOf("owner/contracts/:id"));
    expect(routes.at(-1)).toMatchObject({ path: "**", redirectTo: "login" });
  });
});
