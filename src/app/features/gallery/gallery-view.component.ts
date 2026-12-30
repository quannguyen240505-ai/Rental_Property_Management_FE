import { Component, Input, OnChanges, signal, computed } from '@angular/core';
import { DisplayPhoto } from './gallery-photo';
@Component({selector:'app-gallery-view',standalone:true,template:`
  @if (active(); as photo) {
    <figure><img [src]="photo.src" [alt]="photo.label" (error)="failed(photo.src)"><figcaption>{{photo.label}} · {{visible().indexOf(photo)+1}}/{{visible().length}} @if(photo.demo){ · Ảnh minh họa }</figcaption></figure>
    @if(visible().length>1){<div class="thumbs">@for(p of visible();track $index;let i=$index){<button type="button" [class.selected]="active()?.src===p.src" [attr.aria-pressed]="active()?.src===p.src" [attr.aria-label]="'Xem '+p.label" (click)="index.set(i)"><img [src]="p.src" alt="" loading="lazy" (error)="failed(p.src)"><span>{{p.label}}</span></button>}</div>}
  } @else { <div class="empty">Chưa có ảnh</div> }
`,styles:[`figure{margin:0;overflow:hidden;border-radius:12px;background:#eef7f2}figure img{display:block;width:100%;max-height:460px;aspect-ratio:4/3;object-fit:contain;background:#e9f4ee}figcaption{padding:9px 12px;font-size:12px;color:#1d5c48}.thumbs{display:flex;gap:8px;overflow:auto;margin:9px 0}.thumbs button{flex:0 0 98px;display:grid;gap:4px;overflow:hidden;border:2px solid transparent;border-radius:8px;padding:3px;background:#f5faf7;font:inherit;font-size:10px;color:#365a4d;cursor:pointer}.thumbs button.selected{border-color:#087e68}.thumbs img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:5px}.empty{padding:24px;text-align:center;background:#edf5f0;border-radius:10px;color:#60786d}`]})
export class GalleryViewComponent implements OnChanges {
 @Input() photos:readonly DisplayPhoto[]=[];
 readonly items=signal<readonly DisplayPhoto[]>([]); readonly index=signal(0);readonly errors=signal<ReadonlySet<string>>(new Set());
 readonly visible=computed(()=>this.items().filter(p=>!this.errors().has(p.src)));
 readonly active=computed(()=>this.visible()[this.index()]??this.visible()[0]);
 ngOnChanges():void {this.items.set(this.photos);this.index.set(0);this.errors.set(new Set());}
 failed(src:string):void {this.errors.update(e=>new Set([...e,src]));this.index.set(0);}
}
