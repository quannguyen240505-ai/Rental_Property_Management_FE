import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Viewing } from './viewing.model';

export type ViewingResult = 'COMPLETED' | 'NO_SHOW';

@Injectable({ providedIn: 'root' })
export class ViewingManagementService {
  private readonly http = inject(HttpClient);
  private readonly url = '/api/viewings';
  list() { return this.http.get<Viewing[]>(`${this.url}/manage`); }
  cancel(id: string) {
    return this.http.post<Viewing>(`${this.url}/${encodeURIComponent(id)}/manager-cancel`, {});
  }
  claim(id: string) {
    return this.http.post<Viewing>(`${this.url}/${encodeURIComponent(id)}/claim`, {});
  }
  finish(id: string, result: ViewingResult, notes: string) {
    return this.http.patch<Viewing>(`${this.url}/${encodeURIComponent(id)}/result`, { result, notes });
  }
}
