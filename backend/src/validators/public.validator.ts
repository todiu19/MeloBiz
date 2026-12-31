import { EMAIL_PATTERN } from "../constants/auth.constants.js";
import type { ContactRequestInput } from "../domain/dto/public.dto.js";

export function validateContactRequest(
  body: unknown,
): ContactRequestInput | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const value = body as Record<string, unknown>;
  if (
    typeof value.name !== "string" ||
    !value.name.trim() ||
    typeof value.email !== "string" ||
    !EMAIL_PATTERN.test(value.email.trim()) ||
    typeof value.message !== "string" ||
    !value.message.trim()
  ) {
    return undefined;
  }

  const phone =
    typeof value.phone === "string" && value.phone.trim()
      ? value.phone.trim().slice(0, 30)
      : undefined;
  const businessName =
    typeof value.businessName === "string" && value.businessName.trim()
      ? value.businessName.trim().slice(0, 160)
      : undefined;

  return {
    name: value.name.trim().slice(0, 120),
    email: value.email.trim().toLowerCase().slice(0, 160),
    message: value.message.trim().slice(0, 2000),
    phone,
    businessName,
  };
}
