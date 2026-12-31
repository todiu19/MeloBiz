import { query } from "../config/database.js";
import type { AuthSessionSummary } from "../domain/model/user.js";

export interface SessionRecordMeta {
  ipAddress?: string | null;
  userAgent?: string | null;
}

interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  ip_address: string | null;
  user_agent: string | null;
  created_at: Date;
  expires_at: Date;
}

export async function createSessionRecord(
  sessionId: string,
  userId: string,
  tokenHash: string,
  expiresInSeconds: number,
  meta: SessionRecordMeta = {},
): Promise<void> {
  await query(
    `
      INSERT INTO auth_sessions (
        id, user_id, token_hash, ip_address, user_agent, expires_at
      )
      VALUES ($1, $2, $3, $4::inet, $5, now() + ($6 * interval '1 second'))
    `,
    [
      sessionId,
      userId,
      tokenHash,
      meta.ipAddress || null,
      meta.userAgent ? meta.userAgent.slice(0, 500) : null,
      expiresInSeconds,
    ],
  );
}

export async function isSessionActive(
  sessionId: string,
  userId: string,
): Promise<boolean> {
  const result = await query<{ id: string }>(
    `
      SELECT session.id
      FROM auth_sessions session
      JOIN app_users user_account ON user_account.id = session.user_id
      WHERE session.id = $1
        AND session.user_id = $2
        AND session.revoked_at IS NULL
        AND session.expires_at > now()
        AND user_account.status = 'active'
        AND user_account.membership_status = 'active'
      LIMIT 1
    `,
    [sessionId, userId],
  );
  return Boolean(result.rows[0]);
}

export async function findSessionForRefresh(
  sessionId: string,
  userId: string,
): Promise<{ id: string; userId: string; tokenHash: string } | undefined> {
  const result = await query<{
    id: string;
    user_id: string;
    token_hash: string;
  }>(
    `
      SELECT session.id, session.user_id, session.token_hash
      FROM auth_sessions session
      JOIN app_users user_account ON user_account.id = session.user_id
      WHERE session.id = $1
        AND session.user_id = $2
        AND session.revoked_at IS NULL
        AND session.expires_at > now()
        AND user_account.status = 'active'
        AND user_account.membership_status = 'active'
      LIMIT 1
    `,
    [sessionId, userId],
  );
  const row = result.rows[0];
  return row
    ? { id: row.id, userId: row.user_id, tokenHash: row.token_hash }
    : undefined;
}

export async function rotateSessionRecord(
  sessionId: string,
  expectedTokenHash: string,
  nextTokenHash: string,
  expiresInSeconds: number,
  meta: SessionRecordMeta = {},
): Promise<boolean> {
  const result = await query(
    `
      UPDATE auth_sessions
      SET
        token_hash = $3,
        expires_at = now() + ($4 * interval '1 second'),
        ip_address = COALESCE($5::inet, ip_address),
        user_agent = COALESCE($6, user_agent)
      WHERE id = $1
        AND token_hash = $2
        AND revoked_at IS NULL
        AND expires_at > now()
    `,
    [
      sessionId,
      expectedTokenHash,
      nextTokenHash,
      expiresInSeconds,
      meta.ipAddress || null,
      meta.userAgent ? meta.userAgent.slice(0, 500) : null,
    ],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function listActiveSessions(
  userId: string,
): Promise<AuthSessionSummary[]> {
  const result = await query<SessionRow>(
    `
      SELECT id, user_id, token_hash, ip_address, user_agent, created_at, expires_at
      FROM auth_sessions
      WHERE user_id = $1
        AND revoked_at IS NULL
        AND expires_at > now()
      ORDER BY created_at DESC
    `,
    [userId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    ipAddress: row.ip_address,
    userAgent: row.user_agent,
    createdAt: row.created_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
  }));
}

export async function revokeSessionById(
  sessionId: string,
  userId?: string,
): Promise<boolean> {
  const result = userId
    ? await query(
        `
          UPDATE auth_sessions
          SET revoked_at = now()
          WHERE id = $1
            AND user_id = $2
            AND revoked_at IS NULL
        `,
        [sessionId, userId],
      )
    : await query(
        `
          UPDATE auth_sessions
          SET revoked_at = now()
          WHERE id = $1
            AND revoked_at IS NULL
        `,
        [sessionId],
      );
  return (result.rowCount ?? 0) > 0;
}

export async function revokeSessionByTokenHash(
  tokenHash: string,
): Promise<void> {
  await query(
    `
      UPDATE auth_sessions
      SET revoked_at = now()
      WHERE token_hash = $1
        AND revoked_at IS NULL
    `,
    [tokenHash],
  );
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  await query(
    `
      UPDATE auth_sessions
      SET revoked_at = now()
      WHERE user_id = $1
        AND revoked_at IS NULL
    `,
    [userId],
  );
}
