export const BILLING_PLAN_KINDS = ["STANDARD", "CUSTOM"] as const;
export type BillingPlanKind = (typeof BILLING_PLAN_KINDS)[number];

export const BILLING_PERIODS = ["MONTHLY", "YEARLY"] as const;
export type BillingPeriod = (typeof BILLING_PERIODS)[number];

export const BILLING_PRICE_KINDS = ["REGULAR", "PROMOTIONAL"] as const;
export type BillingPriceKind = (typeof BILLING_PRICE_KINDS)[number];

export interface BillingPlan {
  id: string;
  planCode: string;
  displayName: string;
  description: string | null;
  planKind: BillingPlanKind;
  sortOrder: number;
  isActive: boolean;
  isPublicForNewSubscription: boolean;
  marketingBadge: string | null;
  marketingDrive: string | null;
  marketingDescription: string | null;
  marketingFeatures: string[];
  createdAt: string;
  updatedAt: string;
}

export interface BillingPlanTier {
  id: string;
  billingPlanId: string;
  tierCode: string;
  displayName: string;
  seatMin: number;
  seatMax: number | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BillingPlanPrice {
  id: string;
  billingPlanTierId: string;
  amount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind: BillingPriceKind;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdAt: string;
}

export interface BillingPlanTierWithPrices extends BillingPlanTier {
  prices: BillingPlanPrice[];
}

export interface BillingPlanCatalogEntry extends BillingPlan {
  tiers: BillingPlanTierWithPrices[];
}

export interface ListCommercialCatalogQuery {
  at?: string;
  activeOnly?: boolean;
}

export interface CreateBillingPlanInput {
  planCode: string;
  displayName: string;
  description?: string | null;
  marketingBadge?: string | null;
  marketingDrive?: string | null;
  marketingDescription?: string | null;
  marketingFeatures?: string[] | null;
  planKind?: BillingPlanKind;
  sortOrder?: number;
  isActive?: boolean;
  adminRequestKey: string;
}

export interface UpdateBillingPlanInput {
  displayName?: string;
  description?: string | null;
  marketingBadge?: string | null;
  marketingDrive?: string | null;
  marketingDescription?: string | null;
  marketingFeatures?: string[] | null;
  sortOrder?: number;
  isActive?: boolean;
  isPublicForNewSubscription?: boolean;
  adminRequestKey: string;
}

export interface CreateBillingPlanTierInput {
  tierCode: string;
  displayName: string;
  seatMin: number;
  seatMax?: number | null;
  sortOrder?: number;
  isActive?: boolean;
  adminRequestKey: string;
}

export interface UpdateBillingPlanTierInput {
  displayName?: string;
  seatMin?: number;
  seatMax?: number | null;
  sortOrder?: number;
  isActive?: boolean;
  adminRequestKey: string;
}

export interface PublishBillingCatalogPriceInput {
  amount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind?: BillingPriceKind;
  effectiveFrom: string;
  effectiveTo?: string | null;
  adminRequestKey: string;
}