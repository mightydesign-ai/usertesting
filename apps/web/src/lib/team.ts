import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { one, pool, query } from "./db";

/**
 * Teams (several users per organization), invitations to join, and password reset tokens.
 * Tokens are random 32-byte strings sent by email; only their SHA-256 hash is stored,
 * so a database leak can't be used to join an organization or reset a password.
 */

export type Role = "owner" | "member";
export const ROLES: Role[] = ["owner", "member"];
export const TEAM_INVITE_DAYS = 7;
export const RESET_MINUTES = 60;

export function newToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("base64url");
}

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const normalizeEmail = (v: unknown) => String(v ?? "").trim().toLowerCase().slice(0, 254);

/** Hides most of an address, e.g. for invite labels: "jane@example.com" becomes "j•••@example.com". */
export function maskEmail(email: string) {
  const [local, domain] = email.split("@");
  return `${local.slice(0, 1)}•••@${domain ?? ""}`;
}

// ---------- Members ----------

export async function listMembers(orgId: string) {
  return query<{ user_id: string; email: string; role: Role }>(
    `SELECT m.user_id, u.email, m.role FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.org_id = $1 ORDER BY m.role, u.email`,
    [orgId]
  );
}

export async function orgsForUser(userId: string) {
  return query<{ id: string; name: string; region: string }>(
    `SELECT o.id, o.name, o.region FROM memberships m JOIN organizations o ON o.id = m.org_id
      WHERE m.user_id = $1 ORDER BY o.name`,
    [userId]
  );
}

export async function isMember(userId: string, orgId: string) {
  return Boolean(await one("SELECT 1 FROM memberships WHERE user_id = $1 AND org_id = $2", [userId, orgId]));
}

/**
 * Changes a member's role or removes them, refusing to leave the organization without an owner.
 * Runs in a transaction that locks the org's memberships, so two owners demoting each other at
 * the same time can't both succeed.
 */
export async function changeMember(orgId: string, userId: string, change: { role: Role } | { remove: true }) {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ user_id: string; role: Role }>(
      "SELECT user_id, role FROM memberships WHERE org_id = $1 FOR UPDATE",
      [orgId]
    );
    const target = rows.find((r) => r.user_id === userId);
    if (!target) throw new TeamError("That person is not in this organization.");
    const ownersAfter = rows.filter((r) => (r.user_id === userId ? "role" in change && change.role === "owner" : r.role === "owner")).length;
    if (ownersAfter === 0) throw new TeamError("An organization needs at least one owner.");
    if ("remove" in change) {
      await client.query("DELETE FROM memberships WHERE org_id = $1 AND user_id = $2", [orgId, userId]);
    } else {
      await client.query("UPDATE memberships SET role = $3 WHERE org_id = $1 AND user_id = $2", [orgId, userId, change.role]);
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export class TeamError extends Error {
  name = "TeamError";
}

// ---------- Invitations to join ----------

export async function createTeamInvite(orgId: string, email: string, role: Role, invitedBy: string) {
  const { token, hash } = newToken();
  // A new invitation replaces any pending one for the same address.
  await query("DELETE FROM team_invites WHERE org_id = $1 AND email = $2 AND accepted_at IS NULL", [orgId, email]);
  await query(
    `INSERT INTO team_invites (org_id, email, role, token_hash, invited_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6))`,
    [orgId, email, role, hash, invitedBy, TEAM_INVITE_DAYS]
  );
  return token;
}

export async function listPendingInvites(orgId: string) {
  return query<{ id: string; email: string; role: Role; expires_at: Date }>(
    `SELECT id, email, role, expires_at FROM team_invites
      WHERE org_id = $1 AND accepted_at IS NULL AND expires_at > now() ORDER BY created_at DESC`,
    [orgId]
  );
}

export async function revokeTeamInvite(orgId: string, inviteId: string) {
  await query("DELETE FROM team_invites WHERE org_id = $1 AND id = $2 AND accepted_at IS NULL", [orgId, inviteId]);
}

export async function findTeamInvite(token: string) {
  return one<{ id: string; org_id: string; org_name: string; email: string; role: Role; has_account: boolean }>(
    `SELECT i.id, i.org_id, o.name AS org_name, i.email, i.role,
            EXISTS (SELECT 1 FROM users u WHERE u.email = i.email) AS has_account
       FROM team_invites i JOIN organizations o ON o.id = i.org_id
      WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.expires_at > now()`,
    [hashToken(token)]
  );
}

/**
 * Accepts an invitation for a user (existing or just created). Marking it accepted and adding the
 * membership happen together, and the invite can only be used once.
 */
export async function acceptTeamInvite(inviteId: string, userId: string) {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ org_id: string; role: Role }>(
      "UPDATE team_invites SET accepted_at = now() WHERE id = $1 AND accepted_at IS NULL AND expires_at > now() RETURNING org_id, role",
      [inviteId]
    );
    if (!rows[0]) throw new TeamError("This invitation has expired or was already used.");
    await client.query(
      "INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT (org_id, user_id) DO NOTHING",
      [rows[0].org_id, userId, rows[0].role]
    );
    await client.query("COMMIT");
    return rows[0].org_id;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function createUser(email: string, passwordHash: string) {
  return (await one<{ id: string }>("INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id", [email, passwordHash]))!;
}

export async function userByEmail(email: string) {
  return one<{ id: string; password_hash: string }>("SELECT id, password_hash FROM users WHERE email = $1", [email]);
}

// ---------- Password reset ----------

export async function createPasswordReset(userId: string) {
  const { token, hash } = newToken();
  await query(
    "INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))",
    [hash, userId, RESET_MINUTES]
  );
  return token;
}

export async function findPasswordReset(token: string) {
  return one<{ user_id: string; email: string }>(
    `SELECT r.user_id, u.email FROM password_resets r JOIN users u ON u.id = r.user_id
      WHERE r.token_hash = $1 AND r.used_at IS NULL AND r.expires_at > now()`,
    [hashToken(token)]
  );
}

/**
 * Sets the new password, uses up the token (and any other open reset links for the user),
 * and bumps session_version so every existing login cookie stops working.
 */
export async function completePasswordReset(token: string, passwordHash: string) {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ user_id: string }>(
      "UPDATE password_resets SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING user_id",
      [hashToken(token)]
    );
    const userId = rows[0]?.user_id;
    if (!userId) throw new TeamError("This reset link has expired or was already used.");
    await client.query("UPDATE users SET password_hash = $2, session_version = session_version + 1 WHERE id = $1", [userId, passwordHash]);
    await client.query("UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL", [userId]);
    await client.query("COMMIT");
    return userId;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
