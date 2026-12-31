import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Confirmation, Deduction, Draft, Execution, Ledger, PaymentProof, Preview, Progress, Terminal } from './settlement.models';
@Injectable({ providedIn: 'root' })
export class SettlementService {
  private http = inject(HttpClient);
  private base = '/api/settlements';
  private url(id: string) { return `${this.base}/${encodeURIComponent(id)}`; }
  draft(checkoutId: string) { return this.http.get<Draft>(`${this.base}/drafts`, { params: { checkoutId } }); }
  save(contractId: string, checkoutId: string, expectedDraftVersion: number | null, deductions: Deduction[]) {
    return this.http.put<Draft>(`${this.base}/drafts`, { contractId, checkoutId, expectedDraftVersion, deductions });
  }
  preview(checkoutId: string, finalInvoiceId: string) { return this.http.get<Preview>(`${this.base}/preview`, { params: { checkoutId, finalInvoiceId } }); }
  approve(v: Preview, deductionsNotAlreadyBilled: boolean) {
    return this.http.post<Preview>(`${this.base}/approve`, { checkoutId: v.plan.checkoutId, finalInvoiceId: v.plan.finalInvoiceId, expectedDraftVersion: v.plan.draftVersion, expectedPlanFingerprint: v.planFingerprint, deductionsNotAlreadyBilled });
  }
  execution(id: string) { return this.http.get<Execution>(`${this.url(id)}/execution`); }
  start(id: string) { return this.http.post<Execution>(`${this.url(id)}/execution`, {}); }
  ledger(id: string) { return this.http.get<Ledger>(`${this.url(id)}/ledger`); }
  progress(id: string) { return this.http.get<Progress>(`${this.url(id)}/ledger/progress`); }
  advance(id: string) { return this.http.post<Progress>(`${this.url(id)}/ledger`, {}); }
  confirm(id: string, body: Confirmation) { return this.http.post<PaymentProof>(`/api/payments/settlements/${encodeURIComponent(id)}/confirm`, body); }
  terminal(id: string, command: 'complete' | 'cancel') { return this.http.post<Terminal>(`${this.url(id)}/${command}`, {}); }
}
