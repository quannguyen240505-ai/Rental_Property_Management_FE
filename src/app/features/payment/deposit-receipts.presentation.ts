import { HOLD_STATUS_LABELS, RoomHoldStatus } from "../viewing/room-hold.model";
import { DepositReceipt, HoldCollectionEligibility, ReceiptAudit } from "./payment.service";

const vietnamDateTime = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Ho_Chi_Minh",
  hourCycle: "h23",
});

export function paymentTimestamp(value: string, localZone = "Z"): number {
  return Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : value + localZone);
}

export function paymentDate(value: string | undefined, localZone = "Z"): string {
  if (!value) return "Chưa có thông tin";
  const instant = paymentTimestamp(value, localZone);
  return Number.isFinite(instant) ? vietnamDateTime.format(instant) : "Chưa rõ thời gian";
}

export function holdStatusLabel(status: string): string {
  return Object.hasOwn(HOLD_STATUS_LABELS, status)
    ? HOLD_STATUS_LABELS[status as RoomHoldStatus]
    : "Chưa rõ trạng thái";
}

export function receiptStatusLabel(status: string): string {
  switch (status) {
    case "REPORTED":
      return "Đã ghi nhận";
    case "CUSTOMER_CONFIRMED":
      return "Khách đã xác nhận";
    case "OWNER_VERIFIED":
      return "Chủ trọ đã xác minh";
    case "RECONCILED":
      return "Đã đối soát";
    case "TRANSFERRED":
      return "Đã bàn giao";
    case "CANCELLED":
      return "Đã hủy";
    default:
      return "Chưa rõ trạng thái";
  }
}

export function auditLabel(reason: string): string {
  switch (reason) {
    case "CUSTOMER_CONFIRMATION":
      return "Khách hàng xác nhận biên nhận";
    case "OWNER_VERIFICATION":
      return "Chủ trọ xác minh tiền thực nhận";
    case "CASH_HANDOVER_REQUESTED":
      return "Nhân viên gửi bàn giao tiền mặt";
    case "CASH_HANDOVER_RECEIVED":
      return "Chủ trọ xác nhận nhận bàn giao";
    default:
      return "Thay đổi phiếu thu";
  }
}

export function collectionBlock(hold: HoldCollectionEligibility, now: number): string {
  if (hold.holdStatus === "EXPIRED" || hold.reason === "HOLD_EXPIRED" || Date.parse(hold.expiresAt) <= now) {
    return "Lượt giữ phòng đã qua hạn thu cọc.";
  }
  if (hold.reason === "INVALID_ROOM_STATUS") return "Trạng thái phòng hiện tại chưa cho phép thu cọc.";
  return "Lượt giữ phòng hiện chưa đủ điều kiện thu cọc.";
}

interface ProgressStep {
  label: string;
  detail: string;
  state: "done" | "current" | "waiting" | "unavailable";
}

export function receiptProgress(
  holdStatus: string | undefined,
  receipt: DepositReceipt | null,
  audit: ReceiptAudit[] | null,
  knownCustomerConfirmation = false,
  deadlinePassed = false,
): ProgressStep[] {
  const confirmed =
    knownCustomerConfirmation || !!receipt?.customerConfirmedAt ||
    receipt?.status === "CUSTOMER_CONFIRMED" ||
    !!receipt && !!audit?.some((entry) =>
      entry.reason === "CUSTOMER_CONFIRMATION" && entry.changedBy === receipt.customerId,
    );
  const verified =
    receipt?.status === "OWNER_VERIFIED" || !!audit?.some((entry) => entry.reason === "OWNER_VERIFICATION");
  const approved = holdStatus === "APPROVED" || holdStatus === "CONSUMED";
  const closed = !approved && (deadlinePassed || holdStatus === "EXPIRED" || holdStatus === "CANCELLED");
  const closure =
    deadlinePassed && holdStatus === "PENDING_VERIFICATION"
      ? "Đã qua hạn duyệt"
      : holdStatusLabel(holdStatus ?? "");
  const cancelled = receipt?.status === "CANCELLED";
  const transfer = receipt?.paymentMethod === "BANK_TRANSFER";
  const awaitingConfirmation = !!receipt && !transfer && !cancelled && !closed &&
    (receipt.customerConfirmedAt === null || receipt.status === "REPORTED");
  return [
    {
      label: "Tạo giữ phòng",
      detail: holdStatus ? "Đã tạo" : "Chọn lượt giữ phòng",
      state: holdStatus ? "done" : "current",
    },
    {
      label: "Lập phiếu thu",
      detail: receipt
        ? cancelled
          ? "Phiếu đã hủy"
          : "Đã lập phiếu"
        : closed
          ? "Lượt giữ đã kết thúc"
          : "Chưa có phiếu",
      state: receipt
        ? cancelled
          ? "unavailable"
          : "done"
        : closed
          ? "unavailable"
          : holdStatus
            ? "current"
            : "waiting",
    },
    {
      label: "Khách xác nhận",
      detail: confirmed
        ? "Đã xác nhận biên nhận"
        : transfer
          ? "Không yêu cầu xác nhận tiền mặt"
          : awaitingConfirmation
            ? "Chờ khách xác nhận"
            : receipt
              ? receipt.customerConfirmedAt === null || audit !== null
                ? "Khách chưa xác nhận"
                : "Chưa tải được dữ liệu xác nhận"
              : "Sau khi lập phiếu tiền mặt",
      state: confirmed
        ? "done"
        : transfer || cancelled || closed
          ? "unavailable"
          : awaitingConfirmation
            ? "current"
            : "waiting",
    },
    {
      label: "Chủ trọ xác minh",
      detail: verified ? "Đã xác minh" : cancelled ? "Phiếu đã hủy" : "Chưa xác minh",
      state: verified ? "done" : cancelled ? "unavailable" : receipt && !closed ? "current" : "waiting",
    },
    {
      label: "Duyệt giữ phòng",
      detail: approved || closed ? closure : "Chờ chủ trọ duyệt",
      state: approved ? "done" : closed ? "unavailable" : verified ? "current" : "waiting",
    },
  ];
}

export function cashHandoverLabel(status: string): string {
  switch (status) {
    case "NOT_HANDED_OVER": return "Chưa bàn giao tiền mặt";
    case "PENDING": return "Chờ chủ trọ đối soát";
    case "RECEIVED": return "Đã đối soát";
    case "REJECTED": return "Bàn giao bị từ chối";
    default: return "Chưa rõ trạng thái bàn giao";
  }
}
