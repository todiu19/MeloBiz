import { query } from "../config/database.js";
import type {
  AccountLicense,
  AccountSubscription,
  BusinessLocation,
  BusinessProfile,
} from "../domain/model/account.js";
import type {
  CreateLocationDto,
  UpdateBusinessDto,
  UpdateProfileDto,
} from "../domain/dto/account.dto.js";
import type { DatabaseError } from "pg";

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
  }
}

interface BusinessRow {
  id: string;
  legal_name: string;
  display_name: string;
  tax_code: string | null;
  billing_email: string | null;
  phone: string | null;
  address_line: string | null;
  city: string | null;
  status: string;
}

interface LocationRow {
  id: string;
  code: string;
  name: string;
  address_line: string;
  city: string;
  industry_name: string | null;
  industry_slug: string | null;
  status: string;
  created_at: Date;
}

interface LicenseRow {
  code: string;
  location_id: string;
  location_name: string;
  scope: string;
  effective_status: AccountLicense["status"];
  valid_from: string;
  valid_until: string;
}

interface SubscriptionRow {
  plan_name: string;
  price: string;
  currency: string;
  billing_interval: "month" | "year";
  status: string;
  trial_ends_at: Date | null;
  current_period_ends_at: Date;
  location_name: string;
}

function fromBusinessRow(row: BusinessRow): BusinessProfile {
  return {
    id: row.id,
    legalName: row.legal_name,
    displayName: row.display_name,
    taxCode: row.tax_code,
    billingEmail: row.billing_email,
    phone: row.phone,
    addressLine: row.address_line,
    city: row.city,
    status: row.status,
  };
}

function fromLocationRow(row: LocationRow): BusinessLocation {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    addressLine: row.address_line,
    city: row.city,
    industryName: row.industry_name,
    industrySlug: row.industry_slug,
    status: row.status,
    createdAt: row.created_at.toISOString(),
  };
}

export async function updateUserProfile(
  userId: string,
  input: UpdateProfileDto,
): Promise<void> {
  await query(
    `
      UPDATE app_users
      SET full_name = $2, phone = $3
      WHERE id = $1
    `,
    [userId, input.name.trim(), input.phone ? input.phone.trim() : null],
  );
}

export async function findBusinessById(
  businessId: string,
): Promise<BusinessProfile | undefined> {
  const result = await query<BusinessRow>(
    `
      SELECT id, legal_name, display_name, tax_code, billing_email, phone, address_line, city, status
      FROM businesses
      WHERE id = $1
      LIMIT 1
    `,
    [businessId],
  );
  return result.rows[0] ? fromBusinessRow(result.rows[0]) : undefined;
}

export async function updateBusiness(
  businessId: string,
  input: UpdateBusinessDto,
): Promise<BusinessProfile | undefined> {
  try {
    const result = await query<BusinessRow>(
      `
        UPDATE businesses
        SET
          legal_name = $2,
          display_name = $3,
          tax_code = $4,
          billing_email = $5,
          phone = $6,
          address_line = $7,
          city = $8
        WHERE id = $1
        RETURNING id, legal_name, display_name, tax_code, billing_email, phone, address_line, city, status
      `,
      [
        businessId,
        input.legalName.trim(),
        input.displayName.trim(),
        input.taxCode ? input.taxCode.trim() : null,
        input.billingEmail ? input.billingEmail.trim().toLowerCase() : null,
        input.phone ? input.phone.trim() : null,
        input.addressLine ? input.addressLine.trim() : null,
        input.city ? input.city.trim() : null,
      ],
    );
    return result.rows[0] ? fromBusinessRow(result.rows[0]) : undefined;
  } catch (error) {
    if ((error as DatabaseError).code === "23505") {
      throw new ConflictError("Mã số thuế này đã thuộc một doanh nghiệp khác.");
    }
    throw error;
  }
}

export async function listBusinessLocations(
  businessId: string,
): Promise<BusinessLocation[]> {
  const result = await query<LocationRow>(
    `
      SELECT
        l.id,
        l.code,
        l.name,
        l.address_line,
        l.city,
        i.name AS industry_name,
        i.slug AS industry_slug,
        l.status,
        l.created_at
      FROM locations l
      LEFT JOIN industries i ON i.id = l.industry_id
      WHERE l.business_id = $1
      ORDER BY l.created_at ASC
    `,
    [businessId],
  );
  return result.rows.map(fromLocationRow);
}

export async function createBusinessLocation(
  businessId: string,
  input: CreateLocationDto,
): Promise<BusinessLocation> {
  const generatedCode = (
    input.code ||
    `LOC-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`
  )
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "-")
    .slice(0, 40);

  try {
    const result = await query<LocationRow>(
      `
        INSERT INTO locations (
          business_id,
          industry_id,
          code,
          name,
          address_line,
          city
        )
        VALUES (
          $1,
          (SELECT id FROM industries WHERE slug = lower($2) LIMIT 1),
          $3,
          $4,
          $5,
          $6
        )
        RETURNING
          id,
          code,
          name,
          address_line,
          city,
          NULL::text AS industry_name,
          NULL::text AS industry_slug,
          status,
          created_at
      `,
      [
        businessId,
        input.industrySlug ?? "",
        generatedCode,
        input.name.trim(),
        input.addressLine.trim(),
        input.city.trim(),
      ],
    );
    const created = result.rows[0];
    if (!created) throw new Error("Không thể tạo điểm phát.");
    return fromLocationRow(created);
  } catch (error) {
    if ((error as DatabaseError).code === "23505") {
      throw new ConflictError("Mã điểm phát này đã tồn tại trong doanh nghiệp.");
    }
    throw error;
  }
}

export async function listBusinessLicenses(
  businessId: string,
): Promise<AccountLicense[]> {
  const result = await query<LicenseRow>(
    `
      SELECT
        ml.code,
        ml.location_id,
        l.name AS location_name,
        ml.scope,
        CASE
          WHEN ml.status = 'revoked' THEN 'revoked'
          WHEN ml.valid_until < current_date THEN 'expired'
          ELSE ml.status::text
        END AS effective_status,
        ml.valid_from::text,
        ml.valid_until::text
      FROM music_licenses ml
      JOIN locations l ON l.id = ml.location_id
      WHERE ml.business_id = $1
      ORDER BY ml.valid_until DESC
    `,
    [businessId],
  );
  return result.rows.map((row) => ({
    code: row.code,
    locationId: row.location_id,
    locationName: row.location_name,
    scope: row.scope,
    status: row.effective_status,
    validFrom: row.valid_from,
    validUntil: row.valid_until,
  }));
}

export async function listBusinessSubscriptions(
  businessId: string,
): Promise<AccountSubscription[]> {
  const result = await query<SubscriptionRow>(
    `
      SELECT
        p.name AS plan_name,
        p.price,
        p.currency,
        p.billing_interval,
        s.status,
        s.trial_ends_at,
        s.current_period_ends_at,
        l.name AS location_name
      FROM subscriptions s
      JOIN locations l ON l.id = s.location_id
      JOIN plans p ON p.id = s.plan_id
      WHERE l.business_id = $1
        AND s.status IN ('trialing', 'active', 'past_due')
      ORDER BY s.current_period_ends_at DESC
    `,
    [businessId],
  );
  return result.rows.map((row) => ({
    planName: row.plan_name,
    price: Number(row.price),
    currency: row.currency,
    billingInterval: row.billing_interval,
    status: row.status,
    trialEndsAt: row.trial_ends_at ? row.trial_ends_at.toISOString() : null,
    currentPeriodEndsAt: row.current_period_ends_at.toISOString(),
    locationName: row.location_name,
  }));
}
