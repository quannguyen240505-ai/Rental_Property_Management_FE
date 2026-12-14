import {
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  Output,
  inject,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { PropertyService } from "../features/properties/property.service";
import { RoomService } from "../features/rooms/room.service";
import { PropertyItem } from "../features/properties/property.model";
import { RoomItem } from "../features/rooms/room.model";
export interface RoomSelection {
  propertyId: string;
  roomId: string;
  room: RoomItem | null;
}
@Component({
  selector: "app-room-picker",
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="selectors">
      <label
        >Khu trọ<select
          aria-label="Khu trọ"
          [ngModel]="propertyId"
          (ngModelChange)="chooseProperty($event)"
          [disabled]="disabled || loadingProperties()"
        >
          <option value="">Chọn khu trọ</option>
          @for (p of properties(); track p.id) {
            <option [value]="p.id">{{ p.name }} — {{ p.address }}</option>
          }
        </select></label
      >
      <label
        >Phòng<select
          aria-label="Phòng"
          [ngModel]="roomId"
          (ngModelChange)="chooseRoom($event)"
          [disabled]="disabled || loading() || !propertyId"
        >
          <option value="">
            {{ loading() ? "Đang tải phòng…" : "Chọn phòng" }}
          </option>
          @for (r of rooms(); track r.id) {
            <option [value]="r.id">{{ r.code }} — {{ r.title }}</option>
          }
        </select></label
      >
    </div>
    @if (error()) {
      <p role="alert">
        {{ error() }} <button type="button" (click)="load()">Tải lại</button>
      </p>
    }
    @if (!loadingProperties() && !properties().length && !error()) {
      <p>Chưa có khu trọ. Tạo khu trọ trong mục quản lý trước.</p>
    }
    @if (propertyId && !loading() && !rooms().length && !error()) {
      <p>Khu trọ chưa có phòng.</p>
    }
  `,
  styles: [
    `
      .selectors {
        display: flex;
        gap: 16px;
        flex-wrap: wrap;
      }
      label {
        display: grid;
        gap: 8px;
        flex: 1;
        min-width: 220px;
      }
      select {
        padding: 11px;
        border: 1px solid #b8d8d2;
        border-radius: 8px;
        background: white;
        width: 100%;
      }
      p {
        color: #a52d34;
      }
    `,
  ],
})
export class RoomPickerComponent {
  @Input() propertyId = "";
  @Input() roomId = "";
  @Input() disabled = false;
  @Output() selection = new EventEmitter<RoomSelection>();
  readonly properties = signal<PropertyItem[]>([]);
  readonly rooms = signal<RoomItem[]>([]);
  readonly loading = signal(false);
  readonly loadingProperties = signal(false);
  readonly error = signal("");
  private property = inject(PropertyService);
  private roomService = inject(RoomService);
  private destroy = inject(DestroyRef);
  private version = 0;
  constructor() {
    this.load();
  }
  load() {
    this.loadingProperties.set(true);
    this.error.set("");
    this.property
      .list()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (rows) => {
          this.properties.set(rows);
          this.loadingProperties.set(false);
          if (this.propertyId) this.loadRooms();
        },
        error: () => {
          this.loadingProperties.set(false);
          this.error.set(
            "Không tải được khu trọ. Kiểm tra Property và quyền truy cập.",
          );
        },
      });
  }
  chooseProperty(id: string) {
    this.propertyId = id;
    this.roomId = "";
    this.rooms.set([]);
    this.selection.emit({ propertyId: id, roomId: "", room: null });
    this.loadRooms();
  }
  private loadRooms() {
    const version = ++this.version;
    this.error.set("");
    this.loading.set(!!this.propertyId);
    if (!this.propertyId) return;
    this.roomService
      .listByProperty(this.propertyId)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (rows) => {
          if (version !== this.version) return;
          this.rooms.set(rows);
          this.loading.set(false);
        },
        error: () => {
          if (version !== this.version) return;
          this.loading.set(false);
          this.error.set("Không tải được phòng. Chọn lại khu trọ để thử lại.");
        },
      });
  }
  chooseRoom(id: string) {
    this.roomId = id;
    this.selection.emit({
      propertyId: this.propertyId,
      roomId: id,
      room: this.rooms().find((r) => r.id === id) ?? null,
    });
  }
}
