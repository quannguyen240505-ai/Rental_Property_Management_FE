import { HttpClient } from "@angular/common/http";
import { Injectable, computed, inject, signal } from "@angular/core";
import { EMPTY, Observable, defer, filter, finalize, of, tap } from "rxjs";
import { AuthService } from "../../core/auth/auth.service";
import { UserNotification } from "./notification.model";

@Injectable({ providedIn: "root" })
export class NotificationService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly endpoint = "/api/notifications";
  private readonly state = signal<{ session: number; items: UserNotification[] } | null>(null);
  private generation = 0;
  private fetchSequence = 0;
  private lastAppliedFetch = 0;
  private mutationVersion = 0;
  private readonly bulkOperation = signal<{session: number; generation: number} | null>(null);
  readonly markingAll = computed(() => {
    const operation = this.bulkOperation();
    return operation !== null && this.isCurrent(operation.session, operation.generation);
  });

  readonly items = computed(() => {
    const state = this.state();
    return state && state.session === this.auth.activeSessionId() ? state.items : [];
  });
  readonly unreadCount = computed(() => this.items().filter(item => !item.read).length);

  getMine(): Observable<UserNotification[]> {
    return defer(() => {
      const session = this.auth.activeSessionId();
      if (session === null) return of([]);
      const generation = this.generation;
      const sequence = ++this.fetchSequence;
      const mutation = this.mutationVersion;
      return this.http.get<UserNotification[]>(`${this.endpoint}/me`).pipe(
        filter(() => this.isCurrent(session, generation)),
        tap(items => {
          // A late GET must not replace a newer list or resurrect an already-read item.
          if (sequence < this.lastAppliedFetch || mutation !== this.mutationVersion) return;
          this.lastAppliedFetch = sequence;
          this.state.set({ session, items });
        }),
      );
    });
  }

  markAsRead(id: string): Observable<UserNotification> {
    return defer(() => {
      const session = this.auth.activeSessionId();
      if (session === null || this.markingAll()) return EMPTY;
      const generation = this.generation;
      return this.http.patch<UserNotification>(`${this.endpoint}/${encodeURIComponent(id)}/read`, {}).pipe(
        filter(() => this.isCurrent(session, generation)),
        tap(updated => {
          if (!updated.read) return;
          ++this.mutationVersion;
          // Derive the badge from the actual list; repeated PATCH responses cannot double-decrement.
          const current = this.state();
          if (current?.session === session) {
            this.state.set({ session, items: current.items.map(item => item.id === id ? updated : item) });
          }
        }),
      );
    });
  }

  markAllAsRead(): Observable<UserNotification[]> {
    return defer(() => {
      const session = this.auth.activeSessionId();
      if (session === null || this.markingAll()) return EMPTY;
      const generation = this.generation;
      const operation = { session, generation };
      this.bulkOperation.set(operation);
      return this.http.patch<UserNotification[]>(`${this.endpoint}/me/read-all`, {}).pipe(
        filter(() => this.isCurrent(session, generation)),
        tap(items => {
          ++this.mutationVersion;
          // Read state is monotonic: a concurrent single-read response may be newer.
          const current = new Map(this.items().map(item => [item.id, item]));
          this.state.set({ session, items: items.map(item => {
            const previous = current.get(item.id);
            return !item.read && previous?.read ? previous : item;
          }) });
        }),
        finalize(() => {
          if (this.bulkOperation() === operation) this.bulkOperation.set(null);
        }),
      );
    });
  }

  clearUnreadCount(): void {
    ++this.generation;
    this.bulkOperation.set(null);
    this.state.set(null);
  }

  private isCurrent(session: number, generation: number): boolean {
    return session === this.auth.activeSessionId() && generation === this.generation;
  }
}
