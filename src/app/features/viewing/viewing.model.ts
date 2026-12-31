export type ViewingStatus = 'REQUESTED' | 'CONFIRMED' | 'COMPLETED' | 'NO_SHOW' | 'CANCELLED';

export interface ViewingRequest {
  roomId: string;
  startAt: string;
  endAt: string;
}

export interface Viewing {
  id: string;
  roomId: string;
  propertyId: string;
  customerId: string;
  customerName?: string;
  staffId: string | null;
  status: ViewingStatus;
  startAt: string;
  endAt: string;
  resultNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ViewingRoom {
  id: string;
  propertyId: string;
  propertyName: string;
  code: string;
  title: string;
  monthlyRent: number;
}

export const VIEWING_LABELS: Record<ViewingStatus, string> = {
  REQUESTED: 'Chờ tiếp nhận', CONFIRMED: 'Đã xác nhận', COMPLETED: 'Đã xem phòng',
  NO_SHOW: 'Không đến xem', CANCELLED: 'Đã hủy',
};

// Backend uses LocalDateTime in Asia/Ho_Chi_Minh, not UTC instants.
export function vietnamNow(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const part = (key: string) => parts.find(p => p.type === key)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}:${part('second')}`;
}

export function viewingTime(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return null;
  const time = value.length === 16 ? value + ':00' : value;
  const date = new Date(time + 'Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 19) === time ? time : null;
}

export function validateViewingTimes(start: string, end: string, now = vietnamNow()): string | null {
  const a = viewingTime(start), b = viewingTime(end);
  if (!a || !b) return 'Vui lòng chọn ngày và giờ hợp lệ.';
  if (a <= now) return 'Giờ bắt đầu phải ở tương lai (giờ Việt Nam).';
  if (b <= a) return 'Giờ kết thúc phải sau giờ bắt đầu.';
  return null;
}

export function canCancelViewing(item: Viewing, now = vietnamNow()): boolean {
  return (item.status === 'REQUESTED' || item.status === 'CONFIRMED') && item.startAt > now;
}

export function viewingError(error: unknown): string {
  const status = (error as { status?: number } | null)?.status;
  switch (status) {
    case 400: return 'Thông tin lịch xem không hợp lệ. Vui lòng kiểm tra ngày giờ.';
    case 401: return 'Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.';
    case 403: return 'Tài khoản không có quyền thực hiện thao tác này.';
    case 404: return 'Không tìm thấy phòng hoặc lịch xem.';
    case 409: return 'Phòng hoặc lịch xem không còn khả dụng, hoặc lịch bị trùng. Vui lòng tải lại.';
    default: return 'Không thể kết nối hoặc xử lý yêu cầu. Vui lòng thử lại.';
  }
}
