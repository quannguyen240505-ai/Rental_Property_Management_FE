import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, of, switchMap, timer } from 'rxjs';
import { GalleryPhoto, DisplayPhoto, displayPhoto } from '../gallery/gallery-photo';
import { HttpClient, HttpParams } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { formatVnd } from '../../shared/vnd-money.directive';
import { DEMO_ROOM_PHOTOS, type DemoRoomPhoto } from './room-demo-photos';

interface PublicRoom {
  id: string; propertyId: string; code: string; title: string;
  propertyName: string; description: string | null; floorNumber: number | null;
  areaM2: number | null; monthlyRent: number; contactPhone: string | null;
  propertyAddress?: string | null;
  coverPhoto?: GalleryPhoto | null;
  photos?: GalleryPhoto[] | null;
}

interface PublicRoomSearch {
  items: PublicRoom[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  searchMode: 'BROWSE' | 'KEYWORD' | 'HYBRID';
  reranked: boolean;
}

interface PropertyOption { id: string; name: string; }

@Component({
  selector: 'app-public-rooms',
  standalone: true,
  imports: [RouterLink],
  template: `
    @if (!auth.token()) {
    <header class="topbar">
      <div class="shell top-inner">
        <a class="brand" routerLink="/rooms" aria-label="Trang chủ Rental Property">
          <span class="brand-mark" aria-hidden="true">⌂</span>
          <span>Rental Property<small>TÌM PHÒNG & CHO THUÊ</small></span>
        </a>
        <nav><a href="#room-list">Tìm phòng</a><a routerLink="/login">Đăng nhập</a><a class="primary" routerLink="/register">Đăng ký</a></nav>
      </div>
    </header>
    }
    <div class="shell">
      <section class="hero">
        <div class="hero-copy">
          <span class="eyebrow">KHÔNG GIAN SỐNG CỦA BẠN</span>
          <h1>Tìm nơi ở mới,<br> bắt đầu hành trình mới.</h1>
          <p>Khám phá phòng trọ đang cho thuê, so sánh chi phí và liên hệ trực tiếp với khu trọ.</p>
          <a class="hero-link" href="#room-list">Khám phá phòng trọ →</a>
        </div>
        <div class="hero-art" aria-hidden="true">
          <svg viewBox="0 0 360 250" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="180" cy="120" r="113" fill="#ffffff" fill-opacity=".07"/>
            <circle cx="180" cy="120" r="90" stroke="#a7f3d0" stroke-opacity=".3"/>
            <path d="M72 120 180 36 288 120" stroke="#a7f3d0" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M99 103V217H261V103" fill="#ffffff" fill-opacity=".12" stroke="#a7f3d0" stroke-width="4" stroke-linejoin="round"/>
            <rect x="125" y="126" width="42" height="38" rx="4" fill="#a7f3d0" fill-opacity=".5"/>
            <rect x="193" y="126" width="42" height="38" rx="4" fill="#a7f3d0" fill-opacity=".5"/>
            <path d="M157 217V181H203V217M65 217H295" stroke="#a7f3d0" stroke-width="4" stroke-linecap="round"/>
          </svg>
        </div>
      </section>
      <section class="filters" aria-label="Tìm kiếm phòng trọ">
        <label class="search">Tìm kiếm<input type="search" placeholder="Tên phòng, mã phòng hoặc tiện nghi..." [value]="keyword()" (input)="changeQuery($any($event.target).value)"></label>
        <label>Khu trọ<select aria-label="Lọc khu trọ" [value]="propertyFilter()" (change)="changeFilter('propertyFilter', $any($event.target).value)">
          <option value="all">Tất cả khu trọ</option>@for(property of propertyOptions();track property.id){<option [value]="property.id">{{property.name}}</option>}
        </select></label>
        <label>Giá thuê<select [value]="budget()" (change)="changeFilter('budget', $any($event.target).value)">
          <option value="all">Mọi mức giá</option><option value="2000000">Đến 2 triệu</option><option value="3000000">Đến 3 triệu</option><option value="5000000">Đến 5 triệu</option>
        </select></label>
        <label>Diện tích<select [value]="area()" (change)="changeFilter('area', $any($event.target).value)">
          <option value="all">Mọi diện tích</option><option value="20">Từ 20 m²</option><option value="30">Từ 30 m²</option>
        </select></label>
        <button class="outline" type="button" (click)="resetFilters()">Đặt lại</button>
      </section>
      @if (propertyOptionsError()) {
        <p class="filter-status" role="status">Chưa tải được danh sách khu trọ.
          <button type="button" class="outline" (click)="loadPropertyOptions()">Tải lại khu trọ</button>
        </p>
      }
      <section id="room-list" class="listing">
        <div class="section-head"><div><span class="eyebrow green">KHÁM PHÁ</span><h2>Phòng trọ đang cho thuê</h2>@if (result(); as found) { <p>{{ found.totalElements }} {{ found.searchMode === 'BROWSE' ? 'phòng phù hợp' : 'kết quả' }}</p> }<p class="demo-gallery-note">Hình ảnh trong bản demo chỉ mang tính minh họa.</p></div>
          <label>Sắp xếp<select [value]="sort()" (change)="changeFilter('sort', $any($event.target).value)"><option value="default">Phù hợp nhất</option><option value="asc">Giá thấp đến cao</option><option value="desc">Giá cao đến thấp</option></select></label>
        </div>
        @if (queryTooLong()) { <div class="message" role="alert">Từ khóa tìm phòng được nhập tối đa 200 ký tự.</div> }
        @else if (loading()) { <div class="message" role="status">Đang tải danh sách phòng...</div> }
        @else if (error()) { <div class="message" role="alert">Không thể tải danh sách phòng. <button class="outline" (click)="load()">Thử lại</button></div> }
        @else {
          <div class="grid">
            @for (room of rooms(); track room.id) {
              <article class="room">
                <div class="cover">
                  <span class="available">Sẵn sàng cho thuê</span>
                  @if (roomPhotos(room)[0]; as photo) {
                    <img class="room-cover-photo" [src]="photo.src" [alt]="photo.label + ' – ' + room.code" loading="lazy" decoding="async" (error)="markPhotoFailed(photo.src)">

                    <span class="room-code photo-code">{{ room.code }}</span>
                    @if(!room.coverPhoto){<span class="demo-cover-note">Ảnh minh họa</span>}
                  } @else {
                  <svg viewBox="0 0 96 76" fill="none" aria-hidden="true"><path d="M8 67H88M14 33L48 8L82 33M23 28V67H73V28M42 67V46H54V67" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><rect x="30" y="36" width="9" height="9" rx="1" fill="currentColor"/><rect x="57" y="36" width="9" height="9" rx="1" fill="currentColor"/></svg>
                    <span class="room-code">{{ room.code }}</span>
                  }
                </div>
                <div class="room-body">
                  <p class="property">{{ room.propertyName }}</p>
                  @if(room.propertyAddress){<p class="property-address">{{room.propertyAddress}}</p>}
                  <h3>{{ room.title || room.code }}</h3>
                  <p class="price">{{ money(room.monthlyRent) }} <small>/ tháng</small></p>
                  <div class="facts"><span>{{ room.areaM2 ?? "—" }} m²</span><span>Tầng {{ room.floorNumber ?? "—" }}</span></div>
                  <p class="description">{{ room.description || 'Chưa có mô tả.' }}</p>
                  <button class="outline detail" type="button" (click)="openDetails(room.id, roomDialog)" aria-haspopup="dialog" aria-controls="room-details-dialog">Xem thông tin phòng</button>
                  @if (auth.token() && (auth.role() === 'CUSTOMER' || auth.role() === 'TENANT')) {
                    <a class="primary detail" [routerLink]="['/viewings/new', room.id]">Đặt lịch xem phòng</a>
                  } @else if (!auth.token()) {
                    <a class="primary detail" routerLink="/login">Đăng nhập để đặt lịch</a>
                  }

                </div>
              </article>
            } @empty { <div class="message">Không tìm thấy phòng phù hợp. Hãy thử thay đổi bộ lọc.</div> }
          </div>
          @if (result(); as found) {
            @if (found.totalPages > 1 || found.page > 0) {
              <nav class="pagination" aria-label="Phân trang kết quả tìm phòng">
                <button class="outline" type="button" [disabled]="found.page === 0" (click)="changePage(found.page - 1)">Trang trước</button>
                <span>{{ found.totalPages > found.page ? 'Trang ' + (found.page + 1) + ' / ' + found.totalPages : 'Trang không còn kết quả' }}</span>
                <button class="outline" type="button" [disabled]="found.page + 1 >= found.totalPages" (click)="changePage(found.page + 1)">Trang sau</button>
              </nav>
            }
          }
        }
      </section>
      <dialog #roomDialog id="room-details-dialog" class="room-dialog" aria-labelledby="room-detail-title" (close)="closeDetails()">
        <header class="dialog-top">
          <h2 id="room-detail-title">Thông tin phòng</h2>
          <button type="button" class="close-dialog outline" aria-label="Đóng thông tin phòng" (click)="roomDialog.close()" autofocus>Đóng</button>
        </header>
        @if (selectedRoom(); as room) {
          <div class="details">
            <div class="detail-heading">
              <div><p class="property">{{ room.propertyName }}</p><h3>{{ room.title || room.code }}</h3></div>
              <span class="room-availability">Còn trống</span>
            </div>
            @if(galleryLoading()){<p class="detail-note" role="status">Đang tải bộ ảnh phòng...</p>}
            @if(galleryError()){<p class="detail-note" role="alert">Không tải được bộ ảnh chi tiết. Hãy đóng và mở lại.</p>}
            @let photos = roomPhotos(room);
            @if (photos.length) {
              @let active = activeRoomPhoto(room);
              @if (active) {
                <section class="room-gallery" [attr.aria-label]="room.coverPhoto ? 'Bộ ảnh phòng' : 'Ảnh minh họa phòng'">
                  <figure class="gallery-figure">
                    <img class="gallery-main" [src]="active.src" [alt]="active.label + (room.coverPhoto ? '' : ' – ảnh minh họa')" (error)="markPhotoFailed(active.src)">
                    <figcaption>{{ active.label }} · {{ photos.indexOf(active) + 1 }}/{{ photos.length }}</figcaption>
                    @if (photos.length > 1) {
                      <button class="gallery-arrow previous" type="button" aria-label="Ảnh trước" (click)="movePhoto(room, -1)">‹</button>
                      <button class="gallery-arrow next" type="button" aria-label="Ảnh tiếp theo" (click)="movePhoto(room, 1)">›</button>
                    }
                  </figure>
                  <div class="gallery-thumbs">
                    @for (photo of photos; track photo.src; let i = $index) {
                      <button type="button" class="gallery-thumb" [class.active]="photo.src === active.src" [attr.aria-pressed]="photo.src === active.src" [attr.aria-label]="'Xem ảnh ' + (i + 1) + ': ' + photo.label" (click)="photoIndex.set(i)">
                        <img [src]="photo.src" alt="" loading="lazy" (error)="markPhotoFailed(photo.src)">
                      </button>
                    }
                  </div>
                  @if(!room.coverPhoto){<p class="detail-note">Ảnh minh họa AI dùng cho dữ liệu demo, không phải ảnh chụp thực tế của phòng.</p>}@else{<p class="detail-note">Ảnh do đơn vị quản lý khu trọ cung cấp.</p>}
                </section>
              }
            }
            @if(room.coverPhoto && !galleryLoading() && !photos.length){
              <p class="detail-note" role="status">Không tải được ảnh thực tế của phòng.</p>
            }
            <div class="detail-hero"><p class="price">{{ money(room.monthlyRent) }} <small>/ tháng</small></p><p>Mã phòng: <strong>{{ room.code }}</strong></p></div>
            <dl class="detail-facts">
              <div><dt>Diện tích</dt><dd>{{ room.areaM2 == null ? 'Chưa cập nhật' : room.areaM2 + ' m²' }}</dd></div>
              <div><dt>Tầng</dt><dd>{{ room.floorNumber == null ? 'Chưa cập nhật' : room.floorNumber }}</dd></div>
              <div class="full-detail"><dt>Địa chỉ khu trọ</dt><dd>{{ room.propertyAddress?.trim() || 'Liên hệ khu trọ để biết địa chỉ' }}</dd></div>
            </dl>
            <section class="detail-section"><h4>Mô tả phòng</h4><p class="full-description">{{ room.description?.trim() || 'Chưa có mô tả chi tiết.' }}</p></section>
            <section class="detail-section"><h4>Chi phí thuê</h4><div class="cost-row"><span>Tiền phòng mỗi tháng</span><strong>{{ money(room.monthlyRent) }}</strong></div><p class="detail-note">Tiền cọc, điện, nước và các khoản phí khác cần xác nhận với khu trọ. Giá thuê trên chưa phải tổng chi phí.</p></section>
            <section class="detail-section"><h4>Liên hệ khu trọ</h4>
              @if (room.contactPhone) { <a class="outline" [href]="'tel:' + room.contactPhone">Liên hệ: {{ room.contactPhone }}</a> }
              @else { <p class="detail-note">Chưa cập nhật số điện thoại liên hệ.</p> }
            </section>
            @if (auth.token() && (auth.role() === 'CUSTOMER' || auth.role() === 'TENANT')) {
              <a class="primary" [routerLink]="['/viewings/new', room.id]" (click)="roomDialog.close()">Đặt lịch xem phòng</a>
            } @else if (!auth.token()) {
              <a class="primary" routerLink="/login" (click)="roomDialog.close()">Đăng nhập để đặt lịch</a>
            }
          </div>
        }
      </dialog>
      @if (!auth.token()) {
      <section class="bottom"><div><h2>Bạn đã có tài khoản?</h2><p>Đăng nhập để sử dụng các chức năng của hệ thống.</p></div><a class="primary" routerLink="/login">Đăng nhập ngay →</a></section>
      }
    </div>
    <footer>Rental Property · Hệ thống quản lý và cho thuê phòng trọ</footer>
  `,
  styles: [`
    :host{display:block;color:#15352e;font-family:inherit;background:#f4f9f7;min-height:100vh}*{box-sizing:border-box}a{text-decoration:none;color:inherit}button,input,select{font:inherit}button,a.primary,a.outline{cursor:pointer}.shell{max-width:1240px;margin:auto;padding:0 24px}.topbar{background:#fff;border-bottom:1px solid #dbeae4}.top-inner{min-height:76px;display:flex;align-items:center;justify-content:space-between;gap:20px}.brand{display:flex;align-items:center;gap:12px;font-size:20px;font-weight:800;color:#075b4c}.brand small{display:block;font-size:10px;letter-spacing:1.5px;font-weight:600;color:#638078}.brand-mark{display:grid;place-items:center;width:44px;height:44px;border-radius:12px;background:#e0f6ec;font-size:31px}.topbar nav{display:flex;align-items:center;gap:24px;font-size:14px;font-weight:600}.primary,.outline{display:inline-flex;align-items:center;justify-content:center;border-radius:9px;padding:12px 18px;font-weight:700;font-size:14px;border:1px solid transparent;text-align:center}.primary{background:#087e68;color:white}.primary:hover{background:#066452}.outline{background:#fff;color:#087e68;border-color:#b9d9cc}.hero{margin:28px 0 0;min-height:300px;padding:42px 48px;border-radius:22px;background:linear-gradient(115deg,#06483e,#0a7966 62%,#28ae91);color:white;display:flex;align-items:center;justify-content:space-between;gap:24px}.hero-copy{max-width:650px}.eyebrow{font-size:12px;font-weight:800;letter-spacing:2px;color:#b9f8e4}.hero h1{font-size:clamp(32px,4vw,52px);line-height:1.1;letter-spacing:-1.5px;margin:14px 0}.hero p{max-width:490px;line-height:1.7;color:#e2f9f2}.hero-link{display:inline-block;margin-top:10px;color:#fff;font-weight:700;border-bottom:1px solid #9debd3;padding-bottom:5px}.hero-art{width:32%;min-width:180px}.hero-art svg{display:block;width:100%}.filters{position:relative;margin: -18px 24px 0;padding:20px;background:#fff;border:1px solid #e1ece6;box-shadow:0 12px 30px #0b4b3810;border-radius:14px;display:grid;grid-template-columns:minmax(170px,2fr) repeat(3,minmax(125px,1fr)) auto;gap:12px;align-items:end}label{display:grid;gap:7px;font-size:12px;font-weight:700;color:#42665b}input,select{width:100%;min-width:0;padding:12px;border:1px solid #d5e5dd;border-radius:8px;background:#fff;color:#214338;min-height:44px}.listing{margin:45px 0}.section-head{display:flex;align-items:end;justify-content:space-between;gap:16px;margin-bottom:22px}.section-head label{min-width:180px}.green{color:#087e68}.section-head h2,.bottom h2{font-size:clamp(22px,3vw,30px);margin:8px 0}.section-head p,.bottom p{margin:0;color:#678178;font-size:14px}.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:22px}.room{background:white;border:1px solid #dceae2;border-radius:16px;overflow:hidden;box-shadow:0 4px 16px #123a2710;display:flex;flex-direction:column}.cover{position:relative;background:linear-gradient(130deg,#e2f4ed,#c5eadd);height:148px;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:4px;color:#429481}.cover svg{width:74px;height:58px}.room-code{font-size:12px;font-weight:700;overflow-wrap:anywhere;text-align:center}.available{position:absolute;top:12px;left:12px;color:#17614e;background:white;border-radius:20px;padding:5px 10px;font-size:11px;font-weight:700}.room-body{padding:18px;display:flex;flex:1;flex-direction:column;gap:10px}.property{color:#628078;font-size:13px;overflow-wrap:anywhere}.room-body p,.room-body h3{margin:0}.room-body h3{font-size:18px;line-height:1.4;overflow-wrap:anywhere}.price{font-size:22px;font-weight:800;color:#087e68}.price small{font-size:12px;font-weight:400;color:#678178}.facts{display:flex;flex-wrap:wrap;gap:8px}.facts span{background:#edf6f2;color:#47685e;border-radius:5px;padding:5px 8px;font-size:12px}.description{color:#64766f;font-size:14px;line-height:1.5;flex:1;overflow-wrap:anywhere}.detail{width:100%}.details{border-top:1px solid #e4eee9;padding-top:12px;display:grid;gap:8px;font-size:13px}.message{grid-column:1/-1;padding:36px;text-align:center;background:#fff;border:1px dashed #b9d9cc;border-radius:12px}.bottom{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:24px;background:#e1f4eb;border-radius:14px;margin-bottom:32px}footer{padding:24px;text-align:center;color:#688078;border-top:1px solid #dbeae4;font-size:13px}@media(max-width:850px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}.filters{grid-template-columns:1fr 1fr;margin:12px 0}.search{grid-column:1/-1}.hero{padding:30px}.topbar nav{gap:12px}.hero-art{display:none}}@media(max-width:560px){.shell{padding:0 14px}.top-inner{flex-wrap:wrap;padding-top:12px;padding-bottom:12px}.brand{font-size:17px}.topbar nav{width:100%;justify-content:space-between}.hero{padding:26px 20px}.hero h1{font-size:32px}.grid{grid-template-columns:1fr}.section-head,.bottom{align-items:stretch;flex-direction:column}.filters{padding:12px}.filters .outline{grid-column:1/-1}}
    .pagination{display:flex;align-items:center;justify-content:center;gap:16px;margin-top:24px}.pagination button:disabled{opacity:.5;cursor:default}.filter-status{margin:12px 24px 0;color:#42665b}.filter-status button{padding:5px 9px}
    .property-address{font-size:12px;color:#657d71;overflow-wrap:anywhere}.demo-cover-note{position:absolute;bottom:10px;left:10px;background:#153f31e8;color:white;border-radius:6px;padding:5px 8px;font-size:10px}.cover{height:216px;overflow:hidden}.room-cover-photo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.cover .available{z-index:1}.photo-code{position:absolute;z-index:1;bottom:10px;background:#14352ed9;color:#fff;border-radius:6px;padding:5px 8px;font-size:11px}.photo-code{right:10px;max-width:45%}
    .room-gallery{display:grid;gap:9px;min-width:0}.gallery-figure{position:relative;margin:0;overflow:hidden;border-radius:12px;background:#eaf7f0}.gallery-main{display:block;width:100%;aspect-ratio:4/3;object-fit:cover}.gallery-figure figcaption{position:absolute;bottom:0;left:0;right:0;padding:10px 14px;background:#15352edb;color:#fff;font-size:12px}.gallery-arrow{position:absolute;top:45%;border:1px solid #dceae2;border-radius:50%;width:40px;height:40px;background:#fff;color:#075b4c;font-size:25px;display:grid;place-items:center;line-height:1;box-shadow:0 2px 8px #0002}.gallery-arrow.previous{left:10px}.gallery-arrow.next{right:10px}.gallery-thumbs{display:flex;gap:8px;overflow-x:auto;padding:3px}.gallery-thumb{flex:0 0 84px;overflow:hidden;border-radius:8px;border:2px solid transparent;background:#eaf7f0;padding:0}.gallery-thumb.active{border-color:#087e68}.gallery-thumb img{width:100%;aspect-ratio:4/3;object-fit:cover;display:block}.gallery-thumb:focus-visible,.gallery-arrow:focus-visible{outline:3px solid #087e68;outline-offset:2px}.room-gallery .detail-note{margin:0}@media(max-width:560px){.cover{height:200px}.gallery-thumb{flex-basis:65px}}
    .room .description{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;min-height:4.5em;flex:0 0 auto}
    .room-dialog{width:min(680px,calc(100vw - 32px));max-height:88vh;margin:auto;padding:0;border:1px solid #dceae2;border-radius:18px;background:#fff;color:#15352e;box-shadow:0 24px 80px #102f2850;overflow:auto}
    .room-dialog::backdrop{background:#092b26a0}
    .dialog-top{position:sticky;top:0;z-index:1;display:flex;justify-content:space-between;align-items:center;gap:12px;padding:18px 24px;border-bottom:1px solid #e4eee9;background:white}
    .dialog-top h2{margin:0;font-size:20px}.close-dialog{padding:8px 12px;flex:none}
    .room-dialog .details{display:grid;gap:18px;padding:24px;border:0;font-size:14px}
    .detail-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}.detail-heading h3{font-size:22px;margin:5px 0 0;overflow-wrap:anywhere}.detail-heading p{margin:0}
    .room-availability{background:#e6f6ee;color:#17614e;border-radius:20px;padding:6px 10px;font-size:12px;font-weight:700;white-space:nowrap}
    .detail-hero{display:grid;gap:8px;background:#eaf7f0;padding:18px;border-radius:12px}.detail-hero p{margin:0}.detail-hero .price{font-size:27px}
    .detail-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:0}.detail-facts div{background:#f6faf8;padding:12px;border-radius:9px}.detail-facts .full-detail{grid-column:1/-1}.detail-facts dt{color:#628078;font-size:12px;margin-bottom:5px}.detail-facts dd{margin:0;font-weight:700;overflow-wrap:anywhere}
    .detail-section{border-top:1px solid #e4eee9;padding-top:14px;display:grid;gap:8px}.detail-section h4,.detail-section p{margin:0}.detail-section h4{font-size:15px}.full-description{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65}.cost-row{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}.detail-note{color:#628078;font-size:13px;line-height:1.5}
    @media(max-width:560px){.dialog-top,.room-dialog .details{padding:16px}.detail-heading{flex-wrap:wrap}.detail-hero .price{font-size:23px}}
  `]
})
export class PublicRoomsComponent {
  private readonly http = inject(HttpClient);
  private readonly destroyRef=inject(DestroyRef);
  private galleryRequest?:Subscription;
  readonly galleryDetail=signal<PublicRoom|null>(null);
  readonly galleryLoading=signal(false);
  readonly galleryError=signal(false);
  private searchRequest?: Subscription;
  private optionsLoading = false;
  private readonly page = signal(0);
  readonly propertyFilter = signal('all');
  readonly propertyOptions = signal<PropertyOption[]>([]);
  readonly propertyOptionsError = signal(false);
  readonly auth = inject(AuthService);
  readonly result = signal<PublicRoomSearch | null>(null);
  readonly rooms = computed(() => this.result()?.items ?? []);
  readonly queryTooLong = computed(() => [...this.keyword().trim()].length > 200);
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly keyword = signal('');
  readonly budget = signal('all');
  readonly area = signal('all');
  readonly sort = signal('default');
  readonly expanded = signal<string | null>(null);
  readonly selectedRoom = signal<PublicRoom | null>(null);
  readonly photoIndex = signal(0);
  private readonly failedPhotos = signal<ReadonlySet<string>>(new Set());
  roomPhotos(room: PublicRoom): readonly DemoRoomPhoto[] {
    if(room.coverPhoto){
      const detail=this.galleryDetail();
      const photos=detail?.id===room.id && detail.photos?.length?detail.photos:[room.coverPhoto];
      return photos.map(displayPhoto).filter(photo=>!this.failedPhotos().has(photo.src));
    }
    const entry = DEMO_ROOM_PHOTOS[room.id.toLowerCase()];
    if (!entry || entry.propertyId !== room.propertyId.toLowerCase()) return [];
    return entry.photos.filter(photo => !this.failedPhotos().has(photo.src));
  }
  activeRoomPhoto(room: PublicRoom): DemoRoomPhoto | undefined {
    const photos = this.roomPhotos(room);
    return photos[this.photoIndex()] ?? photos[0];
  }
  movePhoto(room: PublicRoom, delta: number): void {
    const photos = this.roomPhotos(room);
    if (!photos.length) return;
    const current = Math.max(0, photos.findIndex(photo => photo.src === this.activeRoomPhoto(room)?.src));
    this.photoIndex.set((current + delta + photos.length) % photos.length);
  }
  markPhotoFailed(src: string): void {
    this.failedPhotos.update(current => new Set([...current, src]));
  }
  constructor() {
    this.loadPropertyOptions();
    this.load();
  }

