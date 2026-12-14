export type PricingLineType =
  'ELECTRICITY' | 'WATER' | 'SERVICE_FEE' | 'OTHER';

export type PricingUnit = 'KWH' | 'M3' | 'ROOM_MONTH' | 'PERSON_MONTH';

export interface PricingItem {
  chargeCode: string;
  lineType: PricingLineType;
  description: string;
  unit: PricingUnit;
  unitPrice: number;
}

export interface PricingPolicy {
  policyId: string;
  version: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  changeReason: string | null;
  items: PricingItem[];
}

export interface PricingResponse {
  propertyId: string;
  currency: 'VND';
  policies: PricingPolicy[];
}

export interface PricingUpdate {
  effectiveFrom: string;
  changeReason?: string;
  items: PricingItem[];
}