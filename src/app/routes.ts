import {
  customerReceiptGuard,
  paymentGuard,
} from "./features/payment/payment.guard";
import { pricingGuard } from "./features/pricing/pricing.guard";
import { managerViewingGuard } from "./features/viewing/viewing-management.guard";
import { customerViewingGuard } from "./features/viewing/viewing.guard";

import { Routes } from "@angular/router";

import { LoginComponent } from "./features/auth/login/login.component";
import { ProfileComponent } from "./features/users/profile/profile.component";
import { NotificationsComponent } from "./features/notifications/notifications.component";
import { RegisterComponent } from "./features/auth/register/register.component";
import { ForgotPasswordComponent } from "./features/auth/forgot-password/forgot-password.component";
import { ResetPasswordComponent } from "./features/auth/reset-password/reset-password.component";
import { ChangePasswordComponent } from "./features/auth/change-password/change-password.component";

import {
  authGuard,
  guestGuard,
  ownerGuard,
  tenantGuard,
  staffBillingGuard,
} from "./core/auth/auth.guard";

export const routes: Routes = [
  {
    path: "owner/settlements",
    canActivate: [ownerGuard],
    loadComponent: () => import("./features/billing/settlement.component").then(m => m.SettlementComponent),
  },
  {
    path: "pricing",
    canActivate: [pricingGuard],
    loadComponent: () => import("./features/pricing/pricing.component").then(m => m.PricingComponent),
  },
  {
    path: "viewings/manage",
    canActivate: [managerViewingGuard],
    loadComponent: () => import("./features/viewing/viewing-management.component").then(m => m.ViewingManagementComponent),
  },
  {
    path: "viewings/new/:roomId",
    canActivate: [customerViewingGuard],
    loadComponent: () => import("./features/viewing/viewing-create.component").then(m => m.ViewingCreateComponent),
  },
  {
    path: "viewings/my",
    canActivate: [customerViewingGuard],
    loadComponent: () => import("./features/viewing/my-viewings.component").then(m => m.MyViewingsComponent),
  },
  {
    path: "rooms",
    loadComponent: () =>
      import("./features/public-rooms/public-rooms.component").then(
        (m) => m.PublicRoomsComponent,
      ),
  },
  {
    path: "",
    redirectTo: "rooms",
    pathMatch: "full",
  },
  {
    path: "login",
    component: LoginComponent,
    canActivate: [guestGuard],
  },
  {
    path: "profile",
    component: ProfileComponent,
    canActivate: [authGuard],
  },
  {
    path: "notifications",
    component: NotificationsComponent,
    canActivate: [authGuard],
  },

  {
    path: "payments/receipts/me",
    canActivate: [customerReceiptGuard],
    loadComponent: () =>
      import("./features/payment/personal-receipts.component").then((m) => m.PersonalReceiptsComponent),
  },
  {
    path: "payments/cash-handovers",
    canActivate: [paymentGuard],
    loadComponent: () => import("./features/payment/cash-reconciliation.component").then((m) => m.CashReconciliationComponent),
  },
  {
    path: "payments/deposit-receipts",
    canActivate: [paymentGuard],
    loadComponent: () =>
      import("./features/payment/deposit-receipts.component").then(
        (m) => m.DepositReceiptsComponent,
      ),
  },

  {
    path: "owner/billing",
    canActivate: [ownerGuard],
    loadComponent: () =>
      import("./features/billing/billing.component").then(
        (m) => m.BillingComponent,
      ),
  },

  {
    path: "staff/billing",
    canActivate: [staffBillingGuard],
    loadComponent: () =>
      import("./features/billing/billing.component").then((m) => m.BillingComponent),
  },

  {
    path: "tenant/invoices",
    canActivate: [tenantGuard],
    loadComponent: () =>
      import("./features/billing/tenant-invoices.component").then(
        (m) => m.TenantInvoicesComponent,
      ),
  },

  // OWNER DASHBOARD
  {
    path: "owner",
    canActivate: [ownerGuard],
    loadComponent: () =>
      import("./features/dashboard/owner/owner-dashboard.component").then(
        (module) => module.OwnerDashboardComponent,
      ),
  },

  // QUẢN LÝ TÀI KHOẢN
  {
    path: "owner/users",
    canActivate: [ownerGuard],
    loadComponent: () =>
      import("./features/users/user-management/user-management.component").then(
        (module) => module.UserManagementComponent,
      ),
  },

  // PROPERTY AND ROOM MANAGEMENT – Thiện
  {
    path: "owner/properties",
    canActivate: [ownerGuard],
    loadComponent: () =>
      import("./features/properties/property-management.component").then(
        (module) => module.PropertyManagementComponent,
      ),
  },
  {
    path: "owner/rooms",
    canActivate: [ownerGuard],
    loadComponent: () =>
      import("./features/rooms/room-management.component").then(
        (module) => module.RoomManagementComponent,
      ),
  },

  // DANH SÁCH HỢP ĐỒNG
  {
    path: "owner/contracts",
    canActivate: [ownerGuard],
    loadComponent: () =>
      import("./features/rental/contract-list/contract-list").then(
        (module) => module.ContractList,
      ),
  },

  // TẠO HỢP ĐỒNG MỚI
  // Phải đứng trước route :id
  {
    path: "owner/contracts/new",
    canActivate: [ownerGuard],
    loadComponent: () =>
      import("./features/rental/contract-create/contract-create").then(
        (module) => module.ContractCreate,
      ),
  },

  // CHI TIẾT HỢP ĐỒNG
  {
    path: "owner/contracts/:id",
    canActivate: [ownerGuard],
    loadComponent: () =>
      import("./features/rental/contract-detail/contract-detail").then(
        (module) => module.ContractDetail,
      ),
  },

  // TENANT DASHBOARD
  {
    path: "tenant",
    canActivate: [tenantGuard],
    loadComponent: () =>
      import("./features/dashboard/tenant/tenant-dashboard.component").then(
        (module) => module.TenantDashboardComponent,
      ),
  },

  // AUTH
  {
    path: "register",
    component: RegisterComponent,
    canActivate: [guestGuard],
  },
  {
    path: "forgot-password",
    component: ForgotPasswordComponent,
    canActivate: [guestGuard],
  },
  {
    path: "reset-password",
    component: ResetPasswordComponent,
    canActivate: [guestGuard],
  },
  {
    path: "change-password",
    component: ChangePasswordComponent,
    canActivate: [authGuard],
  },

  // ROUTE KHÔNG TỒN TẠI
  {
    path: "**",
    redirectTo: "login",
  },
];
