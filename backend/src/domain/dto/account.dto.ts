export interface UpdateProfileDto {
  name: string;
  phone?: string | null;
}

export interface UpdateBusinessDto {
  legalName: string;
  displayName: string;
  taxCode?: string | null;
  billingEmail?: string | null;
  phone?: string | null;
  addressLine?: string | null;
  city?: string | null;
}

export interface CreateLocationDto {
  name: string;
  addressLine: string;
  city: string;
  code?: string;
  industrySlug?: string;
}
