import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth/auth.service';
import { PropertyService } from '../properties/property.service';
import { PropertyItem } from '../properties/property.model';
import { PricingService } from './pricing.service';
import { PricingLineType, PricingPolicy, PricingUnit } from './pricing.model';
import { PricingDraftItem, unitFor, unitsFor, validDate, validatePricing, validateRange } from './pricing.validation';

function todayVN(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Ho_Chi_Minh', year:'numeric', month:'2-digit', day:'2-digit'}).formatToParts(new Date());
  return ['year','month','day'].map(k => parts.find(p => p.type === k)?.value).join('-');
}
function nextMonth(date: string): string {
  const year = Number(date.slice(0,4)), month = Number(date.slice(5,7));
  if (year === 9999 && month === 12) return '9999-12-31';
  return `${month === 12 ? year + 1 : year}-${String(month === 12 ? 1 : month + 1).padStart(2,'0')}-01`;
}
function nextDay(date: string): string {
  const value = new Date(date + 'T00:00:00Z');
  value.setUTCDate(value.getUTCDate() + 1);
  const result = value.toISOString().slice(0,10);
  return validDate(result) ? result : '';
}
function errorText(err: {status?: number}): string {
  switch (err?.status) {
    case 400: return 'Dữ liệu không hợp lệ. Kiểm tra ngày hiệu lực và các khoản thu.';
    case 401: return 'Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại.';
    case 403: return 'Bạn không có quyền thực hiện thao tác này.';
    case 404: return 'Không tìm thấy khu trọ hoặc API bảng giá.';
    case 409: return 'Ngày hiệu lực không hợp lệ hoặc đã có phiên bản mới. Hãy đóng form, tải lại và kiểm tra lịch sử trước khi lưu.';
    default: return 'Không thể kết nối hoặc xử lý yêu cầu. Vui lòng thử lại.';
  }
}
const blank = (): PricingDraftItem => ({chargeCode:'',lineType:'SERVICE_FEE',description:'',unit:'ROOM_MONTH',unitPrice:''});
const initialInternetWaste = (): PricingDraftItem => ({chargeCode:'INTERNET_WASTE',lineType:'SERVICE_FEE',description:'Internet và rác',unit:'PERSON_MONTH',unitPrice:'50000'});
const money = new Intl.NumberFormat('vi-VN');

