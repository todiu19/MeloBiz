export type MemberRole = "owner" | "admin" | "manager" | "staff";

export interface CurrentUser {
  canManageCatalog?: boolean;
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: MemberRole;
  businessName: string;
  createdAt: string;
}

export interface CurrentUserResponse {
  success: boolean;
  data?: {
    user: CurrentUser;
  };
  code?: string;
  message?: string;
}

export interface AuthSessionItem {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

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

export interface AccountOverview {
  user: CurrentUser;
  business: BusinessProfile | null;
  locations: BusinessLocation[];
  licenses: AccountLicense[];
  subscriptions: AccountSubscription[];
}
