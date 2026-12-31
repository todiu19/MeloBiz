import { EMAIL_PATTERN } from "../constants/auth.constants.js";
import type {
  CreateLocationDto,
  UpdateBusinessDto,
  UpdateProfileDto,
} from "../domain/dto/account.dto.js";

function asObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function optionalString(value: unknown, maxLength: number): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

export function validateUpdateProfile(body: unknown): UpdateProfileDto | undefined {
  const value = asObject(body);
  if (typeof value.name !== "string" || !value.name.trim()) return undefined;
  if (value.name.trim().length > 120) return undefined;
  const phone = optionalString(value.phone, 30);
  if (phone && !/^[0-9+\-.\s()]{6,30}$/.test(phone)) return undefined;
  return { name: value.name.trim(), phone };
}

export function validateUpdateBusiness(
  body: unknown,
): UpdateBusinessDto | undefined {
  const value = asObject(body);
  if (
    typeof value.legalName !== "string" ||
    !value.legalName.trim() ||
    typeof value.displayName !== "string" ||
    !value.displayName.trim()
  ) {
    return undefined;
  }
  const billingEmail = optionalString(value.billingEmail, 160);
  if (billingEmail && !EMAIL_PATTERN.test(billingEmail)) return undefined;

  const taxCode = optionalString(value.taxCode, 20);
  if (taxCode && !/^[0-9A-Za-z-]{8,20}$/.test(taxCode)) return undefined;

  return {
    legalName: value.legalName.trim().slice(0, 200),
    displayName: value.displayName.trim().slice(0, 160),
    taxCode,
    billingEmail,
    phone: optionalString(value.phone, 30),
    addressLine: optionalString(value.addressLine, 240),
    city: optionalString(value.city, 100),
  };
}

export function validateCreateLocation(
  body: unknown,
): CreateLocationDto | undefined {
  const value = asObject(body);
  if (
    typeof value.name !== "string" ||
    !value.name.trim() ||
    typeof value.addressLine !== "string" ||
    !value.addressLine.trim() ||
    typeof value.city !== "string" ||
    !value.city.trim()
  ) {
    return undefined;
  }
  return {
    name: value.name.trim().slice(0, 160),
    addressLine: value.addressLine.trim().slice(0, 240),
    city: value.city.trim().slice(0, 100),
    code:
      typeof value.code === "string" && value.code.trim()
        ? value.code.trim().slice(0, 40)
        : undefined,
    industrySlug:
      typeof value.industrySlug === "string" && value.industrySlug.trim()
        ? value.industrySlug.trim().slice(0, 80)
        : undefined,
  };
}
