import { ManualInvoicePaymentComponent } from "./manual-invoice-payment.component";
import { DebtSummaryComponent } from "./debt-summary.component";
import { PaymentHistoryComponent } from "./payment-history.component";
import { PaymentExtensionsComponent } from "./payment-extensions.component";
import { InvoiceCollectionsComponent } from "./invoice-collections.component";
import { MeterEvidenceComponent } from "./meter-evidence.component";
import { RoomMetersComponent } from "./room-meters.component";
import { CommonModule } from "@angular/common";
import { HttpErrorResponse, HttpEventType } from "@angular/common/http";
import { Component, DestroyRef, inject, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormsModule } from "@angular/forms";
import { Observable, filter, finalize, map, tap } from "rxjs";
import { VndMoneyDirective, formatVnd } from "../../shared/vnd-money.directive";
import {
  RoomPickerComponent,
  RoomSelection,
} from "../../shared/room-picker.component";
import {
  ContractPickerComponent,
  ContractSelection,
} from "../../shared/contract-picker.component";
import { AuthService } from "../../core/auth/auth.service";
import { BillingService } from "./billing.service";
import {
  Invoice,
  InvoiceLineRequest,
  InvoiceRequest,
  MeterReading,
  MeterReadingRequest,
  RentalPeriodContext,
  RentalPeriodKey,
} from "./billing.models";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const currentMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const newLine = (): InvoiceLineRequest => ({
  lineType: "RENT",
  description: "",
  quantity: 1,
  unitPrice: 0,
});

@Component({
  selector: "app-billing",
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    VndMoneyDirective,
    RoomPickerComponent,
    ContractPickerComponent,
    ManualInvoicePaymentComponent,
    DebtSummaryComponent,
    PaymentHistoryComponent,
    PaymentExtensionsComponent,
    InvoiceCollectionsComponent,
    MeterEvidenceComponent,
    RoomMetersComponent,
  ],
  templateUrl: "./billing.component.html",
  styleUrl: "./billing.component.css",
})
export class BillingComponent {
  private readonly auth = inject(AuthService, { optional: true });
  readonly isStaff = () => this.auth?.role() === "STAFF";
  readonly currentRole = () => this.auth?.role() === "OWNER" || this.auth?.role() === "STAFF"
    ? this.auth.role() as "OWNER" | "STAFF" : null;
  readonly currentActorId = () => this.auth?.userId?.() ?? null;
  readonly roomInvoices = signal<Invoice[]>([]);
  readonly invoiceHistory = signal<Invoice[]>([]);
  readonly replacementConflict = signal(false);

  findRoomInvoices() {
    this.invoice.set(null);
    this.roomInvoices.set([]);
    this.run(this.api.listByRoom(this.draft.roomId, this.draft.billingPeriod), (rows) => {
      this.roomInvoices.set(rows);
      if (!rows.length) this.success.set("Chưa có hóa đơn của phòng trong kỳ này.");
    });
  }

  private readonly api = inject(BillingService);
  private readonly destroyRef = inject(DestroyRef);
  readonly meterImage = signal<File | null>(null);
  readonly meterPreview = signal<string | null>(null);
  readonly uploadProgress = signal<number | null>(null);

  constructor() {
    this.destroyRef.onDestroy(() => this.clearMeterImage());
  }

  selectMeterImage(input: HTMLInputElement) {
    const selected = input.files?.[0];
    input.value = "";
    if (!selected) return;
    this.clearMeterImage();
    if (!selected.size || !["image/jpeg", "image/png"].includes(selected.type)) {
      this.fail("Chọn ảnh JPG hoặc PNG có dữ liệu.");
      return;
    }
    this.clear();
    this.meterImage.set(selected);
    this.meterPreview.set(URL.createObjectURL(selected));
  }

