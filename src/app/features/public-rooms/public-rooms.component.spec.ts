import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PublicRoomsComponent } from './public-rooms.component';
import { routes } from '../../routes';

const rooms = [
  {
    id: '1',
    propertyId: 'p1',
    code: 'A101',
    title: 'Phòng máy lạnh',
    propertyName: 'Khu Biên Cương',
    propertyAddress: '22 Biên Cương',
    description: 'Có máy lạnh',
    floorNumber: 1,
    areaM2: 22,
    monthlyRent: 1000000,
    contactPhone: '0900000000'
  },
  {
    id: '2',
    propertyId: 'p2',
    code: 'B201',
    title: 'Phòng rộng',
    propertyName: 'Khu B',
    description: 'Có ban công',
    floorNumber: 2,
    areaM2: 35,
    monthlyRent: 3000000,
    contactPhone: '0900000000'
  }
];

describe('PublicRoomsComponent', () => {
  let component: PublicRoomsComponent;
  let fixture: ComponentFixture<PublicRoomsComponent>;
  const token = signal<string | null>(null);
  const role = signal<string | null>(null);
  let http: HttpTestingController;

  beforeEach(() => {
    token.set(null);
    role.set(null);
    TestBed.configureTestingModule({
      imports: [PublicRoomsComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { token, role } },
        provideHttpClient(),
        provideHttpClientTesting()
      ]
    });

    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(PublicRoomsComponent);
    component = fixture.componentInstance;
    http.expectOne('/api/public/rooms/properties').flush(rooms.map(room => ({ id: room.propertyId, name: room.propertyName })));
  });

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  function expectSearch() {
    return http.expectOne(req => req.url === '/api/public/rooms/search');
  }

  function flushRooms(items: readonly unknown[] = rooms, totalElements = items.length, searchMode = 'BROWSE') {
    const request = expectSearch();
    request.flush({ items, totalElements, searchMode, page: Number(request.request.params.get('page')),
      size: 12, totalPages: Math.ceil(totalElements / 12), reranked: false });
  }

  function loadRooms() {
    flushRooms();
  }

  function openDetails() {
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const dialog = root.querySelector<HTMLDialogElement>('#room-details-dialog')!;
    const show = vi.fn();
    Object.defineProperty(dialog, 'showModal', {value: show, configurable: true});
    root.querySelector<HTMLButtonElement>('.room button.detail')!.click();
    fixture.detectChanges();
    expect(show).toHaveBeenCalledTimes(1);
    return dialog;
  }

  it('browses page zero using a public GET', () => {
    const request = expectSearch();
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('q')).toBeNull();
    expect(request.request.params.get('page')).toBe('0');
    expect(request.request.params.get('size')).toBe('12');
    request.flush({ items: rooms, page: 0, size: 12, totalElements: 2, totalPages: 1, searchMode: 'BROWSE', reranked: false });
    expect(component.rooms().length).toBe(2);
    expect(component.loading()).toBe(false);
  });

  it('debounces Vietnamese input, hides old rooms and cancels the stale request', () => {
    vi.useFakeTimers();
    loadRooms();
    component.changeQuery('Bien');
    vi.advanceTimersByTime(399);
    http.expectNone(req => req.url === '/api/public/rooms/search');
    expect(component.rooms()).toEqual([]);
    vi.advanceTimersByTime(1);
    const stale = expectSearch();
    expect(stale.request.params.get('q')).toBe('Bien');

    component.changeQuery('  bien cuong  ');
    expect(stale.cancelled).toBe(true);
    expect(component.loading()).toBe(true);
    vi.advanceTimersByTime(400);
    const current = expectSearch();
    expect(current.request.params.get('q')).toBe('bien cuong');
    current.flush({ items: [rooms[0]], page: 0, size: 12, totalElements: 1, totalPages: 1,
      searchMode: 'HYBRID', reranked: false });
    expect(component.rooms().map(room => room.id)).toEqual(['1']);
  });

  it('passes combined filters and resets the page while keeping every property option', () => {
    flushRooms(rooms, 30);
    component.changePage(1);
    flushRooms([rooms[0]], 30);
    component.changeFilter('propertyFilter', 'p2');
    const stale = expectSearch();
    expect(stale.request.params.get('page')).toBe('0');
    component.changeFilter('budget', '2000000');
    expect(stale.cancelled).toBe(true);
    const budget = expectSearch();
    component.changeFilter('area', '30');
    expect(budget.cancelled).toBe(true);
    const current = expectSearch();
    expect(current.request.params.get('propertyId')).toBe('p2');
    expect(current.request.params.get('maxRent')).toBe('2000000');
    expect(current.request.params.get('minArea')).toBe('30');
    current.flush({ items: [], page: 0, size: 12, totalElements: 0, totalPages: 0,
      searchMode: 'BROWSE', reranked: false });
    expect(component.rooms()).toEqual([]);
    expect(component.propertyOptions().map(property => property.id)).toEqual(['p1', 'p2']);
  });

  it('uses server pagination totals, rejects oversized input and resets the page on a new query', () => {
    vi.useFakeTimers();
    flushRooms(rooms, 25);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.pagination').textContent).toContain('Trang 1 / 3');
    component.changePage(2);
    const page = expectSearch();
    expect(page.request.params.get('page')).toBe('2');
    component.changeQuery('😀'.repeat(201));
    expect(page.cancelled).toBe(true);
    expect(component.queryTooLong()).toBe(true);
    http.expectNone(req => req.url === '/api/public/rooms/search');
    component.changeQuery('M304');
    vi.advanceTimersByTime(400);
    const query = expectSearch();
    expect(query.request.params.get('page')).toBe('0');
    expect(query.request.params.get('q')).toBe('M304');
    query.flush({ items: [], page: 0, size: 12, totalElements: 0, totalPages: 0,
      searchMode: 'KEYWORD', reranked: false });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.message').textContent).toContain('Không tìm thấy phòng phù hợp với yêu cầu của bạn.');
  });

  it('prefers persisted cover and loads the matching full gallery only on detail',()=>{
    const cover={kind:'ROOM',src:'data:image/jpeg;base64,YQ=='};
    const uploaded={...rooms[0],coverPhoto:cover};
    flushRooms([uploaded,rooms[1]]);fixture.detectChanges();
    expect(component.roomPhotos(uploaded as any)[0].src).toBe(cover.src);
    openDetails();http.expectOne('/api/public/rooms/1').flush({...uploaded,photos:[cover,{kind:'BATHROOM',src:'data:image/jpeg;base64,Yg=='}]});fixture.detectChanges();
    expect(component.roomPhotos(uploaded as any).map(p=>p.label)).toEqual(['Phòng chính / giường','Nhà vệ sinh']);
  });
  it('prioritizes real photos even for a room with matching demo assets', () => {
    const cover = {kind:'ROOM', src:'data:image/jpeg;base64,YQ=='};
    const uploaded = {
      ...rooms[0],
      id:'5485b294-83be-4d08-a915-9defa752cca7',
      propertyId:'af74b2eb-5f10-433c-a7b0-5473ff892c3c',
      coverPhoto:cover
    };

    flushRooms([uploaded]);
    fixture.detectChanges();

    expect(component.roomPhotos(uploaded as any).map(p => p.src))
      .toEqual([cover.src]);

    const dialog = openDetails();
    const second = {
      kind:'BATHROOM',
      src:'data:image/jpeg;base64,Yg=='
    };

    http.expectOne('/api/public/rooms/' + uploaded.id)
      .flush({...uploaded, photos:[cover,second]});
    fixture.detectChanges();

    expect(dialog.querySelector('.gallery-main')?.getAttribute('src'))
      .toBe(cover.src);

    component.markPhotoFailed(cover.src);
    fixture.detectChanges();

    expect(component.roomPhotos(uploaded as any).map(p => p.src))
      .toEqual([second.src]);

    expect(dialog.textContent).not.toContain('không phải ảnh chụp thực tế');

    component.markPhotoFailed(second.src);
    fixture.detectChanges();

    expect(component.roomPhotos(uploaded as any)).toEqual([]);
    expect(dialog.querySelector('.gallery-main')).toBeNull();
    expect(dialog.textContent).toContain('Không tải được ảnh thực tế');
  });

  it('rejects a gallery response belonging to a different property', () => {
    const cover = {kind:'ROOM', src:'data:image/jpeg;base64,YQ=='};
    const uploaded = {...rooms[0], coverPhoto:cover};

    flushRooms([uploaded]);
    openDetails();

    http.expectOne('/api/public/rooms/1').flush({
      ...uploaded,
      propertyId:'different-property',
      photos:[{kind:'ROOM',src:'data:image/jpeg;base64,Yg=='}]
    });

    fixture.detectChanges();

    expect(component.galleryError()).toBe(true);
    expect(component.galleryDetail()).toBeNull();
    expect(component.roomPhotos(uploaded as any).map(p => p.src))
      .toEqual([cover.src]);
  });

  it('preserves the real cover when the gallery endpoint fails', () => {
    const cover = {kind:'ROOM',src:'data:image/jpeg;base64,YQ=='};
    const uploaded = {...rooms[0],coverPhoto:cover};

    flushRooms([uploaded]);
    openDetails();

    http.expectOne('/api/public/rooms/1').flush(null,{
      status:503,
      statusText:'Service Unavailable'
    });

    fixture.detectChanges();

    expect(component.galleryError()).toBe(true);
    expect(component.galleryLoading()).toBe(false);
    expect(component.roomPhotos(uploaded as any).map(p => p.src))
      .toEqual([cover.src]);
  });

  it('passes explicit price sorting and keeps the server order', () => {
    loadRooms();
    component.changeFilter('sort', 'desc');
    const desc = expectSearch();
    expect(desc.request.params.get('sort')).toBe('PRICE_DESC');
    desc.flush({ items: [rooms[1], rooms[0]], page: 0, size: 12, totalElements: 2, totalPages: 1,
      searchMode: 'BROWSE', reranked: false });
    expect(component.rooms().map(room => room.id)).toEqual(['2', '1']);
    component.changeFilter('sort', 'asc');
    const asc = expectSearch();
    expect(asc.request.params.get('sort')).toBe('PRICE_ASC');
    asc.flush({ items: rooms, page: 0, size: 12, totalElements: 2, totalPages: 1,
      searchMode: 'BROWSE', reranked: false });
    expect(component.rooms().map(room => room.id)).toEqual(['1', '2']);
  });

  it('resets all filters and starts one new browse request', () => {
    loadRooms();
    component.keyword.set('unknown');
    component.budget.set('2000000');
    component.area.set('30');
    component.sort.set('desc');
    component.propertyFilter.set('p1');
    component.resetFilters();
    const request = expectSearch();
    expect(request.request.params.keys().sort()).toEqual(['page', 'size', 'sort']);
    expect(request.request.params.get('sort')).toBe('RELEVANCE');
    request.flush({ items: rooms, page: 0, size: 12, totalElements: 2, totalPages: 1,
      searchMode: 'BROWSE', reranked: false });
    expect(component.rooms().length).toBe(2);
  });

  it('opens room details and clears selection when the dialog closes', () => {
    loadRooms();
    const dialog = openDetails();
    expect(component.expanded()).toBe('1');
    dialog.dispatchEvent(new Event('close'));
    fixture.detectChanges();
    expect(component.expanded()).toBeNull();
  });

  it('shows address, full description, rent and room facts in the dialog', () => {
    loadRooms();
    const dialog = openDetails();
    const content = dialog.querySelector('.details')?.textContent ?? '';
    for (const value of ['A101', '22 Biên Cương', 'Có máy lạnh', '22 m²', 'Tiền phòng mỗi tháng', '1.000.000']) {
      expect(content).toContain(value);
    }
    expect(dialog.querySelector('a[href^="tel:"]')).not.toBeNull();
  });

  it('shows explicit fallbacks instead of inventing missing details', () => {
    flushRooms([{...rooms[0], propertyAddress: null, areaM2: null, floorNumber: null, description: null, contactPhone: null}]);
    const dialog = openDetails();
    expect(dialog.textContent).toContain('Liên hệ khu trọ để biết địa chỉ');
    expect(dialog.textContent).toContain('Chưa cập nhật');
    expect(dialog.textContent).toContain('Chưa có mô tả chi tiết.');
    expect(dialog.querySelector('a[href^="tel:"]')).toBeNull();
  });

  it('preserves role-specific booking actions inside the details dialog', () => {
    loadRooms();
    const dialog = openDetails();
    expect(dialog.querySelector('a[href="/login"]')).not.toBeNull();
    token.set('test-token');
    for (const candidate of ['CUSTOMER', 'TENANT', 'OWNER', 'STAFF']) {
      role.set(candidate);
      fixture.detectChanges();
      expect(!!dialog.querySelector('a[href="/viewings/new/1"]')).toBe(candidate === 'CUSTOMER' || candidate === 'TENANT');
    }
  });

  it('renders labeled demo photos only for the matching room and property UUIDs', () => {
    const demo = {...rooms[0], id: '5485b294-83be-4d08-a915-9defa752cca7', propertyId: 'af74b2eb-5f10-433c-a7b0-5473ff892c3c'};
    flushRooms([demo, rooms[1], {...demo, id: 'af2102cb-caec-463b-ac54-d41f901967a0'}]);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelectorAll('.room-cover-photo').length).toBe(1);
    expect(root.querySelector('.demo-photo-badge')).toBeNull(); expect(root.querySelector('.demo-gallery-note')).not.toBeNull();
    const dialog = openDetails();
    expect(dialog.querySelectorAll('.gallery-thumb').length).toBe(5);
    expect(dialog.textContent).toContain('không phải ảnh chụp thực tế');
    const before = dialog.querySelector('.gallery-main')?.getAttribute('src');
    dialog.querySelector<HTMLButtonElement>('.gallery-arrow.next')!.click();
    fixture.detectChanges();
    expect(dialog.querySelector('.gallery-main')?.getAttribute('src')).not.toBe(before);
    dialog.querySelectorAll<HTMLButtonElement>('.gallery-thumb')[0].click();
    fixture.detectChanges();
    expect(dialog.querySelector('.gallery-main')?.getAttribute('src')).toBe(before);
    dialog.dispatchEvent(new Event('close'));
    expect(component.photoIndex()).toBe(0);
  });

  it('falls back when demo assets fail to load', () => {
    const demo = {...rooms[0], id: '5485b294-83be-4d08-a915-9defa752cca7', propertyId: 'af74b2eb-5f10-433c-a7b0-5473ff892c3c'};
    flushRooms([demo]);
    fixture.detectChanges();
    for (const photo of component.roomPhotos(demo)) component.markPhotoFailed(photo.src);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.room-cover-photo')).toBeNull();
    expect(root.querySelector('.cover svg')).not.toBeNull();
  });

  it('handles API errors and retries', () => {
    expectSearch().flush(null, {
      status: 503,
      statusText: 'Service Unavailable'
    });

    expect(component.error()).toBe(true);
    expect(component.loading()).toBe(false);

    component.load();
    loadRooms();

    expect(component.error()).toBe(false);
    expect(component.rooms().length).toBe(2);
  });

  it('shows guest header and authentication links before login', () => {
    loadRooms();
    openDetails();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.topbar')).not.toBeNull();
    expect(root.querySelector('.topbar a[href="/login"]')).not.toBeNull();
    expect(root.querySelector('.topbar a[href="/register"]')).not.toBeNull();
    expect(root.querySelector('.details a[href="/login"]')).not.toBeNull();
    expect(root.querySelector('.bottom a[href="/login"]')).not.toBeNull();
  });

  it('hides every guest authentication link with an active session', () => {
    loadRooms();
    openDetails();
    token.set('test-token');
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.topbar')).toBeNull();
    expect(root.querySelector('a[href="/login"]')).toBeNull();
    expect(root.querySelector('a[href="/register"]')).toBeNull();
    expect(root.querySelector('.bottom')).toBeNull();
    expect(root.querySelector('.details a[href^="tel:"]')).not.toBeNull();
    expect(root.querySelectorAll('.room').length).toBe(2);
    token.set(null);
    fixture.detectChanges();
    expect(root.querySelector('.topbar a[href="/login"]')).not.toBeNull();
    expect(root.querySelector('.topbar a[href="/register"]')).not.toBeNull();
  });

  it('shows a booking link only for permitted authenticated roles', () => {
    loadRooms();
    token.set('test-token');
    const root: HTMLElement = fixture.nativeElement;
    for (const candidate of ['CUSTOMER', 'TENANT']) {
      role.set(candidate); fixture.detectChanges();
      expect(root.querySelector('a[href="/viewings/new/1"]')).not.toBeNull();
    }
    for (const candidate of ['OWNER', 'STAFF']) {
      role.set(candidate); fixture.detectChanges();
      expect(root.querySelector('a[href="/viewings/new/1"]')).toBeNull();
    }
  });

  it('redirects the homepage to public rooms', () => {
    loadRooms();
    expect(routes.find(r => r.path === '')?.redirectTo).toBe('rooms');
  });

  it('does not require authentication for public rooms', () => {
    loadRooms();
    const route = routes.find(r => r.path === 'rooms');
    expect(route).toBeDefined();
    expect(route?.canActivate ?? []).toEqual([]);
  });
});
