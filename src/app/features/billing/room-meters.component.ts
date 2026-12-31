import { CommonModule } from "@angular/common";
import { HttpErrorResponse } from "@angular/common/http";
import { Component, DestroyRef, computed, inject, input, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormsModule } from "@angular/forms";
import { Observable, finalize, switchMap } from "rxjs";
import {
  RoomPickerComponent,
  RoomSelection,
} from "../../shared/room-picker.component";
import {
  MeterRoom,
  RentalMeterReading,
  RoomMeterHistory,
  UtilityType,
} from "./billing.models";
import { BillingService } from "./billing.service";
import { MeterEvidenceComponent } from "./meter-evidence.component";

@Component({
  selector: "app-room-meters",
  imports: [
    CommonModule,
    FormsModule,
    RoomPickerComponent,
    MeterEvidenceComponent,
  ],
  templateUrl: "./room-meters.component.html",
  styleUrl: "./billing.component.css",
})
export class RoomMetersComponent {
  readonly owner = input.required<boolean>();

  private readonly api = inject(BillingService);
  private readonly destroy = inject(DestroyRef);
  readonly busy = signal(false);
  readonly error = signal("");
  readonly history = signal<RoomMeterHistory | null>(null);
  readonly message = signal("");
  private readonly selectedBoundary = signal("");
  readonly visibleReadings = computed(() => {
    const readings = this.history()?.readings ?? [];
    const boundary = this.selectedBoundary();
    if (!boundary) return readings;
    const time = Date.parse(boundary + "T00:00:00+07:00");
    return readings.filter((reading) => Date.parse(reading.measuredAt) === time);
  });
  readonly labels = {
    ELECTRICITY: "Điện (kWh)",
    WATER: "Nước (m³)",
    PENDING: "Chờ xác minh",
    VERIFIED: "Đã xác minh",
    DISPUTED: "Có tranh chấp",
  };

  room: MeterRoom = { propertyId: "", roomId: "" };
  boundaryDate = "";
  register = {
    utilityType: "ELECTRICITY" as UtilityType,
    serialNumber: "",
    installedAt: "",
  };
  meterId = "";
  measuredAt = "";
  value: number | null = null;
  replacement = false;
  replacementSerialNumber = "";
  replacementInitialValue: number | null = null;
  reason = "";
  image: File | null = null;
  correction: RentalMeterReading | null = null;
  disputedReading: RentalMeterReading | null = null;
  disputeReason = "";

  selection(room: RoomSelection) {
    this.room = { propertyId: room.propertyId, roomId: room.roomId };
    this.history.set(null);
    this.boundaryDate = "";
    this.selectedBoundary.set("");
    this.error.set("");
    this.message.set("");
    this.register.serialNumber = "";
    this.register.installedAt = "";
    this.resetReading();
    this.disputedReading = null;
    if (room.roomId) this.load();
  }

  load() {
    this.message.set("");
    this.run(this.api.roomMeters(this.room));
  }

  filterBoundary() {
    this.selectedBoundary.set(this.boundaryDate);
  }

  registerMeter() {
    if (!this.owner() || this.busy()) return;
    this.save(
      this.api.registerRoomMeter({
        ...this.room,
        ...this.register,
        installedAt: this.vietnamInstant(this.register.installedAt),
      }),
      () => {
        this.register.serialNumber = "";
        this.register.installedAt = "";
      },
    );
  }

  record() {
    if (!this.image || this.value === null) return;
    const isReplacement =
      this.replacement || !!this.correction?.replacementMeterId;
    if (isReplacement && this.replacementInitialValue === null) return;
    if (this.correction && !this.owner()) return;
    const measuredAt = this.correction?.measuredAt ?? this.measurementInstant();
    if (!measuredAt || !this.meterId || !this.validIndex(this.value) ||
        (isReplacement && !this.validIndex(this.replacementInitialValue))) {
      this.error.set("Kiểm tra thời điểm đo, công tơ và chỉ số (tối đa 3 chữ số thập phân).");
      return;
    }
    const block = this.measurementBlock();
    if (block) {
      this.error.set(block);
      return;
    }
    this.save(
      this.api.recordRentalMeterReading(
        {
          ...this.room,
          meterId: this.meterId,
          measuredAt,
          value: this.value,
          replacementSerialNumber: this.replacement
            ? this.replacementSerialNumber
            : undefined,
          replacementInitialValue: isReplacement
            ? (this.replacementInitialValue ?? undefined)
            : undefined,
          reason: this.reason.trim() || undefined,
          supersedesId: this.correction?.id,
        },
        this.image,
      ),
      () => this.resetReading(),
    );
  }

  correct(reading: RentalMeterReading) {
    if (!this.owner() || this.busy()) return;
    this.resetReading();
    this.correction = reading;
    this.meterId = reading.meterId;
    this.value = reading.value;
    this.replacementInitialValue = reading.replacementInitialValue;
  }

  decide(reading: RentalMeterReading, action: "VERIFY" | "DISPUTE") {
    if (!this.owner() || this.busy()) return;
    this.save(
      this.api.decideRentalMeterReading(
        this.room,
        reading.id,
        action,
        action === "DISPUTE" ? this.disputeReason.trim() : undefined,
      ),
      () => {
        this.disputedReading = null;
        this.disputeReason = "";
      },
    );
  }

  selectImage(input: HTMLInputElement) {
    this.image = input.files?.item(0) ?? null;
    input.value = "";
  }

