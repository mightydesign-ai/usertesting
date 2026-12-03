import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { one } from "./db";
import { env } from "./env";
import { signLoginToken, verifyLoginToken } from "./tokens";

const COOKIE = "ut_login";

export type CurrentUser = {
  userId: string;
  email: string;
  orgId: string;
  orgName: string;
  region: string;
  publicKey: string;
  role: "owner" | "member";
  retentionDays: number;
};

export async function startLogin(userId: string, orgId: string) {
  const user = await one<{ session_version: number }>("SELECT session_version FROM users WHERE id = $1", [userId]);
  const token = await signLoginToken({ uid: userId, org: orgId, ver: user?.session_version ?? 0 }, env.authSecret);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.publicUrl.startsWith("https://"),
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function endLogin() {
  (await cookies()).delete(COOKIE);
}

export async function currentUser(): Promise<CurrentUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const claims = await verifyLoginToken(token, env.authSecret);
  if (!claims) return null;
  // Re-check membership on every request so removed users lose access immediately,
  // and the session version so a password reset signs out other browsers.
  const row = await one<{ email: string; name: string; region: string; public_key: string; role: "owner" | "member"; retention_days: number }>(
    `SELECT u.email, o.name, o.region, o.public_key, m.role, o.retention_days
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       JOIN organizations o ON o.id = m.org_id
      WHERE m.user_id = $1 AND m.org_id = $2 AND u.session_version = $3`,
    [claims.uid, claims.org, claims.ver]
  );
  if (!row) return null;
  return {
    userId: claims.uid,
    email: row.email,
    orgId: claims.org,
    orgName: row.name,
    region: row.region,
    publicKey: row.public_key,
    role: row.role,
    retentionDays: row.retention_days,
  };
}

export async function requireUser(): Promise<CurrentUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

/** For settings and deleting whole studies. Every member can still delete a single session. */
export async function requireOwner(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== "owner") throw new Error("Only an organization owner can do this.");
  return user;
}
