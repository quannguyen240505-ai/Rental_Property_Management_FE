import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Viewing, ViewingRequest, ViewingRoom } from './viewing.model';

@Injectable({ providedIn: 'root' })
export class ViewingService {
  private readonly http = inject(HttpClient);
  private readonly url = '/api/viewings';

  getPublicRoom(id: string) {
    return this.http.get<ViewingRoom>(`/api/public/rooms/${encodeURIComponent(id)}`);
  }
  publicRooms() {
    return this.http.get<ViewingRoom[]>('/api/public/rooms');
  }
  create(request: ViewingRequest) {
    return this.http.post<Viewing>(this.url, request);
  }
  mine() {
    return this.http.get<Viewing[]>(`${this.url}/my`);
  }
  cancel(id: string) {
    return this.http.post<Viewing>(`${this.url}/${encodeURIComponent(id)}/cancel`, {});
  }
}