@Component({selector:'app-pricing', standalone:true, imports:[FormsModule], templateUrl:'./pricing.component.html', styleUrl:'./pricing.component.css', changeDetection:ChangeDetectionStrategy.OnPush})
export class PricingComponent implements OnInit {
  private readonly api = inject(PricingService);
  private readonly propertiesApi = inject(PropertyService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  readonly isOwner = computed(() => this.auth.role() === 'OWNER');
  readonly properties = signal<PropertyItem[]>([]);
  readonly propertyId = signal('');
  readonly selectedProperty = computed(() => this.properties().find(p => p.id === this.propertyId()));
  readonly today = todayVN();
  readonly from = signal(this.today.slice(0,7) + '-01');
  readonly to = signal(nextMonth(this.today));
  readonly policies = signal<PricingPolicy[]>([]);
  readonly loaded = signal(false);
  readonly propertiesLoading = signal(false);
  readonly loading = signal(false);
  readonly preparing = signal(false);
  readonly saving = signal(false);
  readonly busy = computed(() => this.propertiesLoading() || this.loading() || this.preparing() || this.saving());
  readonly error = signal('');
  readonly notice = signal('');
  readonly editor = signal(false);
  readonly sourceVersion = signal<number | null>(null);
  readonly effectiveFrom = signal('');
  readonly latestStart = signal<string | null>(null);
  readonly changeReason = signal('');
  readonly draft = signal<PricingDraftItem[]>([]);
  readonly confirmed = signal(false);
  readonly formError = signal('');
  readonly lineTypes: PricingLineType[] = ['ELECTRICITY','WATER','SERVICE_FEE','OTHER'];
  readonly typeLabels: Record<PricingLineType,string> = {ELECTRICITY:'Điện',WATER:'Nước',SERVICE_FEE:'Phí dịch vụ',OTHER:'Khác'};
  readonly unitLabels: Record<PricingUnit,string> = {KWH:'kWh',M3:'m³',ROOM_MONTH:'Phòng/kỳ',PERSON_MONTH:'Người/kỳ'};

  ngOnInit(): void { this.loadProperties(); }
  loadProperties(): void {
    if (this.busy() || this.editor()) return;
    this.error.set(''); this.notice.set(''); this.properties.set([]); this.propertyId.set('');
    this.policies.set([]); this.loaded.set(false); this.propertiesLoading.set(true);
    this.propertiesApi.list().pipe(takeUntilDestroyed(this.destroyRef),finalize(() => this.propertiesLoading.set(false)))
      .subscribe({next: rows => {this.properties.set(rows);},error: err => this.error.set(errorText(err))});
  }
  selectProperty(id: string): void {
    if (this.busy() || this.editor()) return;
    this.propertyId.set(this.properties().some(p => p.id === id) ? id : '');
    this.notice.set(''); this.invalidate();
    if (this.propertyId()) this.load();
  }
  private invalidate(): void { this.loaded.set(false); this.policies.set([]); this.error.set(''); }
  changeRange(field: 'from' | 'to', value: string): void {
    if (this.busy() || this.editor()) return;
    (field === 'from' ? this.from : this.to).set(value); this.invalidate();
  }
  load(): void {
    if (this.busy() || this.editor() || !this.selectedProperty()) return;
    this.readHistory(this.propertyId());
  }
  private readHistory(id: string): void {
    this.invalidate();
    const message = validateRange(this.from(),this.to());
    if (message) { this.error.set(message); return; }
    this.loading.set(true);
    this.api.list(id,this.from(),this.to()).pipe(takeUntilDestroyed(this.destroyRef),finalize(() => this.loading.set(false)))
      .subscribe({next: result => {
        if (result.propertyId !== id) {this.error.set('Bảng giá trả về không đúng khu trọ.'); return;}
        this.policies.set(result.policies); this.loaded.set(true);
      },error: err => this.error.set(errorText(err))});
  }
  policyStatus(p: PricingPolicy): string {
    if (p.effectiveFrom > this.today) return 'Sắp áp dụng';
    if (p.effectiveTo && p.effectiveTo <= this.today) return 'Hết hiệu lực';
    return 'Đang hiệu lực';
  }
  // The UI uses Vietnamese dates; API requests keep ISO LocalDate values.
  displayDate(value: string): string {
    if (!validDate(value)) return value;
    const [year, month, day] = value.split('-');
    return `${day}/${month}/${year}`;
  }
  parseDateInput(value: string): string {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
    if (!match) return value;
    const iso = `${match[3]}-${match[2]}-${match[1]}`;
    // Keep invalid/incomplete input visible; existing validation rejects it.
    return validDate(iso) ? iso : value;
  }
  // Preserve ISO dates in the model, Vietnamese dates in the visible input.
  onDateTyping(field: 'from' | 'to' | 'effective', event: Event): void {
    const input = event.target as HTMLInputElement;
    const raw = input.value;
    const digits = raw.replace(/\D/g, '').slice(0, 8);
    const cursor = input.selectionStart ?? raw.length;
    const atEnd = cursor === raw.length;
    const before = raw.slice(0, cursor).replace(/\D/g, '').length;
    const deleting = (event as InputEvent).inputType?.startsWith('delete') ?? false;
    let text = digits.slice(0, 2);
    if (digits.length > 2) text += '/' + digits.slice(2, 4);
    if (digits.length > 4) text += '/' + digits.slice(4);
    if (!deleting && atEnd && (digits.length === 2 || digits.length === 4)) text += '/';
    if (text !== raw) {
      input.value = text;
      let caret = text.length;
      if (!atEnd) {
        caret = 0;
        let seen = 0;
        while (caret < text.length && seen < before) {
          if (/\d/.test(text[caret])) seen++;
          caret++;
        }
        if (text[caret] === '/') caret++;
      }
      input.setSelectionRange(caret, caret);
    }
    const value = this.parseDateInput(text);
    if (field === 'effective') this.setEffectiveFrom(value);
    else this.changeRange(field, value);
  }
  nativeDate(value: string): string { return validDate(value) ? value : ''; }
  openDatePicker(picker: HTMLInputElement): void {
    if (picker.disabled) return;
    try {
      if (typeof picker.showPicker === 'function') {
        picker.showPicker();
        return;
      }
    } catch { /* Older/restricted browsers use the visible native control. */ }
    picker.classList.add('date-native-fallback');
    picker.focus();
  }
  applyPickedDate(field: 'from' | 'to' | 'effective', picker: HTMLInputElement): void {
    picker.classList.remove('date-native-fallback');
    const value = picker.value;
    if (!validDate(value)) return;
    if (field === 'effective') this.setEffectiveFrom(value);
    else this.changeRange(field, value);
  }
  formatPrice(value: number): string {
    return Number.isSafeInteger(value) && value >= 0 ? money.format(value) + ' đ' : 'Ngoài giới hạn hiển thị an toàn';
  }
  draftUnit(type: PricingLineType): string { return this.unitLabels[unitFor(type)]; }
  draftUnits(type: PricingLineType): PricingUnit[] { return unitsFor(type); }
  setUnit(index: number, unit: PricingUnit): void {
    if (!this.editor() || this.saving()) return;
    this.draft.update(rows => rows.map((r,i) => i === index && unitsFor(r.lineType).includes(unit) ? {...r,unit} : r));
    this.confirmed.set(false); this.formError.set('');
  }
  setChangeReason(value: string): void {
    if (!this.editor() || this.saving()) return;
    this.changeReason.set(value); this.confirmed.set(false); this.formError.set('');
  }
  startNew(): void {
    if (!this.isOwner() || !this.selectedProperty() || this.busy() || this.editor()) return;
    const id = this.propertyId();
    this.error.set(''); this.notice.set(''); this.formError.set(''); this.preparing.set(true);
    // Always read the complete history; the selected display range may omit a scheduled version.
    this.api.list(id,'1000-01-01','9999-12-31').pipe(takeUntilDestroyed(this.destroyRef),finalize(() => this.preparing.set(false)))
      .subscribe({next: result => {
        if (!this.isOwner() || result.propertyId !== id) {this.error.set('Không thể xác minh khu trọ hoặc quyền cập nhật.'); return;}
        const latest = [...result.policies].sort((a,b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b.version-a.version)[0];
        if (latest?.items.some(i => !Number.isSafeInteger(i.unitPrice) || i.unitPrice < 0)) {
          this.error.set('Bảng giá mới nhất có đơn giá ngoài giới hạn số nguyên an toàn. Không thể sao chép.'); return;
        }
        const next = nextMonth(this.today);
        const earliest = latest ? nextDay(latest.effectiveFrom) : this.today.slice(0,7)+'-01';
        this.sourceVersion.set(latest?.version ?? null);
        this.latestStart.set(latest?.effectiveFrom ?? null);
        this.changeReason.set('');
        this.effectiveFrom.set(latest ? (earliest ? (earliest > next ? earliest : next) : '') : earliest);
        this.draft.set(latest ? latest.items.map(i => ({chargeCode:i.chargeCode,lineType:i.lineType,description:i.description,unit:i.unit,unitPrice:String(i.unitPrice)})) : [blank(), initialInternetWaste()]);
        this.confirmed.set(false); this.editor.set(true);
      },error: err => this.error.set(errorText(err))});
  }
  setEffectiveFrom(value: string): void { if (!this.saving()) {this.effectiveFrom.set(value); this.confirmed.set(false); this.formError.set('');} }
  editItem(index: number, field: 'chargeCode'|'description'|'unitPrice', value: string): void {
    if (!this.editor() || this.saving()) return;
    this.draft.update(rows => rows.map((r,i) => {
      if (i !== index) return r;
      if (field === 'chargeCode' && value.trim() === 'INTERNET_WASTE') return {...r,chargeCode:value,lineType:'SERVICE_FEE',unit:'PERSON_MONTH'};
      if (field === 'chargeCode' && value.trim() === 'PARKING') return {...r,chargeCode:value,unitPrice:'0'};
      return {...r,[field]:value};
    })); this.confirmed.set(false); this.formError.set('');
  }
  setType(index: number, type: PricingLineType): void {
    if (!this.editor() || this.saving() || !this.lineTypes.includes(type)) return;
    this.draft.update(rows => rows.map((r,i) => i !== index ? r : {...r,lineType:type,unit:unitsFor(type).includes(r.unit) ? r.unit : unitFor(type),chargeCode:type === 'ELECTRICITY' || type === 'WATER' ? type : ['ELECTRICITY','WATER','RENT'].includes(r.chargeCode) ? '' : r.chargeCode}));
    this.confirmed.set(false); this.formError.set('');
  }
  addItem(): void { if (this.editor() && !this.saving() && this.draft().length < 100) {this.draft.update(r => [...r,blank()]); this.confirmed.set(false);} }
  removeItem(index: number): void { if (this.editor() && !this.saving() && this.draft().length > 1) {this.draft.update(r => r.filter((_,i) => i !== index)); this.confirmed.set(false);} }
  closeEditor(): void { if (!this.saving()) {this.editor.set(false); this.draft.set([]); this.changeReason.set(''); this.latestStart.set(null); this.confirmed.set(false); this.formError.set('');} }
  publish(): void {
    if (!this.isOwner() || !this.editor() || this.busy() || !this.selectedProperty()) return;
    const result = validatePricing(this.effectiveFrom(),this.draft(),{latestStart:this.latestStart(),today:todayVN(),changeReason:this.changeReason()});
    if (!result.ok) {this.formError.set(result.error); return;}
    if (!this.confirmed()) {this.formError.set('Hãy xác nhận toàn bộ khoản thu trước khi lưu.'); return;}
    const id = this.propertyId();
    this.saving.set(true); this.formError.set('');
    this.api.publish(id,result.value).pipe(takeUntilDestroyed(this.destroyRef),finalize(() => this.saving.set(false)))
      .subscribe({next: policy => {
        this.editor.set(false); this.confirmed.set(false); this.draft.set([]); this.changeReason.set(''); this.latestStart.set(null);
        this.notice.set(`Đã lưu phiên bản V${policy.version}.`);
        this.from.set(policy.effectiveFrom); this.to.set(nextMonth(policy.effectiveFrom));
        this.readHistory(id);
      },error: err => this.formError.set(errorText(err))});
  }
}
