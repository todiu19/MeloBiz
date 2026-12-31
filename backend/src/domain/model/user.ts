export type MemberRole = "owner" | "admin" | "manager" | "staff";

export interface User {
  id: string;
  businessId: string;
  name: string;
  email: string;
  phone: string | null;
  role: MemberRole;
  businessName: string;
  createdAt: string;
}

export interface AuthSessionSummary {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
}
