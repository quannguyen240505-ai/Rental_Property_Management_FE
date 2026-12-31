import { RoomStatus } from '../rooms/room.model';
import { vietnamNow } from './viewing.model';

export const HOLD_STATUS_LABELS = {
  PENDING_VERIFICATION: 'Chờ xác minh',
  APPROVED: 'Đã duyệt',
  CANCELLED: 'Đã hủy',
  EXPIRED: 'Đã hết hạn',
  CONSUMED: 'Đã dùng cho hợp đồng',
};

export type RoomHoldStatus = keyof typeof HOLD_STATUS_LABELS;

export interface CreateRoomHoldRequest {
  viewingId: string;
  receiptReference: string | null;
  expiresAt: string;
}

export interface RoomHold {
  id: string;
  viewingId: string;
  roomId: string;
  propertyId: string;
  customerId: string;
  customerName?: string;
  createdBy: string;
  receiptReference: string | null;
  expiresAt: string;
  status: RoomHoldStatus;
  roomStatus: RoomStatus;
  approvedBy: string | null;
  approvedAt: string | null;
  verificationReference: string | null;
  closedBy: string | null;
  closedAt: string | null;
  depositResolutionReference: string | null;
  createdAt: string;
  updatedAt: string;
}

export const HOLD_DURATIONS = [1, 6, 12, 24, 48, 72] as const;
export const DEFAULT_HOLD_HOURS = 24;

export function holdExpiration(hours: number, now: number): string | null {
  if (!HOLD_DURATIONS.some((duration) => duration === hours) || !Number.isFinite(now)) {
    return null;
  }
  // Leave a minute of headroom for clock skew at the server's 72-hour limit.
  const minutes = hours * 60 - (hours === 72 ? 1 : 0);
  return vietnamNow(new Date(now + minutes * 60_000));
}

export function roomHoldError(error: unknown): string {
  switch ((error as { status?: number } | null)?.status) {
    case 400:
      return 'Thời hạn giữ phòng không hợp lệ. Hãy kiểm tra giờ trên thiết bị và chọn lại thời hạn.';
    case 401:
      return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
    case 403:
      return 'Bạn không có quyền giữ phòng cho lịch xem này.';
    case 404:
      return 'Không tìm thấy lịch xem hoặc phòng.';
    case 409:
      return 'Lịch có thể đã được giữ hoặc phòng không còn trống.';
    default:
      return 'Chưa xác nhận được kết quả giữ phòng. Hãy kiểm tra trạng thái trước khi thử lại.';
  }
}
