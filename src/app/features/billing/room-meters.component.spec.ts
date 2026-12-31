import { TestBed } from '@angular/core/testing';
import { RentalMeterReading } from './billing.models';
import { BillingService } from './billing.service';
import { RoomMetersComponent } from './room-meters.component';

it('shows a disputed current reading separately from the latest verified current revision', () => {
  TestBed.configureTestingModule({ providers: [{ provide: BillingService, useValue: {} }] });
  const component = TestBed.runInInjectionContext(() => new RoomMetersComponent());
  const olderReading: RentalMeterReading = {
    id: 'older', meterId: 'meter', replacementMeterId: null, measuredAt: '2026-10-29T17:00:00Z',
    recordedAt: '2026-12-31T00:00:00Z', value: 100, replacementInitialValue: null,
    evidenceUrl: '/evidence', revision: 1, status: 'VERIFIED', reason: null, disputeReason: null, current: true,
  };
  const disputed: RentalMeterReading = {
    ...olderReading, id: 'disputed', measuredAt: '2026-11-29T17:00:00Z', value: 105, revision: 2,
    status: 'DISPUTED', disputeReason: 'Cần kiểm tra ảnh',
  };
  const superseded: RentalMeterReading = { ...disputed, id: 'superseded', revision: 1, status: 'VERIFIED', current: false };
  component.history.set({ meters: [], readings: [disputed, superseded, olderReading] });

  expect(component.latestCurrentReading('meter')).toBe(disputed);
  expect(component.labels[disputed.status]).toBe('Có tranh chấp');
  expect(component.latestVerifiedReading('meter')).toBe(olderReading);
});
