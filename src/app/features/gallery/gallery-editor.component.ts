import { Component, Input, Output, EventEmitter, OnDestroy, signal } from '@angular/core';
import { GalleryPhoto, PhotoKind, PHOTO_LABELS, compressPhoto } from './gallery-photo';

@Component({selector:'app-gallery-editor', standalone:true, template:`
  <div class="upload-box">
    <strong>{{ property ? 'Ảnh tổng quan khu trọ' : 'Bộ ảnh phòng trọ' }}</strong>
    <p>{{ property ? 'Chọn một ảnh mặt tiền hoặc tổng quan.' : 'Ảnh đầu tiên là ảnh đại diện. Chọn tối đa 6 ảnh, ghi rõ phòng chính, nhà vệ sinh hoặc góc khác.' }}</p>
    <p>JPG, PNG, WebP · Tự nén ảnh trước khi lưu.</p>
    <input type="file" accept="image/jpeg,image/png,image/webp" [multiple]="!property" [disabled]="disabled || busy()" [attr.aria-label]="property ? 'Chọn ảnh khu trọ' : 'Chọn ảnh phòng'" (change)="select($event)">
    @if (existing && !photos().length && !clearRequested()) { <p>Ảnh đã lưu được giữ nguyên nếu không chọn ảnh mới.</p> }
    @if (existing && !photos().length && !clearRequested()) { <button type="button" [disabled]="disabled || busy()" (click)="clearStored()">Xóa ảnh đã lưu khi bấm Lưu</button> }
    @if (clearRequested()) { <p role="status">Bộ ảnh cũ sẽ bị xóa khi lưu. <button type="button" [disabled]="disabled || busy()" (click)="undo()">Hoàn tác</button></p> }
    @if (busy()) { <p role="status">Đang xử lý ảnh…</p> }
    @if (error()) { <p class="error" role="alert">{{error()}}</p> }
    <div class="previews">
      @for (photo of photos(); track $index; let i=$index) {
        <div class="preview"><img [src]="photo.src" [alt]="labels[photo.kind]">
          @if (!property) {
            <select [value]="photo.kind" [disabled]="disabled || busy()" [attr.aria-label]="'Loại ảnh '+(i+1)" (change)="setKind(i,$any($event.target).value)">
              @for (kind of kinds; track kind) { <option [value]="kind">{{labels[kind]}}</option> }
            </select>
          }
          <small>{{ i === 0 ? 'Ảnh đại diện' : 'Ảnh '+(i+1) }}</small>
          <div class="actions">@if (i>0) { <button type="button" [disabled]="disabled || busy()" (click)="makeCover(i)">Làm ảnh bìa</button> }<button type="button" [disabled]="disabled || busy()" (click)="remove(i)">Bỏ ảnh</button></div>
        </div>
      }
    </div>
  </div>
`,styles:[`
  .upload-box{border:1px dashed #9bcbbb;border-radius:13px;padding:14px;background:#f5fbf8;color:#204b3c;display:grid;gap:8px;min-width:0}.upload-box p{margin:0;font-size:12px;line-height:1.5;color:#5c756c}.upload-box strong{font-size:14px}.previews{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:9px}.preview{display:grid;gap:5px;min-width:0}.preview img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px}.preview select{width:100%;font:inherit;font-size:12px;border:1px solid #d0e4db;border-radius:7px;padding:7px}.upload-box button{font:inherit;font-size:12px;border:1px solid #b7d8c9;border-radius:7px;background:white;color:#08634d;padding:6px;cursor:pointer}.actions{display:flex;flex-wrap:wrap;gap:5px}.error{color:#a52638!important}.upload-box input{max-width:100%;font-size:12px}
`]})
export class GalleryEditorComponent implements OnDestroy {
  @Input() property = false;
  @Input() existing = false;
  @Input() disabled = false;
  @Output() photosChange = new EventEmitter<GalleryPhoto[] | null>();
  @Output() busyChange = new EventEmitter<boolean>();
  readonly photos=signal<GalleryPhoto[]>([]);
  readonly busy=signal(false);
  readonly clearRequested=signal(false);
  readonly error=signal('');
  readonly labels=PHOTO_LABELS;
  readonly kinds: PhotoKind[]=['ROOM','BATHROOM','KITCHEN','BALCONY','OTHER'];
  private destroyed=false;
  ngOnDestroy():void { this.destroyed=true; }
  private emit():void { this.photosChange.emit(this.photos().length ? this.photos() : this.clearRequested() ? [] : null); }
  async select(event:Event):Promise<void> {
    if(this.disabled || this.busy()) return;
    const input=event.target as HTMLInputElement;
    const files=Array.from(input.files??[]); input.value='';
    if(!files.length) return;
    const old=this.property ? [] : this.photos();
    if(old.length+files.length > (this.property?1:6)) { this.error.set('Vượt số lượng ảnh cho phép.'); return; }
    this.busy.set(true); this.busyChange.emit(true); this.error.set('');
    try {
      const added:GalleryPhoto[]=[];
      for(const file of files) added.push({kind:this.property?'OVERVIEW':'ROOM',src:await compressPhoto(file)});
      if(!this.destroyed){this.photos.set([...old,...added]); this.clearRequested.set(false); this.emit();}
    } catch(e) { if(!this.destroyed) this.error.set(e instanceof Error ? e.message : 'Không đọc được ảnh.'); }
    finally { if(!this.destroyed){this.busy.set(false);this.busyChange.emit(false);} }
  }
  setKind(i:number,kind:PhotoKind):void { if(!this.kinds.includes(kind)) return; this.photos.update(p=>p.map((v,j)=>i===j?{...v,kind}:v));this.emit(); }
  makeCover(i:number):void { const p=this.photos();if(i<=0||i>=p.length)return;this.photos.set([p[i],...p.filter((_,j)=>j!==i)]);this.emit(); }
  remove(i:number):void { this.photos.update(p=>p.filter((_,j)=>i!==j));this.emit(); }
  clearStored():void {this.clearRequested.set(true);this.emit();}
  undo():void {this.clearRequested.set(false);this.emit();}
}
