import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BillingService } from './billing.service';
import { InvoiceRequest, MeterReadingRequest } from './billing.models';

describe('BillingService', () => {
  let api: BillingService;
  let http: HttpTestingController;
  const id = '11111111-1111-4111-8111-111111111111';
  beforeEach(() => { TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]}); api=TestBed.inject(BillingService);http=TestBed.inject(HttpTestingController); });
  afterEach(() => http.verify());
  it('creates a reading using exact backend DTO', () => {
    const body: MeterReadingRequest={propertyId:id,roomId:id,billingPeriod:'2026-11',utilityType:'WATER',previousReading:10,currentReading:15,meterReplaced:false,meterReplacementReason:null,evidenceUrl:null};
    api.createReading(body).subscribe(); const req=http.expectOne('/api/meter-readings'); expect(req.request.method).toBe('POST');expect(req.request.body).toEqual(body);req.flush({});
  });
  it('queries by roomId and period', () => {
    api.readings(id,'2026-11').subscribe();const req=http.expectOne(r=>r.url==='/api/meter-readings');expect(req.request.method).toBe('GET');expect(req.request.params.get('roomId')).toBe(id);expect(req.request.params.get('period')).toBe('2026-11');req.flush([]);
  });
  it('creates a draft with invoice lines', () => {
    const body: InvoiceRequest={propertyId:id,roomId:id,contractId:id,tenantUserId:id,billingPeriod:'2026-11',lines:[{lineType:'RENT',description:'Rent',quantity:1,unitPrice:1000000}]};
    api.createInvoice(body).subscribe();const req=http.expectOne('/api/invoices');expect(req.request.method).toBe('POST');expect(req.request.body).toEqual(body);req.flush({});
  });
  it('looks up by invoice ID', () => {api.invoice(id).subscribe();const req=http.expectOne(`/api/invoices/${id}`);expect(req.request.method).toBe('GET');req.flush({});});
  it('issues by invoice ID', () => {api.issue(id).subscribe();const req=http.expectOne(`/api/invoices/${id}/issue`);expect(req.request.method).toBe('POST');req.flush({});});
  it('uses the Billing collection, verification, and cash handover contract', () => {
    api.recordStaffCollection(id, { amount: 42, paymentMethod: 'CASH', reference: 'bag-ref', idempotencyKey: 'key-1' }).subscribe();
    const record = http.expectOne(`/api/invoices/${id}/payment-collections`);
    expect(record.request.method).toBe('POST');
    expect(record.request.body).toEqual({ amount: 42, paymentMethod: 'CASH', reference: 'bag-ref', idempotencyKey: 'key-1' });
    record.flush({});

    api.paymentCollections(id).subscribe();
    const list = http.expectOne(`/api/invoices/${id}/payment-collections`);
    expect(list.request.method).toBe('GET'); list.flush([]);

    api.verifyCollection(id, 'collection-1', 'verify-key').subscribe();
    const verify = http.expectOne(`/api/invoices/${id}/payment-collections/collection-1/verify`);
    expect(verify.request.method).toBe('POST'); expect(verify.request.body).toEqual({ idempotencyKey: 'verify-key' }); verify.flush({});

    api.requestCashHandover(id, 'collection-1', 'cash-box-1', 'handover-key').subscribe();
    const request = http.expectOne(`/api/invoices/${id}/payment-collections/collection-1/cash-handover`);
    expect(request.request.method).toBe('POST'); expect(request.request.body).toEqual({ reference: 'cash-box-1', idempotencyKey: 'handover-key' }); request.flush({});

    api.cashHandover(id, 'collection-1').subscribe();
    const history = http.expectOne(`/api/invoices/${id}/payment-collections/collection-1/cash-handover`);
    expect(history.request.method).toBe('GET'); history.flush({});

    api.confirmCashHandover(id, 'collection-1', 'confirm-key').subscribe();
    const confirm = http.expectOne(`/api/invoices/${id}/payment-collections/collection-1/cash-handover/confirm`);
    expect(confirm.request.method).toBe('POST'); expect(confirm.request.body).toEqual({ idempotencyKey: 'confirm-key' }); confirm.flush({});
  });
});
