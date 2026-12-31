export interface BusinessProfile {
  id: string;
  legalName: string;
  displayName: string;
  taxCode: string | null;
  billingEmail: string | null;
  phone: string | null;
  addressLine: string | null;
  city: string | null;
  status: string;
}

export interface BusinessLocation {
  id: string;
  code: string;
  name: string;
  addressLine: string;
  city: string;
  industryName: string | null;
  industrySlug: string | null;
  status: string;
  createdAt: string;
}

export interface AccountLicense {
  code: string;
  locationId: string;
  locationName: string;
  scope: string;
  status: "active" | "expired" | "revoked";
  validFrom: string;
  validUntil: string;
}

export interface AccountSubscription {
  planName: string;
  price: number;
  currency: string;
  billingInterval: "month" | "year";
  status: string;
  trialEndsAt: string | null;
  currentPeriodEndsAt: string;
  locationName: string;
}
