import {
  PricingLineType,
  PricingUnit,
  PricingItem,
  PricingUpdate,
} from './pricing.model';

export interface PricingDraftItem {
  chargeCode: string;
  lineType: PricingLineType;
  description: string;
  unitPrice: string;
}

export type ValidationResult =
  | { ok: true; value: PricingUpdate }
  | { ok: false; error: string };

export function validDate(value: string): boolean {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;

  const date = new Date(value + 'T00:00:00Z');

  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value;
}

export function validateRange(from: string, to: string): string | null {
  if (!validDate(from) || !validDate(to)) {
    return 'Vui lòng chọn ngày hợp lệ.';
  }

  if (from >= to) {
    return 'Ngày kết thúc phải sau ngày bắt đầu.';
  }

  return null;
}

export function unitFor(type: PricingLineType): PricingUnit {
  if (type === 'ELECTRICITY') return 'KWH';
  if (type === 'WATER') return 'M3';
  return 'ROOM_MONTH';
}

export function validatePricing(
  effectiveFrom: string,
  drafts: PricingDraftItem[],
): ValidationResult {
  const fail = (error: string): ValidationResult => ({
    ok: false, error,
  });

  if (!validDate(effectiveFrom) || !effectiveFrom.endsWith('-01')) {
    return fail('Ngày hiệu lực phải là ngày đầu tháng.');
  }

  if (!drafts.length || drafts.length > 100) {
    return fail('Bảng giá phải có từ 1 đến 100 khoản thu.');
  }

  const codes = new Set<string>();
  const items: PricingItem[] = [];

  for (const [index, draft] of drafts.entries()) {
    const code = draft.chargeCode.trim();
    const description = draft.description.trim();
    const price = draft.unitPrice.trim();
    const type = draft.lineType;
    const prefix = `Khoản thu ${index + 1}: `;

    if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(code)) {
      return fail(prefix + 'Mã khoản thu không hợp lệ.');
    }

    if (codes.has(code)) {
      return fail(prefix + 'Mã khoản thu bị trùng.');
    }

    if (!description || description.length > 255) {
      return fail(prefix + 'Tên khoản thu bắt buộc, tối đa 255 ký tự.');
    }

    const validType =
      (type === 'ELECTRICITY' && code === 'ELECTRICITY') ||
      (type === 'WATER' && code === 'WATER') ||
      ((type === 'SERVICE_FEE' || type === 'OTHER') &&
        !['ELECTRICITY', 'WATER', 'RENT'].includes(code));

    if (!validType) {
      return fail(prefix + 'Loại và mã khoản thu không phù hợp.');
    }

    if (!/^\d+$/.test(price)) {
      return fail(prefix + 'Đơn giá phải là số nguyên không âm.');
    }

    const amount = Number(price);

    if (!Number.isSafeInteger(amount) || amount < 0) {
      return fail(prefix + 'Đơn giá vượt giới hạn cho phép.');
    }

    codes.add(code);

    items.push({
      chargeCode: code,
      lineType: type,
      description,
      unit: unitFor(type),
      unitPrice: amount,
    });
  }

  return {
    ok: true,
    value: { effectiveFrom, items },
  };
}