import { HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import type { RoomHold } from "../features/viewing/room-hold.model";
export interface TenantProfile {
  id: string;
  userId: string | null;
  fullName: string;
  phone: string | null;
  email: string | null;
}
export interface Hold {
  id: string;
  propertyId: string;
  roomId: string;
  customerId: string;
  customerName?: string;
  status: string;
  expiresAt: string;
}
export interface RoomEligibility {
  roomId: string;
  propertyId: string;
  eligible: boolean;
  roomStatus: string;
  requiresHoldId: boolean;
  holdStatus: string | null;
  holdId: string | null;
  customerId: string | null;
  reason: string | null;
}
@Injectable({ providedIn: "root" })
export class DemoDataService {
  private http = inject(HttpClient);
  tenants() {
    return this.http.get<TenantProfile[]>("/api/tenant-profiles");
  }
  tenant(id: string) {
    return this.http.get<TenantProfile>(
      "/api/tenant-profiles/" + encodeURIComponent(id),
    );
  }
  createTenant(body: Omit<TenantProfile, "id">) {
    return this.http.post<TenantProfile>("/api/tenant-profiles", body);
  }
  users() {
    return this.http.get<
      {
        id: string;
        fullName: string;
        phone: string;
        email: string;
        role: string;
        status: string;
      }[]
    >("/api/users");
  }
  holds(propertyId: string) {
    return this.http.get<Hold[]>("/api/room-holds", { params: { propertyId } });
  }
  roomEligibility(id: string) {
    return this.http.get<RoomEligibility>(
      "/api/rooms/" + encodeURIComponent(id) + "/contract-eligibility",
    );
  }
  approveHold(id: string, verificationReference: string) {
    return this.http.post<RoomHold>(
      "/api/room-holds/" + encodeURIComponent(id) + "/approve",
      { verificationReference },
    );
  }
}
