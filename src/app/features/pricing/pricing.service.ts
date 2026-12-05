import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  PricingPolicy,
  PricingResponse,
  PricingUpdate,
} from './pricing.model';

@Injectable({ providedIn: 'root' })
export class PricingService {
  private readonly http = inject(HttpClient);

  private url(propertyId: string): string {
    return `/api/properties/${encodeURIComponent(propertyId)}/pricing`;
  }

  list(propertyId: string, from: string, to: string) {
    const params = new HttpParams()
      .set('from', from)
      .set('to', to);

    return this.http.get<PricingResponse>(
      this.url(propertyId),
      { params },
    );
  }

  publish(propertyId: string, request: PricingUpdate) {
    return this.http.put<PricingPolicy>(
      this.url(propertyId),
      request,
    );
  }
}