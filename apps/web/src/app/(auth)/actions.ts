"use server";

import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { endLogin, startLogin } from "@/lib/auth";
import { env } from "@/lib/env";
import { hashPassword, verifyPassword } from "@/lib/passwords";
import { RULES, RateLimitError, clientIp, limit } from "@/lib/rateLimit";
import { createOrgWithOwner, findUserForLogin } from "@/lib/repo";

export type FormState = { error?: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// A well-formed hash that matches no password, checked when the email has no account.
const DUMMY_HASH =
  "scrypt$00000000000000000000000000000000$" + "0".repeat(128);

/** Runs the limits and returns a form error instead of throwing when one is exceeded. */
async function checkLimits(...checks: Parameters<typeof limit>): Promise<string | null> {
  try {
    await limit(...checks);
    return null;
  } catch (err) {
    if (err instanceof RateLimitError) {
      const minutes = Math.ceil(err.retryAfter / 60);
      return `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
    }
    throw err;
  }
}

// Emails are hashed before they're used as a rate-limit key, so the counters table holds no addresses.
const emailKey = (email: string) => createHash("sha256").update(email).digest("base64url");

export async function signup(_prev: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const orgName = String(form.get("orgName") ?? "").trim().slice(0, 120);
  const region = String(form.get("region") ?? "");

  const limited = await checkLimits([RULES.signupIp, clientIp(await headers())]);
  if (limited) return { error: limited };
  if (!EMAIL.test(email)) return { error: "Enter a valid email address." };
  if (password.length < 10) return { error: "Use a password of at least 10 characters." };
  if (!orgName) return { error: "Enter your organization's name." };
  if (!env.regions.some((r) => r.id === region)) return { error: "Choose a data region." };
  if (region !== env.region) {
    // In production the global control plane would create the org in the chosen cell.
    return { error: `This prototype only runs the "${env.region}" region. Other regions are listed to show the design.` };
  }

  try {
    const { orgId, userId } = await createOrgWithOwner({ orgName, region, email, passwordHash: await hashPassword(password) });
    await startLogin(userId, orgId);
  } catch (err) {
    if ((err as { code?: string }).code === "23505") return { error: "An account with this email already exists." };
    throw err;
  }
  redirect("/");
}

export async function login(_prev: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const limited = await checkLimits([RULES.loginIp, clientIp(await headers())], [RULES.loginEmail, email ? emailKey(email) : null]);
  if (limited) return { error: limited };
  const user = await findUserForLogin(email);
  // Always run one hash check and give the same message either way,
  // so neither the timing nor the text reveals which emails have accounts.
  const ok = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok) return { error: "Email or password is incorrect." };
  await startLogin(user.id, user.org_id);
  redirect("/");
}

export async function logout() {
  await endLogin();
  redirect("/login");
}
