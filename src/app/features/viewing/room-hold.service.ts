import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { CreateRoomHoldRequest, RoomHold } from './room-hold.model';

@Injectable({ providedIn: 'root' })
export class RoomHoldService {
  private readonly http = inject(HttpClient);
  private readonly url = '/api/room-holds';

  byProperty(propertyId: string) {
    return this.http.get<RoomHold[]>(this.url, { params: { propertyId } });
  }

  get(id: string) {
    return this.http.get<RoomHold>(this.url + "/" + encodeURIComponent(id));
  }

  create(request: CreateRoomHoldRequest) {
    return this.http.post<RoomHold>(this.url, request);
  }
}
