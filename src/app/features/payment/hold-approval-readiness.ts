// Contract defined in Backend docs/room-hold/ROOM_HOLD_DEPOSIT_APPROVAL.md.
export const APPROVAL_MESSAGES = {
  ELIGIBLE: "Lượt giữ đủ điều kiện duyệt.",
  HOLD_EXPIRED: "Lượt giữ phòng đã hết hạn.",
  HOLD_NOT_APPROVABLE: "Trạng thái lượt giữ hiện tại không cho phép duyệt.",
  ROOM_NOT_RESERVED_PENDING: "Phòng không còn ở trạng thái chờ xác minh.",
  RECEIPT_NOT_FOUND: "Chưa có phiếu thu tiền cọc cho lượt giữ này.",
  RECEIPT_NOT_OWNER_VERIFIED: "Chủ trọ chưa xác minh tiền thực nhận.",
  CUSTOMER_CONFIRMATION_REQUIRED: "Khách chưa xác nhận giao tiền mặt.",
  CASH_HANDOVER_REQUIRED: "Nhân viên chưa lập yêu cầu bàn giao tiền mặt.",
  CASH_HANDOVER_NOT_RECONCILED: "Yêu cầu bàn giao đang chờ chủ trọ đối soát.",
  UNKNOWN_COLLECTOR_ROLE: "Chưa xác định được vai trò lúc thu tiền. Cần kiểm tra chứng từ gốc.",
  RECEIPT_NOT_USABLE: "Phiếu thu không hợp lệ, đã hủy hoặc đã được sử dụng.",
  RECEIPT_HOLD_MISMATCH: "Phiếu thu không khớp với thông tin lượt giữ phòng.",
} as const;

export type ApprovalReason = keyof typeof APPROVAL_MESSAGES;

export interface ApprovalReadiness {
  holdId: string;
  roomId: string;
  expiresAt: string;
  eligible: boolean;
  reasonCode: ApprovalReason;
  verificationReference?: string;
}

export function parseApprovalReadiness(
  value: unknown, hold: { id: string; roomId: string },
): ApprovalReadiness | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<ApprovalReadiness>;
  if (
    row.holdId !== hold.id || row.roomId !== hold.roomId ||
    typeof row.expiresAt !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/.test(row.expiresAt) ||
    !Number.isFinite(Date.parse(row.expiresAt)) ||
    typeof row.eligible !== "boolean" || typeof row.reasonCode !== "string" ||
    !Object.hasOwn(APPROVAL_MESSAGES, row.reasonCode) ||
    row.eligible !== (row.reasonCode === "ELIGIBLE")
  ) return null;

  const reference = row.verificationReference;
  if (row.eligible
    ? typeof reference !== "string" || !reference || reference.trim() !== reference || reference.length > 100
    : Object.hasOwn(row, "verificationReference")) return null;

  return row as ApprovalReadiness;
}

export function approvalHttpMessage(status: number): string {
  switch (status) {
    case 400: return "Thông tin yêu cầu duyệt giữ phòng không hợp lệ.";
    case 401: return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
    case 403: return "Bạn không có quyền duyệt lượt giữ phòng này.";
    case 404: return "Không tìm thấy lượt giữ phòng.";
    case 409: return "Máy chủ chưa chấp nhận duyệt. Đang kiểm tra lại trạng thái lượt giữ và phiếu thu.";
    case 503: return "Dịch vụ kiểm tra điều kiện duyệt đang gián đoạn. Vui lòng thử lại.";
    default: return "Không kiểm tra được điều kiện duyệt giữ phòng. Vui lòng thử lại.";
  }
}
