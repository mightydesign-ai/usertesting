"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import type { ActionState } from "@/components/ActionForm";
import { currentUser, startLogin } from "@/lib/auth";
import { env } from "@/lib/env";
import { checkLimits, emailKey } from "@/lib/formLimits";
import { sendMail } from "@/lib/mail";
import { hashPassword, verifyPassword } from "@/lib/passwords";
import { RULES, clientIp } from "@/lib/rateLimit";
import {
  EMAIL,
  RESET_MINUTES,
  TeamError,
  acceptTeamInvite,
  completePasswordReset,
  createPasswordReset,
  createUser,
  findTeamInvite,
  normalizeEmail,
  orgsForUser,
  userByEmail,
} from "@/lib/team";

const MIN_PASSWORD = 10;

/**
 * Always answers the same way, whether or not the email has an account, and sends the email
 * in the background so response time doesn't reveal it either.
 */
export async function requestPasswordReset(_prev: ActionState, form: FormData): Promise<ActionState> {
  const email = normalizeEmail(form.get("email"));
  if (!EMAIL.test(email)) return { error: "Enter a valid email address." };
  const limited = await checkLimits([RULES.forgotIp, clientIp(await headers())], [RULES.forgotEmail, emailKey(email)]);
  if (limited) return { error: limited };

  after(() => sendResetEmail(email).catch((err) => console.error("password reset email failed", err)));

  return { notice: "If that email has an account, we've sent a link to reset the password. Check your inbox." };
}

async function sendResetEmail(email: string) {
  const user = await userByEmail(email);
  if (!user) return;
  const token = await createPasswordReset(user.id);
  await sendMail({
    to: email,
    subject: "Reset your Usertest password",
    text: [
      "Someone asked to reset the password for this Usertest account.",
      "",
      `Choose a new password here (the link works once, for ${RESET_MINUTES} minutes):`,
      `${env.publicUrl}/reset/${token}`,
      "",
      "If it wasn't you, ignore this email. Your password stays the same.",
    ].join("\n"),
  });
}

export async function resetPassword(token: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const limited = await checkLimits([RULES.tokenIp, clientIp(await headers())]);
  if (limited) return { error: limited };
  const password = String(form.get("password") ?? "");
  if (password.length < MIN_PASSWORD) return { error: `Use a password of at least ${MIN_PASSWORD} characters.` };
  let userId: string;
  try {
    userId = await completePasswordReset(token, await hashPassword(password));
  } catch (err) {
    if (err instanceof TeamError) return { error: err.message };
    throw err;
  }
  const orgs = await orgsForUser(userId);
  if (!orgs[0]) redirect("/login?reset=1");
  await startLogin(userId, orgs[0].id);
  redirect("/");
}

/**
 * Joins an organization from an emailed invitation. The link proves the person controls the
 * invited address. With an existing account they confirm their password (or are already signed
 * in as that address); otherwise they choose a password and the account is created.
 */
export async function joinTeam(token: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const invite = await findTeamInvite(token);
  if (!invite) return { error: "This invitation has expired or was already used." };
  const limited = await checkLimits([RULES.tokenIp, clientIp(await headers())], [RULES.joinInvite, invite.id]);
  if (limited) return { error: limited };

  const password = String(form.get("password") ?? "");
  const signedIn = await currentUser();
  let userId: string;
  const existing = await userByEmail(invite.email);
  if (existing) {
    const alreadySignedIn = signedIn?.userId === existing.id;
    if (!alreadySignedIn && !(await verifyPassword(password, existing.password_hash))) {
      return { error: "That password doesn't match the account for this email." };
    }
    userId = existing.id;
  } else {
    if (password.length < MIN_PASSWORD) return { error: `Use a password of at least ${MIN_PASSWORD} characters.` };
    try {
      userId = (await createUser(invite.email, await hashPassword(password))).id;
    } catch (err) {
      if ((err as { code?: string }).code === "23505") return { error: "An account for this email was just created. Sign in instead." };
      throw err;
    }
  }

  try {
    const orgId = await acceptTeamInvite(invite.id, userId);
    await startLogin(userId, orgId);
  } catch (err) {
    if (err instanceof TeamError) return { error: err.message };
    throw err;
  }
  redirect("/");
}
