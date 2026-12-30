import { Component, DestroyRef, computed, effect, inject, input, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { Subscription } from "rxjs";
import { BillingService } from "./billing.service";

const MANAGED_EVIDENCE = /^\/api\/meter-readings\/evidence\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

@Component({
  selector: "app-meter-evidence",
  standalone: true,
  template: `
    @if (image()) {
      <img [src]="image()" alt="Ảnh minh chứng công tơ" />
      <button type="button" (click)="clear()">Ẩn ảnh</button>
    } @else if (managedId()) {
      <button type="button" [disabled]="loading()" (click)="show()">Xem ảnh</button>
      @if (loading()) { <span role="status">Đang tải ảnh…</span> }
      @if (failed()) { <span role="alert">Không tải được ảnh.</span> }
    } @else if (legacyLink(); as link) {
      <a [href]="link" target="_blank" rel="noopener noreferrer">Mở minh chứng cũ</a>
    }
  `,
  styles: [`img { display: block; max-width: 14rem; max-height: 12rem; object-fit: contain; }`],
})
export class MeterEvidenceComponent {
  readonly evidenceUrl = input.required<string>();
  readonly managedId = computed(() => MANAGED_EVIDENCE.exec(this.evidenceUrl())?.[1]);
  readonly legacyLink = computed(() => {
    try {
      const url = new URL(this.evidenceUrl());
      if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) {
        return url.href;
      }
    } catch { /* Ignore malformed legacy URLs. */ }
    return null;
  });
  readonly image = signal<string | null>(null);
  readonly failed = signal(false);
  readonly loading = signal(false);
  private readonly api = inject(BillingService);
  private readonly destroy = inject(DestroyRef);
  private request?: Subscription;

  constructor() {
    effect((onCleanup) => {
      this.evidenceUrl();
      onCleanup(() => this.clear());
    });
  }

  show() {
    const id = this.managedId();
    if (!id || this.loading()) return;
    this.failed.set(false);
    this.loading.set(true);
    this.request = this.api.meterEvidence(id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (file) => {
        if (["image/jpeg", "image/png"].includes(file.type)) {
          this.image.set(URL.createObjectURL(file));
        } else {
          this.failed.set(true);
        }
        this.loading.set(false);
      },
      error: () => {
        this.failed.set(true);
        this.loading.set(false);
      },
    });
  }

  clear() {
    this.request?.unsubscribe();
    const url = this.image();
    if (url) URL.revokeObjectURL(url);
    this.image.set(null);
    this.loading.set(false);
    this.failed.set(false);
  }
}
