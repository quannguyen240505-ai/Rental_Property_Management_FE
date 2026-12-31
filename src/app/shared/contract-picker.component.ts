import {
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  inject,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { DatePipe } from "@angular/common";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { catchError, forkJoin, map, of, switchMap } from "rxjs";
import { RentalService } from "../features/rental/rental.service";
import { RentalContract, RentalContractStatus } from "../features/rental/rental.model";
import { RoomService } from "../features/rooms/room.service";
import { DemoDataService, TenantProfile } from "./demo-data.service";
import { RoomItem } from "../features/rooms/room.model";
export interface ContractSelection {
  contract: RentalContract;
  tenant: TenantProfile | null;
  room: RoomItem;
}
@Component({
  selector: "app-contract-picker",
  standalone: true,
  imports: [DatePipe, FormsModule],
  template: `
    <label
      >{{ showTenant ? "Hợp đồng và người thuê" : "Hợp đồng" }}<select
        [ngModel]="value"
        (ngModelChange)="choose($event)"
        [disabled]="disabled || loading()"
      >
        <option value="">
          {{ loading() ? "Đang tải hợp đồng…" : "Chọn hợp đồng" }}
        </option>
        @for (row of visible(); track row.contract.id) {
          <option [value]="row.contract.id">
            {{ row.room.code }} — @if (row.tenant; as tenant) { {{ tenant.fullName }} — }
            {{ row.contract.startDate | date: "dd/MM/yyyy" }} → {{ row.contract.endDate | date: "dd/MM/yyyy" }} ({{
              statusLabels[row.contract.status] || "Chưa rõ trạng thái"
            }})
          </option>
        }
      </select></label
    >
    @if (error()) {
      <p role="alert">
        {{ error() }} <button type="button" (click)="load()">Tải lại</button>
      </p>
    }
    @if (!loading() && !visible().length && !error()) {
      <p>Chưa có hợp đồng phù hợp. Tạo hợp đồng và hồ sơ người thuê trước.</p>
    }
  `,
  styles: [
    `
      label {
        display: grid;
        gap: 8px;
      }
      select {
        padding: 11px;
        border: 1px solid #b8d8d2;
        border-radius: 8px;
        width: 100%;
        background: white;
      }
    `,
  ],
})
export class ContractPickerComponent implements OnInit {
  @Input() roomId = "";
  @Input() disabled = false;
  @Input() value = "";
  @Input() activeOnly = false;
  @Input() showTenant = true;
  @Output() selection = new EventEmitter<ContractSelection | null>();
  readonly rows = signal<ContractSelection[]>([]);
  readonly loading = signal(false);
  readonly error = signal("");
  readonly statusLabels: Record<RentalContractStatus, string> = {
    DRAFT: "Bản nháp",
    ACTIVE: "Đang hiệu lực",
    ENDED: "Đã kết thúc",
    COMPLETED: "Đã hoàn tất",
    CANCELLED: "Đã hủy",
  };
  private rental = inject(RentalService);
  private rooms = inject(RoomService);
  private data = inject(DemoDataService);
  private destroy = inject(DestroyRef);
  ngOnInit() {
    this.load();
  }
  visible() {
    return this.rows().filter(
      (r) =>
        (!this.roomId || r.room.id === this.roomId) &&
        (!this.activeOnly || r.contract.status === "ACTIVE"),
    );
  }
  load() {
    this.loading.set(true);
    this.error.set("");
    this.rental
      .getContracts()
      .pipe(
        switchMap((contracts) =>
          contracts.length
            ? forkJoin(
                contracts.map((contract) =>
                  forkJoin({
                    room: this.rooms.getById(contract.roomId),
                    tenant: this.showTenant ? this.data.tenant(contract.tenantProfileId) : of(null),
                  }).pipe(
                    map(({ room, tenant }) => ({ contract, room, tenant })),
                    catchError(() => of(null)),
                  ),
                ),
              )
            : of([]),
        ),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe({
        next: (rows) => {
          this.rows.set(rows.filter((r): r is ContractSelection => r !== null));
          this.loading.set(false);
          if (rows.some((r) => r === null))
            this.error.set(
              "Một số hợp đồng thiếu dữ liệu phòng/người thuê; không thể chọn các hợp đồng đó.",
            );
        },
        error: () => {
          this.loading.set(false);
          this.error.set(
            "Không tải được hợp đồng. Kiểm tra Rental, Property và quyền OWNER.",
          );
        },
      });
  }
  choose(id: string) {
    this.value = id;
    this.selection.emit(
      this.visible().find((r) => r.contract.id === id) ?? null,
    );
  }
}