  clearMeterImage() {
    const url = this.meterPreview();
    if (url) URL.revokeObjectURL(url);
    this.meterImage.set(null);
    this.meterPreview.set(null);
    this.uploadProgress.set(null);
  }
  readonly debtRefresh = signal(0);
  onPaymentRecorded(invoice: Invoice) {
    this.showInvoice(invoice);
    this.debtRefresh.update((n) => n + 1);
  }
  onCollectionInvoiceRefreshed(invoice: Invoice) {
    if (this.invoice()?.id === invoice.id) this.showInvoice(invoice);
    this.debtRefresh.update(n => n + 1);
  }
  onExtensionRefreshed(invoice: Invoice) {
    this.invoice.set(invoice);
    this.debtRefresh.update(n => n + 1);
  }
  readonly busy = signal(false);
  readonly error = signal("");
  readonly success = signal("");
  readonly readings = signal<MeterReading[]>([]);
  readonly invoice = signal<Invoice | null>(null);
  readonly queried = signal(false);
  readonly uuidPattern = UUID.source;
  tab: "meter" | "room-meters" | "invoice" = "meter";
  rentalPeriod: RentalPeriodKey = { contractId: "", propertyId: "", roomId: "", periodNumber: 1 };
  rentalContext = signal<RentalPeriodContext | null>(null);
  rentalInvoices = signal<Invoice[]>([]);
  rentalReplacement = signal<Invoice | null>(null);
  rentalFeeCodes = "";
  meter: MeterReadingRequest = {
    propertyId: "",
    roomId: "",
    billingPeriod: currentMonth(),
    utilityType: "ELECTRICITY",
    previousReading: 0,
    currentReading: 0,
    meterReplaced: false,
    meterReplacementReason: null,
    evidenceUrl: null,
  };
  draft: InvoiceRequest = {
    propertyId: "",
    roomId: "",
    contractId: "",
    tenantUserId: "",
    billingPeriod: currentMonth(),
    lines: [newLine()],
  };
  readonly money = formatVnd;
  tenantName = "";
  selectRoom(s: RoomSelection) {
    if (this.draft.replacesInvoiceId) return;
    this.roomInvoices.set([]);
    this.invoiceHistory.set([]);
    this.clearMeterImage();
    this.meter.propertyId = s.propertyId;
    this.meter.roomId = s.roomId;
    this.readings.set([]);
    this.queried.set(false);
    this.draft.propertyId = s.propertyId;
    this.draft.roomId = s.roomId;
    this.draft.contractId = "";
    this.draft.tenantUserId = "";
    this.tenantName = "";
    this.draft.lines = [newLine()];
    this.invoice.set(null);
  }
  selectContract(row: ContractSelection | null) {
    if (this.draft.replacesInvoiceId) return;
    this.invoiceHistory.set([]);
    this.draft.contractId = "";
    this.draft.tenantUserId = "";
    this.tenantName = "";
    if (!row) return;
    if (!row.tenant.userId)
      return this.fail(
        "Hồ sơ người thuê chưa liên kết tài khoản. Cần bổ sung hồ sơ trước.",
      );
    this.draft.propertyId = row.room.propertyId;
    this.draft.roomId = row.room.id;
    this.draft.contractId = row.contract.id;
    this.draft.tenantUserId = row.tenant.userId;
    this.tenantName = row.tenant.fullName;
    const rent = this.draft.lines.find((l) => l.lineType === "RENT");
    if (rent) {
      rent.unitPrice = row.contract.rentAmount;
      rent.description = "Tiền thuê phòng " + row.room.code;
    }
    this.invoice.set(null);
  }
  findInvoices() {
    if (!this.draft.contractId)
      return this.fail("Chọn hợp đồng trước khi tra cứu.");
    this.invoice.set(null);
    this.run(
      this.api.list(this.draft.contractId, this.draft.billingPeriod),
      (rows) => {
        this.invoiceHistory.set(rows);
        if (this.draft.replacesInvoiceId) {
          this.replacementConflict.set(this.replacementUnavailable(rows, this.draft.replacesInvoiceId));
        }
        if (rows.length) this.showInvoice(rows.find(row => row.status !== "CANCELLED") ?? rows[0]);
        else this.success.set("Chưa có hóa đơn của hợp đồng trong kỳ này.");
      },
    );
  }
  invoiceId = "";
  confirmIssue = false;
  cancellationReason = "";
  confirmCancellation = false;
  readonly labels: Record<string, string> = {
    ELECTRICITY: "Điện",
    WATER: "Nước",
    RENT: "Tiền thuê",
    SERVICE_FEE: "Phí dịch vụ",
    OTHER: "Khác",
    DRAFT: "Nháp",
    ISSUED: "Đã phát hành",
    PARTIALLY_PAID: "Thanh toán một phần",
    PAID: "Đã thanh toán",
    OVERDUE: "Quá hạn",
    CANCELLED: "Đã hủy",
  };
  private validId(s: string) {
    return UUID.test(s.trim());
  }
  private clear() {
    this.error.set("");
    this.success.set("");
  }
  private fail(message: string) {
    this.clear();
    this.error.set(message);
  }
  private run<T>(request: Observable<T>, next: (value: T) => void, onConflict?: () => void) {
    if (this.busy()) return;
    this.clear();
    this.busy.set(true);
    request
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next,
        error: (e: HttpErrorResponse) => {
          if (e.status === 409 && onConflict) {
            onConflict();
            return;
          }
          if (this.isStaff() && [401, 403, 503].includes(e.status)) {
            this.readings.set([]);
            this.invoice.set(null);
            this.roomInvoices.set([]);
          }
          const fallback: Record<number, string> = {
            0: "Không kết nối được máy chủ.",
            400: "Dữ liệu không hợp lệ.",
            401: "Phiên đăng nhập không hợp lệ.",
            403: "Bạn không có quyền thực hiện.",
            404: "Không tìm thấy dữ liệu hoặc API.",
            409: "Dữ liệu bị trùng hoặc trạng thái không hợp lệ.",
            413: "Ảnh vượt giới hạn dung lượng hoặc kích thước.",
            503: "Dịch vụ tạm thời không khả dụng. Vui lòng thử lại.",
            415: "File không phải ảnh JPG hoặc PNG hợp lệ.",
          };
          const detail = e.error?.message || e.error?.detail;
          const imageErrors: Record<string, string> = {
            EMPTY_METER_IMAGE: "Ảnh không có dữ liệu.",
            INVALID_METER_IMAGE: fallback[415],
            METER_IMAGE_TOO_LARGE: fallback[413],
            METER_IMAGE_DIMENSIONS_TOO_LARGE: fallback[413],
            METER_EVIDENCE_STORAGE_UNAVAILABLE: "Không lưu được ảnh. Vui lòng thử lại.",
          };
          const rentalErrors: Record<string, string> = {
            RENTAL_DRAFT_SOURCE_CHANGED: "Dữ liệu nguồn đã thay đổi. Hủy bản nháp và lập hóa đơn thay thế.",
            RENTAL_DRAFT_REPLACEMENT_REQUIRED: "Hủy bản nháp cũ và lập bản thay thế có chỉ số đã xác minh.",
            RENTAL_METER_PERIOD_NOT_CLOSED: "Kỳ thuê chưa đến thời điểm chốt chỉ số.",
            METER_EVIDENCE_MISSING: "Không tìm thấy ảnh minh chứng. Kiểm tra chỉ số trước khi phát hành.",
            VERIFIED_METER_BOUNDARY_REQUIRED_ELECTRICITY: "Thiếu chỉ số điện đã xác minh tại biên kỳ hoặc lúc thay công tơ.",
            VERIFIED_METER_BOUNDARY_REQUIRED_WATER: "Thiếu chỉ số nước đã xác minh tại biên kỳ hoặc lúc thay công tơ.",
            REQUIRED_UTILITY_PRICE_MISSING_ELECTRICITY: "Thiếu giá điện áp dụng tại ngày đầu kỳ thuê.",
            REQUIRED_UTILITY_PRICE_MISSING_WATER: "Thiếu giá nước áp dụng tại ngày đầu kỳ thuê.",
          };
          this.error.set(
            typeof detail === "string" && detail.trim()
              ? rentalErrors[detail] ?? imageErrors[detail] ?? detail
              : fallback[e.status] || `Lỗi máy chủ (${e.status}).`,
          );
        },
      });
  }
  selectTab(tab: "meter" | "room-meters" | "invoice") {
    if (!this.busy()) {
      this.tab = tab;
      this.clear();
    }
  }
  saveMeter() {
    const m = this.meter;
    if (
      !this.validId(m.propertyId) ||
      !this.validId(m.roomId) ||
      !PERIOD.test(m.billingPeriod) ||
      ![m.previousReading, m.currentReading].every(
        (n) => Number.isSafeInteger(n) && n >= 0,
      )
    )
      return this.fail("Nhập đủ UUID và kỳ hóa đơn.");
    if (m.currentReading < m.previousReading)
      return this.fail(
        "Chỉ số mới không được nhỏ hơn chỉ số cũ. Nếu thay công tơ, hãy nhập chỉ số theo quy định thay công tơ.",
      );
    if (m.meterReplaced && !m.meterReplacementReason?.trim())
      return this.fail("Nhập lý do thay công tơ.");
    const body: MeterReadingRequest = {
        ...m,
        propertyId: m.propertyId.trim(),
        roomId: m.roomId.trim(),
        meterReplacementReason: m.meterReplaced
          ? m.meterReplacementReason?.trim() || null
          : null,
        evidenceUrl: null,
    };
    const image = this.meterImage();
    const save = image
      ? this.api.createReadingWithImage(body, image).pipe(
          tap((event) => {
            if (event.type === HttpEventType.UploadProgress && event.total) {
              this.uploadProgress.set(Math.floor(event.loaded * 100 / event.total));
            }
          }),
          filter((event) => event.type === HttpEventType.Response),
          map((event) => {
            if (!event.body) throw new Error("Không nhận được chỉ số đã lưu.");
            return event.body;
          }),
          finalize(() => this.uploadProgress.set(null)),
        )
      : this.api.createReading(body);
    if (image) this.uploadProgress.set(0);
    this.run(
      save,
      (r) => {
        this.clearMeterImage();
        this.readings.update((rows) => [
          ...rows.filter(
            (x) =>
              x.roomId === r.roomId &&
              x.billingPeriod === r.billingPeriod &&
              x.id !== r.id,
          ),
          r,
        ]);
        this.queried.set(true);
        this.success.set("Đã lưu chỉ số.");
      },
    );
  }
  searchMeters() {
    if (
      !this.validId(this.meter.roomId) ||
      !PERIOD.test(this.meter.billingPeriod)
    )
      return this.fail("Nhập UUID phòng và kỳ hợp lệ.");
    this.readings.set([]);
    this.queried.set(false);
    this.run(
      this.api.readings(this.meter.roomId.trim(), this.meter.billingPeriod),
      (rows) => {
        this.readings.set(rows);
        this.queried.set(true);
      },
    );
  }
  addLine() {
    if (this.draft.lines.length < 100) this.draft.lines.push(newLine());
  }
  removeLine(i: number) {
    if (this.draft.lines.length > 1) this.draft.lines.splice(i, 1);
  }
  useReading(row: MeterReading) {
    if (this.busy() || row.consumption < 0) return;
    const d = this.draft;
    if (d.lines.some((l) => l.lineType === row.utilityType))
      return this.fail("Khoản điện/nước này đã có trong hóa đơn nháp.");
    if (
      (d.roomId && d.roomId !== row.roomId) ||
      (d.propertyId && d.propertyId !== row.propertyId) ||
      (d.lines.some(
        (l) => l.lineType === "ELECTRICITY" || l.lineType === "WATER",
      ) &&
        d.billingPeriod !== row.billingPeriod)
    )
      return this.fail("Hóa đơn đang nhập thuộc phòng hoặc khu trọ khác.");
    if (d.lines.length >= 100) return this.fail("Tối đa 100 khoản thu.");
    if (d.roomId !== row.roomId) {
      d.contractId = "";
      d.tenantUserId = "";
      this.tenantName = "";
    }
    d.propertyId = row.propertyId;
    d.roomId = row.roomId;
    d.billingPeriod = row.billingPeriod;
    d.lines.push({
      lineType: row.utilityType,
      description: this.labels[row.utilityType],
      quantity: row.consumption,
      unitPrice: 0,
    });
    this.selectTab("invoice");
    this.success.set(
      "Đã thêm lượng tiêu thụ; nhập đơn giá trước khi tạo hóa đơn.",
    );
  }
  previewTotal(): number | null {
    let total = 0n;
    for (const line of this.draft.lines) {
      if (
        !Number.isFinite(line.quantity) ||
        line.quantity < 0 ||
        !Number.isSafeInteger(line.unitPrice) ||
        line.unitPrice < 0
      )
        return null;
      const scaled = Math.round(line.quantity * 1000);
      if (
        !Number.isSafeInteger(scaled) ||
        Math.abs(line.quantity * 1000 - scaled) > 0.0001
      )
        return null;
      const product = BigInt(scaled) * BigInt(line.unitPrice);
      if (product % 1000n !== 0n) return null;
      total += product / 1000n;
      if (total > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    }
    return Number(total);
  }
  createInvoice() {
    const d = this.draft;
    if (this.isStaff() || this.busy() || this.hasActiveInvoiceForDraft() ||
        (d.replacesInvoiceId && this.replacementConflict())) return;
    if (
      ![d.propertyId, d.roomId, d.contractId, d.tenantUserId].every((s) =>
        this.validId(s),
      ) ||
      !PERIOD.test(d.billingPeriod)
    )
      return this.fail("Nhập đủ UUID và kỳ hóa đơn.");
    const lines = d.lines.map((l) => ({
      ...l,
      description: l.description.trim(),
    }));
    if (
      !lines.length ||
      lines.length > 100 ||
      lines.some(
        (l) =>
          !l.description ||
          l.description.length > 255 ||
          !Number.isFinite(l.quantity) ||
          l.quantity < 0 ||
          l.quantity >= 1e9 ||
          Math.abs(l.quantity * 1000 - Math.round(l.quantity * 1000)) >
            0.0001 ||
          !Number.isSafeInteger(l.unitPrice) ||
          l.unitPrice < 0 ||
          !Number.isSafeInteger(Math.round(l.quantity * l.unitPrice)) ||
          Math.abs(
            l.quantity * l.unitPrice - Math.round(l.quantity * l.unitPrice),
          ) > 0.0001,
      ) ||
      this.previewTotal() === null
    )
      return this.fail(
        "Kiểm tra khoản thu: số lượng tối đa 3 số lẻ, đơn giá và thành tiền là số nguyên VND không âm.",
      );
    this.confirmIssue = false;
    this.run(
      this.api.createInvoice({
        ...d,
        propertyId: d.propertyId.trim(),
        roomId: d.roomId.trim(),
        contractId: d.contractId.trim(),
        tenantUserId: d.tenantUserId.trim(),
        lines,
      }),
      (i) => {
        this.invoiceHistory.update(rows => [i, ...rows.filter(row =>
          row.id !== i.id && row.contractId === i.contractId && row.billingPeriod === i.billingPeriod)]);
        this.showInvoice(i);
        if (d.replacesInvoiceId) this.exitReplacement();
        this.success.set(d.replacesInvoiceId ? "Đã tạo bản nháp thay thế." : "Đã tạo hóa đơn nháp.");
      },
      d.replacesInvoiceId ? () => {
        this.replacementConflict.set(true);
        this.fail("Không thể tạo bản thay thế vì hóa đơn hoặc kỳ đã thay đổi. Hãy tra cứu lại lịch sử kỳ.");
      } : undefined,
    );
  }

  hasActiveInvoiceForDraft() {
    return this.invoiceHistory().some(row => row.contractId === this.draft.contractId &&
      row.billingPeriod === this.draft.billingPeriod && row.status !== "CANCELLED");
  }

  selectRentalContract(row: ContractSelection | null) {
    this.rentalPeriod.contractId = row?.contract.id ?? "";
    this.rentalPeriod.roomId = row?.room.id ?? "";
    this.rentalPeriod.propertyId = row?.room.propertyId ?? "";
    this.resetRentalContext();
  }

  resetRentalContext() {
    this.rentalContext.set(null);
    this.rentalInvoices.set([]);
    this.rentalReplacement.set(null);
    this.rentalFeeCodes = "";
  }

  loadRentalPeriod() {
    const key = { ...this.rentalPeriod };
    if (!key.contractId || !Number.isInteger(key.periodNumber) || key.periodNumber < 1 || key.periodNumber > 1200) return;
    this.resetRentalContext();
    this.run(this.api.rentalPeriod(key), ({ context, invoices }) => {
      this.rentalContext.set(context);
      this.rentalInvoices.set(invoices);
    });
  }

  createRentalDraft() {
    if (!this.rentalContext() || this.isStaff()) return;
    const replacesInvoiceId = this.rentalReplacement()?.id;
    const applicableFees = [...new Set(this.rentalFeeCodes.split(",").map(code => code.trim().toUpperCase()).filter(Boolean))];
    this.run(this.api.createRentalPeriodDraft({ ...this.rentalPeriod, replacesInvoiceId, applicableFees }), invoice => {
      this.rentalInvoices.update(rows => [invoice, ...rows]);
      this.rentalReplacement.set(null);
      this.showInvoice(invoice);
      this.success.set("Đã lập hóa đơn nháp theo kỳ thuê.");
    });
  }

  prepareReplacement(source: Invoice) {
    if (this.isStaff() || this.busy() || source.status !== "CANCELLED" || source.issueDate || source.paidAmount !== 0) return;
    if (source.rentalPeriodNumber) {
      const { contractId, roomId, propertyId, rentalPeriodNumber: periodNumber } = source;
      const key = { contractId, roomId, propertyId, periodNumber };
      this.run(this.api.rentalPeriod(key), ({ context, invoices }) => {
        if (this.replacementUnavailable(invoices, source.id)) {
          return this.fail("Kỳ đã có hóa đơn chưa hủy hoặc bản nháp này đã được thay thế.");
        }
        this.resetRentalContext();
        this.rentalPeriod = key;
        this.rentalContext.set(context);
        this.rentalInvoices.set(invoices);
        this.rentalReplacement.set(source);
      });
      return;
    }
    const billingPeriod = source.billingPeriod;
    if (!billingPeriod) return;
    this.run(this.api.list(source.contractId, billingPeriod), rows => {
      this.invoiceHistory.set(rows);
      if (this.replacementUnavailable(rows, source.id)) {
        return this.fail("Kỳ đã có hóa đơn chưa hủy hoặc bản nháp này đã được thay thế.");
      }
      this.tenantName = "";
      this.replacementConflict.set(false);
      this.draft = {
        propertyId: source.propertyId, roomId: source.roomId, contractId: source.contractId,
        tenantUserId: source.tenantUserId, billingPeriod, replacesInvoiceId: source.id,
        lines: source.lines.map(({ lineType, description, quantity, unitPrice }) =>
          ({ lineType, description, quantity, unitPrice })),
      };
    });
  }

  private replacementUnavailable(rows: Invoice[], sourceId: string) {
    return rows.some(row => row.status !== "CANCELLED" || row.replacesInvoiceId === sourceId)
      || !rows.some(row => row.id === sourceId);
  }

  exitReplacement() {
    this.draft = {
      propertyId: "", roomId: "", contractId: "", tenantUserId: "",
      billingPeriod: this.draft.billingPeriod, lines: [newLine()],
    };
    this.replacementConflict.set(false);
  }
  lookupInvoice(id: string = this.invoiceId) {
    if (!this.validId(id))
      return this.fail("Nhập UUID hóa đơn hợp lệ.");
    this.invoice.set(null);
    this.confirmIssue = false;
    this.run(this.api.invoice(id.trim()), (i) =>
      this.showInvoice(i),
    );
  }
  private showInvoice(i: Invoice) {
    this.rentalInvoices.update(rows => rows.map(row => row.id === i.id ? i : row));
    this.invoice.set(i);
    this.invoiceHistory.update(rows => {
      if (rows.some(row => row.id === i.id)) return rows.map(row => row.id === i.id ? i : row);
      return rows.some(row => row.contractId === i.contractId && row.billingPeriod === i.billingPeriod
        && row.rentalPeriodNumber === i.rentalPeriodNumber)
        ? [i, ...rows] : rows;
    });
    this.invoiceId = i.id;
    this.cancellationReason = "";
    this.confirmCancellation = false;
    this.confirmIssue = false;
  }
  cancelInvoice() {
    const invoice = this.invoice();
    const reason = this.cancellationReason.trim();
    if (this.isStaff() || !invoice || invoice.status !== "DRAFT" ||
        !this.confirmCancellation || !reason || reason.length > 500) return;
    this.run(this.api.cancel(invoice.id, reason), (result) => {
      this.showInvoice(result);
      this.success.set("Đã hủy hóa đơn nháp.");
      this.debtRefresh.update((n) => n + 1);
    });
  }

  issueInvoice() {
    const i = this.invoice();
    if (this.isStaff() || !i || i.status !== "DRAFT" || !this.confirmIssue) return;
    this.run(this.api.issue(i.id), (result) => {
      this.showInvoice(result);
      this.success.set("Đã phát hành hóa đơn.");
      this.debtRefresh.update((n) => n + 1);
    });
  }
}
