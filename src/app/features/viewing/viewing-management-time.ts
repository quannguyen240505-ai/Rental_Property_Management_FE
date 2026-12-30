import type { RoomHold } from './room-hold.model';

const timeZone = 'Asia/Ho_Chi_Minh';
const dateFormat = new Intl.DateTimeFormat('vi-VN', {
  weekday: 'long',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone,
});
const timeFormat = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone,
});

export function viewingTimestamp(localDateTime: string): number {
  return Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(localDateTime) ? localDateTime : localDateTime + '+07:00');
}

export function isOnTimeApprovedHold(hold: Pick<RoomHold, 'status' | 'approvedAt' | 'expiresAt'>): boolean {
  if (hold.status !== 'APPROVED' || !hold.approvedAt) return false;
  const approved = viewingTimestamp(hold.approvedAt);
  const deadline = viewingTimestamp(hold.expiresAt);
  // Date.parse truncates fractions to milliseconds, but Property compares the full timestamp.
  const subMilliseconds = (value: string) =>
    Number((/\.(\d+)/.exec(value)?.[1] ?? '').padEnd(9, '0').slice(3, 9));
  return approved < deadline ||
    (approved === deadline && subMilliseconds(hold.approvedAt) < subMilliseconds(hold.expiresAt));
}

export function viewingDate(value: string): string {
  const timestamp = viewingTimestamp(value);
  return Number.isFinite(timestamp) ? dateFormat.format(timestamp) : 'Chưa có ngày hẹn';
}

export function viewingClock(value: string): string {
  const timestamp = viewingTimestamp(value);
  return Number.isFinite(timestamp) ? timeFormat.format(timestamp) : '—';
}

export function viewingDateTime(value: string): string {
  const timestamp = viewingTimestamp(value);
  return Number.isFinite(timestamp)
    ? `${timeFormat.format(timestamp)} · ${dateFormat.format(timestamp)}`
    : 'Chưa rõ thời gian';
}

export function viewingTimeRange(startAt: string, endAt: string): string {
  return `${viewingClock(startAt)} – ${startAt.slice(0, 10) === endAt.slice(0, 10) ? viewingClock(endAt) : viewingDateTime(endAt)}`;
}
