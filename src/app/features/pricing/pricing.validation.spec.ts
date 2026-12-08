import { describe, expect, it } from 'vitest';
import {
  PricingDraftItem,
  validatePricing,
  validateRange,
  validDate,
  unitFor,
} from './pricing.validation';

const electricity: PricingDraftItem = {
  chargeCode: 'ELECTRICITY',
  lineType: 'ELECTRICITY',
  description: 'Electricity',
  unit: 'KWH',
  unitPrice: '3500',
};

const parking: PricingDraftItem = {
  chargeCode: 'PARKING',
  lineType: 'SERVICE_FEE',
  description: 'Parking',
  unit: 'ROOM_MONTH',
  unitPrice: '0',
};

const start = '2027-01-01';

describe('Pricing validation', () => {
  it('accepts valid leap dates and rejects invalid dates', () => {
    expect(validDate('2028-02-29')).toBe(true);
    expect(validDate('2027-02-29')).toBe(false);
    expect(validDate('invalid')).toBe(false);
  });

  it('requires a non-empty half-open date range', () => {
    expect(validateRange(start, '2027-02-01')).toBeNull();
    expect(validateRange(start, start)).not.toBeNull();
    expect(validateRange(start, '2026-12-01')).not.toBeNull();
  });

  it('accepts valid mid-month effective dates', () => {
    expect(validatePricing('2027-01-15', [electricity]).ok).toBe(true);
  });

  it('accepts explicit zero prices', () => {
    const result = validatePricing(start, [electricity, parking]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.items[1].unitPrice).toBe(0);
    }
  });

  it.each(['', ' ', '-1', '1.5', '1e5', '9007199254740992'])(
    'rejects invalid or unsafe price %s',
    unitPrice => {
      expect(validatePricing(start, [
        {...electricity, unitPrice},
      ]).ok).toBe(false);
    },
  );

  it('rejects duplicate codes', () => {
    expect(validatePricing(start, [parking, parking]).ok).toBe(false);
  });

  it('rejects reserved RENT code', () => {
    expect(validatePricing(start, [
      {...parking, chargeCode: 'RENT'},
    ]).ok).toBe(false);
  });

  it('rejects incompatible type and code', () => {
    expect(validatePricing(start, [
      {...electricity, lineType: 'WATER'},
    ]).ok).toBe(false);
  });

  it('rejects invalid codes and missing descriptions', () => {
    expect(validatePricing(start, [
      {...parking, chargeCode: 'invalid code'},
    ]).ok).toBe(false);

    expect(validatePricing(start, [
      {...parking, description: ' '},
    ]).ok).toBe(false);
  });

  it('requires between one and one hundred charges', () => {
    expect(validatePricing(start, []).ok).toBe(false);

    expect(validatePricing(start,
      Array.from({length: 101}, (_, i) => ({
        ...parking, chargeCode: 'FEE_' + i,
      })),
    ).ok).toBe(false);
  });

  it('maps each line type to its correct unit', () => {
    expect(unitFor('ELECTRICITY')).toBe('KWH');
    expect(unitFor('WATER')).toBe('M3');
    expect(unitFor('SERVICE_FEE')).toBe('ROOM_MONTH');
    expect(unitFor('OTHER')).toBe('ROOM_MONTH');
  });

  it('retains person-based units in the write payload', () => {
    const fee: PricingDraftItem = {...parking, chargeCode:'INTERNET_WASTE',unit:'PERSON_MONTH',unitPrice:'65000'};
    const result = validatePricing(start, [fee]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.items[0].unit).toBe('PERSON_MONTH');
  });
  it.each(['INTERNET','WASTE'])('rejects separate legacy fee %s in a new version', code => {
    expect(validatePricing(start,[{...parking,chargeCode:code}]).ok).toBe(false);
  });
  it('rejects wrong combined fee unit and nonzero parking', () => {
    expect(validatePricing(start,[{...parking,chargeCode:'INTERNET_WASTE'}]).ok).toBe(false);
    expect(validatePricing(start,[{...parking,unitPrice:'1'}]).ok).toBe(false);
  });
  it('reserves room for the default charge on initial setup', () => {
    const rows = Array.from({length:100}, (_,i) => ({...parking,chargeCode:'FEE_'+i}));
    expect(validatePricing(start,rows,{latestStart:null,today:'2026-12-08',changeReason:''}).ok).toBe(false);
  });
  it('requires reason and future date after the latest version', () => {
    const context = {latestStart:'2027-01-01',today:'2027-01-10',changeReason:'  '};
    expect(validatePricing('2027-01-15',[electricity],context).ok).toBe(false);
    context.changeReason='  New price  ';
    expect(validatePricing('2027-01-10',[electricity],context).ok).toBe(false);
    expect(validatePricing('2027-01-01',[electricity],{...context,today:'2026-12-01'}).ok).toBe(false);
    const result=validatePricing('2027-01-15',[electricity],context);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.changeReason).toBe('New price');
    expect(validatePricing('2027-01-15',[electricity],{...context,changeReason:'x'.repeat(501)}).ok).toBe(false);
  });
  it('preserves normalized payload without changing draft data', () => {
    const draft = {...parking, description: ' Parking '};
    const result = validatePricing(start, [draft]);

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.value.items[0]).toEqual({
        chargeCode: 'PARKING',
        lineType: 'SERVICE_FEE',
        description: 'Parking',
        unit: 'ROOM_MONTH',
        unitPrice: 0,
      });
    }

    expect(draft.description).toBe(' Parking ');
  });
});