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
import { RouterLink } from "@angular/router";
import { Observable, filter, finalize, map, tap } from "rxjs";
import { formatVnd } from "../../shared/vnd-money.directive";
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

@Component({
  selector: "app-billing",
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,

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
  styleUrls: ["./billing.component.css", "./finance-navigation.css"],
})
export class BillingComponent {
  private readonly auth = inject(AuthService, { optional: true });
  readonly isStaff = () => this.auth?.role() === "STAFF";
  readonly currentRole = () => this.auth?.role() === "OWNER" || this.auth?.role() === "STAFF"
    ? this.auth.role() as "OWNER" | "STAFF" : null;
  readonly currentActorId = () => this.auth?.userId?.() ?? null;
  readonly roomInvoices = signal<Invoice[]>([]);
  readonly invoiceHistory = signal<Invoice[]>([]);

  findRoomInvoices() {
    this.invoice.set(null);
    this.roomInvoices.set([]);
    this.run(this.api.listByRoom(this.historicalFilter.roomId, this.historicalFilter.billingPeriod), (rows) => {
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
  historicalFilter = {
    propertyId: "",
    roomId: "",
    contractId: "",
    billingPeriod: currentMonth(),
  };
  readonly money = formatVnd;
  selectRoom(s: RoomSelection) {
    this.roomInvoices.set([]);
    this.invoiceHistory.set([]);
    this.clearMeterImage();
    this.meter.propertyId = s.propertyId;
    this.meter.roomId = s.roomId;
    this.readings.set([]);
    this.queried.set(false);
    this.historicalFilter.propertyId = s.propertyId;
    this.historicalFilter.roomId = s.roomId;
    this.historicalFilter.contractId = "";
    this.invoice.set(null);
  }
  selectContract(row: ContractSelection | null) {
    this.invoiceHistory.set([]);
    this.historicalFilter.contractId = "";
    if (!row) return;
    this.historicalFilter.propertyId = row.room.propertyId;
    this.historicalFilter.roomId = row.room.id;
    this.historicalFilter.contractId = row.contract.id;
    this.invoice.set(null);
  }
  findInvoices() {
    if (!this.historicalFilter.contractId)
      return this.fail("Chọn hợp đồng trước khi tra cứu.");
    this.invoice.set(null);
    this.run(
      this.api.list(this.historicalFilter.contractId, this.historicalFilter.billingPeriod),
      (rows) => {
        this.invoiceHistory.set(rows);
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
            APPLICABLE_FEES_UNSPECIFIED: "OWNER cần xác nhận phí áp dụng trong hợp đồng Rental.",
            INVALID_APPLICABLE_FEES_CONTEXT: "Dữ liệu phí áp dụng từ Rental không hợp lệ.",
            INVALID_RENTAL_BILLING_CONTEXT: "Dữ liệu kỳ thuê từ Rental không hợp lệ.",
            APPLICABLE_FEES_MISMATCH: "Danh sách phí không khớp hợp đồng. Hãy tra cứu lại kỳ thuê.",
            PROPERTY_PRICING_INVALID: "Bảng giá Property không hợp lệ hoặc thiếu đơn giá.",
            PROPERTY_PRICING_COVERAGE_REQUIRED: "Thiếu bảng giá áp dụng tại ngày đầu kỳ thuê.",
            APPLICABLE_FEE_PRICE_MISSING: "Thiếu đơn giá phí áp dụng tại ngày đầu kỳ thuê.",
            LEGACY_INVOICE_CREATION_DISABLED: "Hãy lập hóa đơn theo kỳ thuê.",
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
      return this.fail("Chọn khu trọ, phòng, kỳ ghi và nhập chỉ số nguyên không âm.");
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
      return this.fail("Chọn phòng và kỳ ghi chỉ số hợp lệ.");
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

  rentalFeeError(): string {
    const context = this.rentalContext();
    if (context?.applicableFeesStatus === "UNSPECIFIED" && context.applicableFees === null
        && context.applicableFeesVersion === 0 && context.applicableFeesFingerprint === null) {
      return "OWNER cần xác nhận phí áp dụng trong hợp đồng Rental.";
    }
    if (context?.applicableFeesStatus !== "CONFIRMED" || !Array.isArray(context.applicableFees)
        || !Number.isSafeInteger(context.applicableFeesVersion) || context.applicableFeesVersion < 1
        || !/^[a-f0-9]{64}$/.test(context.applicableFeesFingerprint ?? "")
        || context.applicableFees.length > 100
        || new Set(context.applicableFees).size !== context.applicableFees.length
        || context.applicableFees.some(code => typeof code !== "string" || !/^[A-Z][A-Z0-9_]{0,63}$/.test(code))) {
      return "Dữ liệu phí áp dụng từ Rental không hợp lệ.";
    }
    return "";
  }

  createRentalDraft() {
    if (this.isStaff() || this.busy()) return;
    const error = this.rentalFeeError();
    if (error) return this.fail(error);
    const replacesInvoiceId = this.rentalReplacement()?.id;

    this.run(this.api.createRentalPeriodDraft({ ...this.rentalPeriod, replacesInvoiceId }), invoice => {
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
    this.fail("Hóa đơn cũ chỉ được tra cứu. Hãy lập hóa đơn theo kỳ thuê.");
  }

  private replacementUnavailable(rows: Invoice[], sourceId: string) {
    return rows.some(row => row.status !== "CANCELLED" || row.replacesInvoiceId === sourceId)
      || !rows.some(row => row.id === sourceId);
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
    if (!i.rentalPeriodNumber) return this.fail("Hãy lập hóa đơn theo kỳ thuê.");
    this.run(this.api.issue(i.id), (result) => {
      this.showInvoice(result);
      this.success.set("Đã phát hành hóa đơn.");
      this.debtRefresh.update((n) => n + 1);
    });
  }
}
