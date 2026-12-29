import { Component, ElementRef, computed, input, output, signal, viewChild } from '@angular/core';
import { DEFAULT_HOLD_HOURS, HOLD_DURATIONS, holdExpiration } from './room-hold.model';
import { viewingDateTime } from './viewing-management-time';

export interface RoomHoldDialogDetails {
  property: string;
  room: string;
  appointment: string;
  customer: string | null;
}

@Component({
  selector: 'app-room-hold-dialog',
  standalone: true,
  templateUrl: './room-hold-dialog.component.html',
  styleUrl: './room-hold-dialog.component.css',
})
export class RoomHoldDialogComponent {
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  readonly details = input<RoomHoldDialogDetails | null>(null);
  readonly now = input.required<number>();
  readonly submitting = input(false);
  readonly checking = input(false);
  readonly blocked = input('');
  readonly error = input('');
  readonly confirmed = output<number>();
  readonly dismissed = output<void>();
  readonly durations = HOLD_DURATIONS;
  readonly hours = signal<number>(DEFAULT_HOLD_HOURS);
  readonly expiration = computed(() => {
    const expiresAt = holdExpiration(this.hours(), this.now());
    return expiresAt ? viewingDateTime(expiresAt) : '';
  });

  open(): void {
    this.hours.set(DEFAULT_HOLD_HOURS);
    this.dialog().nativeElement.showModal();
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  onCancel(event: Event): void {
    if (this.submitting()) event.preventDefault();
  }

  submit(event: Event): void {
    event.preventDefault();
    if (!this.submitting() && !this.checking() && !this.blocked() && this.expiration()) {
      this.confirmed.emit(this.hours());
    }
  }
}