  resetReading() {
    this.correction = null;
    this.meterId = "";
    this.measuredAt = "";
    this.value = null;
    this.replacement = false;
    this.replacementSerialNumber = "";
    this.replacementInitialValue = null;
    this.reason = "";
    this.image = null;
  }

  serial(id: string) {
    return (
      this.history()?.meters.find((meter) => meter.id === id)?.serialNumber ??
      id
    );
  }

  isCurrentMeter(meterId: string): boolean {
    const meters = this.history()?.meters ?? [];
    const meter = meters.find((item) => item.id === meterId);
    return !!meter && !meters.some((item) => item.utilityType === meter.utilityType &&
      Date.parse(item.installedAt) > Date.parse(meter.installedAt));
  }

  latestCurrentReading(meterId: string): RentalMeterReading | undefined {
    const readings = this.history()?.readings ?? [];
    return readings.find((reading) => reading.meterId === meterId && reading.current);
  }

  latestVerifiedReading(meterId: string): RentalMeterReading | undefined {
    return this.history()?.readings.find((reading) =>
      reading.meterId === meterId && reading.current && reading.status === "VERIFIED",
    );
  }

  previousReading(): RentalMeterReading | undefined {
    const measuredAt = this.correction?.measuredAt ?? this.measurementInstant();
    if (!this.meterId) return undefined;
    if (!measuredAt) return this.latestCurrentReading(this.meterId);
    return this.history()?.readings.find((reading) => reading.current && reading.meterId === this.meterId &&
      Date.parse(reading.measuredAt) < Date.parse(measuredAt));
  }

  measurementBlock(): string {
    const data = this.history();
    const measuredAt = this.measurementInstant();
    if (!data || !measuredAt || !this.meterId || this.correction) return "";
    const meter = data.meters.find((row) => row.id === this.meterId);
    if (!meter) return "Không tìm thấy công tơ đã chọn.";
    const measured = Date.parse(measuredAt);
    if (measured > Date.now()) return "Thời điểm đo phải là thời điểm đã qua hoặc hiện tại.";
    if (data.readings.some((row) => row.current && row.meterId === meter.id && Date.parse(row.measuredAt) === measured))
      return "Đã có chỉ số tại thời điểm đo này. Chủ trọ có thể hiệu chỉnh nếu cần.";
    const installed = Date.parse(meter.installedAt);
    const replacements = data.meters.filter((row) => row.id !== meter.id && row.utilityType === meter.utilityType);
    if (measured < installed || replacements.some((row) => {
      const change = Date.parse(row.installedAt);
      return (change > installed && change <= measured) || (change < installed && measured === installed);
    })) return "Công tơ không hoạt động tại thời điểm đo.";
    if (this.replacement && !this.isCurrentMeter(meter.id)) return "Chỉ được thay công tơ đang sử dụng.";
    return "";
  }

  private validIndex(value: number | null): boolean {
    return value !== null && value >= 0 && value <= 999999999.999 && /^\d+(\.\d{1,3})?$/.test(String(value));
  }

  private measurementInstant(): string | null {
    const instant = Date.parse(this.measuredAt + "+07:00");
    return Number.isFinite(instant) ? new Date(instant).toISOString() : null;
  }

  private vietnamInstant(value: string) {
    return new Date(value + "+07:00").toISOString();
  }

  private save(request: Observable<unknown>, onSaved: () => void) {
    this.message.set("");
    this.run(
      request.pipe(
        switchMap(() => {
          onSaved();
          this.message.set("Đã lưu thay đổi.");
          return this.api.roomMeters(this.room);
        }),
      ),
    );
  }

  private run(request: Observable<RoomMeterHistory>) {
    if (this.busy() || !this.room.roomId) return;
    this.error.set("");
    this.busy.set(true);
    request
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (history) => {
          this.history.set(history);
          if (this.message()) this.message.set("Đã lưu và cập nhật dữ liệu công tơ.");
        },
        error: (error: HttpErrorResponse) => {
          if ([401, 403, 404].includes(error.status)) this.history.set(null);
          if (this.message()) {
            this.message.set("Đã lưu thay đổi. Tải lại công tơ để xem dữ liệu mới.");
            this.history.set(null);
          }
          const detail = error.error?.message ?? error.error?.detail;
          const messages: Record<string, string> = {
            READING_ALREADY_RECORDED:
              "Đã có chỉ số tại thời điểm này. Chủ nhà có thể lập bản hiệu chỉnh.",
            READING_REVISION_CHANGED:
              "Chỉ số đã có phiên bản mới. Hãy tải lại danh sách.",
            METER_NOT_ACTIVE_AT_MEASUREMENT:
              "Công tơ không hoạt động tại thời điểm đo.",
            INVALID_METER_REPLACEMENT:
              "Thông tin thay công tơ mâu thuẫn với lịch sử đã ghi.",
            INVALID_MEASURED_AT:
              "Thời điểm đo hoặc lắp đặt không được ở tương lai.",
            METER_INDEX_DECREASED:
              "Chỉ số không khớp thứ tự tăng của công tơ. Hãy đối chiếu các lần đo liền trước, liền sau và chỉ số khi thay công tơ.",
            METER_ALREADY_REGISTERED:
              "Phòng đã có công tơ loại này. Dùng chức năng thay công tơ khi ghi chỉ số.",
          };
          this.error.set(
            messages[detail] ??
              detail ??
              "Không thể xử lý công tơ. Hãy kiểm tra phạm vi và thử lại.",
          );
        },
      });
  }
}