  loadPropertyOptions(): void {
    if (this.optionsLoading) return;
    this.optionsLoading = true;
    this.propertyOptionsError.set(false);
    this.http.get<PropertyOption[]>('/api/public/rooms/properties')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: options => {
          this.propertyOptions.set(options);
          this.optionsLoading = false;
        },
        error: () => {
          this.propertyOptionsError.set(true);
          this.optionsLoading = false;
        },
      });
  }

  changeQuery(value: string): void {
    if (value === this.keyword()) return;
    this.keyword.set(value);
    this.page.set(0);
    this.load(400);
  }

  changeFilter(filter: 'propertyFilter' | 'budget' | 'area' | 'sort', value: string): void {
    if (this[filter]() === value) return;
    this[filter].set(value);
    this.page.set(0);
    this.load();
  }

  changePage(page: number): void {
    if (page < 0 || page === this.page()) return;
    this.page.set(page);
    this.load();
  }

  load(delay = 0): void {
    this.searchRequest?.unsubscribe();
    this.result.set(null);
    this.error.set(false);
    this.loading.set(!this.queryTooLong());
    if (this.queryTooLong()) return;

    const sort = this.sort() === 'asc' ? 'PRICE_ASC' : this.sort() === 'desc' ? 'PRICE_DESC' : 'RELEVANCE';
    let params = new HttpParams().set('page', this.page()).set('size', 12).set('sort', sort);
    const query = this.keyword().trim();
    if (query) params = params.set('q', query);
    if (this.propertyFilter() !== 'all') params = params.set('propertyId', this.propertyFilter());
    if (this.budget() !== 'all') params = params.set('maxRent', this.budget());
    if (this.area() !== 'all') params = params.set('minArea', this.area());

    this.searchRequest = (delay ? timer(delay) : of(0)).pipe(
      switchMap(() => this.http.get<PublicRoomSearch>('/api/public/rooms/search', { params })),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: result => {
        this.result.set(result);
        this.loading.set(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }

  resetFilters(): void {
    this.propertyFilter.set('all');
    this.keyword.set('');
    this.budget.set('all');
    this.area.set('all');
    this.sort.set('default');
    this.page.set(0);
    this.load();
  }

  openDetails(id: string, dialog: HTMLDialogElement): void {
    const room = this.rooms().find(candidate => candidate.id === id);
    if (!room) return;
    this.photoIndex.set(0);
    this.expanded.set(id);
    this.selectedRoom.set(room);
    this.galleryRequest?.unsubscribe();this.galleryDetail.set(null);this.galleryError.set(false);this.galleryLoading.set(false);
    if(room.coverPhoto){
      this.galleryLoading.set(true);
      this.galleryRequest=this.http.get<PublicRoom>(`/api/public/rooms/${encodeURIComponent(id)}`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next:detail=>{if(this.expanded()===id){if(detail.id===id&&detail.propertyId===room.propertyId)this.galleryDetail.set(detail);else this.galleryError.set(true);this.galleryLoading.set(false);}},
        error:()=>{if(this.expanded()===id){this.galleryLoading.set(false);this.galleryError.set(true);}}
      });
    }
    if (!dialog.open) dialog.showModal();
  }
  closeDetails(): void { this.expanded.set(null); this.selectedRoom.set(null); this.photoIndex.set(0);this.galleryRequest?.unsubscribe();this.galleryDetail.set(null);this.galleryLoading.set(false);this.galleryError.set(false); }
  money(value: number): string { return formatVnd(value) + ' đ'; }
}
