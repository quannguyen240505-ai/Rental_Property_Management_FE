import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PricingService } from './pricing.service';
import {
  PricingPolicy,
  PricingResponse,
  PricingUpdate,
} from './pricing.model';

const propertyId = 'property-1';
const url = `/api/properties/${propertyId}/pricing`;

const payload: PricingUpdate = {
  effectiveFrom: '2027-01-01',
  changeReason: 'New price',
  items: [
    {
      chargeCode: 'ELECTRICITY',
      lineType: 'ELECTRICITY',
      description: 'Electricity',
      unit: 'KWH',
      unitPrice: 4000,
    },
    {
      chargeCode: 'PARKING',
      lineType: 'SERVICE_FEE',
      description: 'Parking',
      unit: 'ROOM_MONTH',
      unitPrice: 0,
    },
  ],
};

const policy: PricingPolicy = {
  policyId: 'policy-1',
  version: 1,
  effectiveFrom: payload.effectiveFrom,
  effectiveTo: null,
  changeReason: payload.changeReason ?? null,
  items: payload.items,
};

describe('PricingService', () => {
  let service: PricingService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        PricingService,
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });

    service = TestBed.inject(PricingService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  it('loads pricing policies using the requested date range', () => {
    let output: PricingResponse | undefined;

    service.list(propertyId, '2027-01-01', '2027-02-01')
      .subscribe(value => output = value);

    const req = http.expectOne(r => r.url === url);

    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('from')).toBe('2027-01-01');
    expect(req.request.params.get('to')).toBe('2027-02-01');

    req.flush({
      propertyId,
      currency: 'VND',
      policies: [policy],
    });

    expect(output?.policies).toEqual([policy]);
  });

  it('preserves an empty pricing history', () => {
    let output: PricingResponse | undefined;

    service.list(propertyId, '2027-01-01', '2027-02-01')
      .subscribe(value => output = value);

    http.expectOne(r => r.url === url).flush({
      propertyId,
      currency: 'VND',
      policies: [],
    });

    expect(output?.policies).toEqual([]);
  });

  it('publishes the full pricing version including explicit zero prices', () => {
    let output: PricingPolicy | undefined;

    service.publish(propertyId, payload)
      .subscribe(value => output = value);

    const req = http.expectOne(url);

    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual(payload);
    expect(req.request.body.items[1].unitPrice).toBe(0);

    req.flush(policy);

    expect(output).toEqual(policy);
  });

  it('propagates pricing conflicts without creating a fake version', () => {
    let status = 0;

    service.publish(propertyId, payload).subscribe({
      next: () => { throw new Error('Unexpected success'); },
      error: err => status = err.status,
    });

    http.expectOne(url).flush(
      { message: 'Pricing period overlaps an existing version' },
      { status: 409, statusText: 'Conflict' },
    );

    expect(status).toBe(409);
  });
});