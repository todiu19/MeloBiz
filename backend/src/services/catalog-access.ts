import { config } from "../config/index.js";
import { query } from "../config/database.js";
import type { User } from "../domain/model/user.js";

export type CatalogRole = "admin" | "editor" | "viewer";

export async function catalogRole(user: User): Promise<CatalogRole | null> {
  const email = user.email.toLowerCase();
  if (config.catalogAdmins.has(email)) return "admin";
  const { rows } = await query<{ role: CatalogRole }>(
    "SELECT role FROM catalog_staff WHERE email=$1",
    [email],
  );
  return rows[0]?.role ?? null;
}
