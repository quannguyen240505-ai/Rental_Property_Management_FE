import { describe, expect, it } from 'vitest';
import { canCancelViewing, validateViewingTimes, vietnamNow, viewingTime, Viewing } from './viewing.model';

describe('Viewing time rules', () => {
  it('uses Vietnam wall time even if the browser is in another timezone', () => {
    expect(vietnamNow(new Date('2026-12-01T18:30:00Z'))).toBe('2026-12-02T01:30:00');
  });
  it('normalizes datetime-local without converting to UTC', () => {
    expect(viewingTime('2026-12-02T09:15')).toBe('2026-12-02T09:15:00');
    expect(viewingTime('2026-02-30T09:15')).toBeNull();
  });
  it('rejects past, missing and reversed dates', () => {
    const now = '2026-12-02T09:00:00';
    expect(validateViewingTimes('', '', now)).toBeTruthy();
    expect(validateViewingTimes('2026-12-02T08:00', '2026-12-02T10:00', now)).toBeTruthy();
    expect(validateViewingTimes('2026-12-02T11:00', '2026-12-02T10:00', now)).toBeTruthy();
    expect(validateViewingTimes('2026-12-02T10:00', '2026-12-02T10:30', now)).toBeNull();
  });
  it('cancels only future open viewings', () => {
    const item = { status: 'REQUESTED', startAt: '2026-12-02T10:00:00' } as Viewing;
    const now = '2026-12-02T09:00:00';
    expect(canCancelViewing(item, now)).toBe(true);
    expect(canCancelViewing({ ...item, status: 'CONFIRMED' }, now)).toBe(true);
    expect(canCancelViewing({ ...item, status: 'COMPLETED' }, now)).toBe(false);
    expect(canCancelViewing(item, '2026-12-02T11:00:00')).toBe(false);
  });
});
