import { config } from "../config/index.js";
import { query } from "../config/database.js";
import type { User } from "../domain/model/user.js";

export type CatalogRole = "admin" | "editor" | "viewer" | "artist";

export async function catalogRole(user: User): Promise<CatalogRole | null> {
  const email = user.email.toLowerCase();
  if (config.catalogAdmins.has(email)) return "admin";
  const { rows } = await query<{ role: CatalogRole }>(
    "SELECT role FROM catalog_staff WHERE email=$1",
    [email],
  );
  return rows[0]?.role ?? null;
}

export async function ensureArtists() {
  const primary = [...config.catalogAdmins][0];
  await query(
    `INSERT INTO artists(name,slug,account_id)
 SELECT CASE WHEN lower(u.email)=$1 THEN 'Todiu' ELSE u.full_name END,'account-'||u.id,u.id
 FROM app_users u LEFT JOIN catalog_staff s ON s.email=lower(u.email)
 WHERE (lower(u.email)=$1 OR s.role='artist') AND NOT EXISTS(SELECT 1 FROM artists a WHERE a.account_id=u.id)
 ON CONFLICT DO NOTHING`,
    [primary ?? null],
  );
}
