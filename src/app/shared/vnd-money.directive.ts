import { Directive, ElementRef, forwardRef, HostListener } from "@angular/core";
import {
  AbstractControl,
  ControlValueAccessor,
  NG_VALIDATORS,
  NG_VALUE_ACCESSOR,
  ValidationErrors,
  Validator,
} from "@angular/forms";

/** VND is integer money. Dots are thousands separators, never decimal points. */
export function parseVnd(raw: string): number | null {
  const value = raw.trim();
  if (!value) return null;
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(value)) return NaN;
  const amount = Number(value.replace(/\./g, ""));
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : NaN;
}
export const formatVnd = (n: number | bigint) =>
  new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(n);
@Directive({
  selector: "input[vndMoney]",
  standalone: true,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => VndMoneyDirective),
      multi: true,
    },
    {
      provide: NG_VALIDATORS,
      useExisting: forwardRef(() => VndMoneyDirective),
      multi: true,
    },
  ],
})
export class VndMoneyDirective implements ControlValueAccessor, Validator {
  constructor(private readonly el: ElementRef<HTMLInputElement>) {}
  private change: (value: number | null) => void = () => {};
  private touched = () => {};
  writeValue(n: number | null) {
    this.el.nativeElement.value =
      n == null ? "" : Number.isSafeInteger(n) && n >= 0 ? formatVnd(n) : "";
  }
  registerOnChange(fn: (value: number | null) => void) {
    this.change = fn;
  }
  registerOnTouched(fn: () => void) {
    this.touched = fn;
  }
  setDisabledState(disabled: boolean) {
    this.el.nativeElement.disabled = disabled;
  }
  validate(c: AbstractControl): ValidationErrors | null {
    return c.value == null || (Number.isSafeInteger(c.value) && c.value >= 0)
      ? null
      : { vndMoney: true };
  }
  @HostListener("input") input() {
    this.change(parseVnd(this.el.nativeElement.value));
  }
  @HostListener("blur") blur() {
    const n = parseVnd(this.el.nativeElement.value);
    if (n != null && Number.isFinite(n))
      this.el.nativeElement.value = formatVnd(n);
    this.touched();
  }
}
