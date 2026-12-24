import { HttpErrorResponse } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { UserAccount, RoleChangeHistory } from "./user-management.model";
import { AuthService } from "../../../core/auth/auth.service";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validPromotionUuid(value: string): boolean {
  return uuidPattern.test(value) && value !== "00000000-0000-0000-0000-000000000000";
}

export interface PromotionIntent {
  targetId: string;
  contractId: string;
  reason: string;
  key: string;
  uncertain?: boolean;
  requiresReconciliation?: boolean;
}

/** Retain an uncertain operation across dialog close/navigation within the same
 * authenticated SPA session. Never share an operation with a replacement login.
 * No token or account data is written to browser storage. */
@Injectable({ providedIn: "root" })
export class TenantPromotionIntents {
  private readonly auth = inject(AuthService);
  private session: number | null = null;
  private pending = new Map<string, PromotionIntent>();

  private syncSession(): boolean {
    const current = this.auth.activeSessionId();
    if (current === null || this.auth.role() !== "OWNER" || current !== this.session) {
      this.pending.clear();
      this.session = current;
    }
    return current !== null && this.auth.role() === "OWNER";
  }

  get(targetId: string): PromotionIntent | undefined {
    return this.syncSession() ? this.pending.get(targetId) : undefined;
  }

  prepare(targetId: string, contractId: string, reason: string): PromotionIntent {
    if (!this.syncSession()) throw new Error("OWNER session required");
    const previous = this.pending.get(targetId);
    if (previous) {
      if (previous.contractId !== contractId || previous.reason !== reason) {
        throw new Error("Unresolved promotion intent");
      }
      return previous;
    }
    const intent = { targetId, contractId, reason, key: crypto.randomUUID() };
    this.pending.set(targetId, intent);
    return intent;
  }

  markUncertain(intent: PromotionIntent): void {
    if (this.syncSession() && this.pending.get(intent.targetId)?.key === intent.key) {
      intent.uncertain = true;
    }
  }

  requireReconciliation(intent: PromotionIntent): void {
    if (this.syncSession() && this.pending.get(intent.targetId)?.key === intent.key) {
      intent.requiresReconciliation = true;
    }
  }

  complete(intent: PromotionIntent): void {
    if (this.syncSession() && this.pending.get(intent.targetId)?.key === intent.key) {
      this.pending.delete(intent.targetId);
    }
  }
}

export function promotionError(error: HttpErrorResponse): string {
  switch (error.error?.code) {
    case "RENTAL_INTEGRATION_REQUIRED": return "Tính năng xác minh hợp đồng chưa được bật.";
    case "RENTAL_NOT_ELIGIBLE": return "Rental chưa xác nhận hợp đồng đủ điều kiện cấp vai trò.";
    case "RENTAL_EVIDENCE_CONFLICT": return "Bằng chứng thuê đang mâu thuẫn. Kiểm tra hợp đồng với Rental.";
    case "RENTAL_VERIFIER_UNAVAILABLE": return "Không thể xác minh qua Rental. Thử lại cùng yêu cầu.";
    case "ACCOUNT_CONCURRENT_UPDATE":
    case "ACCOUNT_NOT_ELIGIBLE": return "Tài khoản đã thay đổi hoặc không đủ điều kiện. Làm mới danh sách và kiểm tra lại.";
    case "IDEMPOTENCY_CONFLICT": return "Yêu cầu đã xung đột với trạng thái hiện tại. Kiểm tra tài khoản và lịch sử phân quyền.";
  }
  if (error.status === 0 || error.status >= 500)
    return "Chưa xác định được kết quả. Thử lại cùng yêu cầu, không tạo yêu cầu khác.";
  if (error.status === 401) return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
  if (error.status === 403) return "Bạn không có quyền thực hiện thao tác.";
  if (error.status === 404) return "Không tìm thấy tài khoản hoặc hợp đồng.";
  return "Không thể cấp vai trò. Kiểm tra lại tài khoản và hợp đồng.";
}

/** Account/history are observations, not proof that a specific operation committed.
 * Never infer receipt identity from reason/contract or a missing history row. */
export function inspectPromotion(
  intent: PromotionIntent, account: UserAccount, history: RoleChangeHistory[],
): "TENANT" | "CUSTOMER" | "BLOCKED" | "INVALID" {
  if (!account || account.id !== intent.targetId ||
      !["CUSTOMER", "TENANT", "STAFF", "OWNER"].includes(account.role) ||
      !["ACTIVE", "LOCKED"].includes(account.status) ||
      !Array.isArray(history) || history.some(row => !row || row.targetUserId !== intent.targetId)) {
    return "INVALID";
  }
  if (account.status !== "ACTIVE") return "BLOCKED";
  if (account.role === "TENANT") return "TENANT";
  return account.role === "CUSTOMER" ? "CUSTOMER" : "BLOCKED";
}
