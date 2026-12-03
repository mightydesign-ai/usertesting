"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/ActionForm";
import { requireOwner, requireUser, startLogin } from "@/lib/auth";
import { env } from "@/lib/env";
import { checkLimits } from "@/lib/formLimits";
import { mailEnabled, sendMail } from "@/lib/mail";
import { RULES } from "@/lib/rateLimit";
import { isUuid } from "@/lib/repo";
import { EMAIL, ROLES, TEAM_INVITE_DAYS, TeamError, changeMember, createTeamInvite, isMember, normalizeEmail, revokeTeamInvite, type Role } from "@/lib/team";

export async function inviteTeammateAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireOwner();
  const email = normalizeEmail(form.get("email"));
  const role = String(form.get("role")) as Role;
  if (!EMAIL.test(email)) return { error: "Enter a valid email address." };
  if (!ROLES.includes(role)) return { error: "Choose a role." };
  const limited = await checkLimits([RULES.teamInviteOrg, user.orgId]);
  if (limited) return { error: limited };

  const token = await createTeamInvite(user.orgId, email, role, user.userId);
  const link = `${env.publicUrl}/join/${token}`;
  await sendMail({
    to: email,
    subject: `${user.email} invited you to ${user.orgName} on Usertest`,
    text: [
      `${user.email} invited you to join ${user.orgName} on Usertest, where the team runs user tests and reviews recordings.`,
      "",
      `Accept the invitation here (the link works for ${TEAM_INVITE_DAYS} days):`,
      link,
      "",
      "If you weren't expecting this, you can ignore this email.",
    ].join("\n"),
  });
  revalidatePath("/settings");
  return mailEnabled()
    ? { notice: `Invitation sent to ${email}.` }
    : { notice: `Email isn't set up on this server, so send ${email} this link yourself: ${link}` };
}

export async function revokeInviteAction(inviteId: string) {
  const user = await requireOwner();
  if (isUuid(inviteId)) await revokeTeamInvite(user.orgId, inviteId);
  revalidatePath("/settings");
}

async function memberChange(userId: string, change: { role: Role } | { remove: true }) {
  const owner = await requireOwner();
  if (!isUuid(userId)) return;
  try {
    await changeMember(owner.orgId, userId, change);
  } catch (err) {
    if (err instanceof TeamError) redirect(`/settings?team_error=${encodeURIComponent(err.message)}`);
    throw err;
  }
  // Someone who removes or demotes themselves loses access to this page.
  if (userId === owner.userId) redirect("/");
  revalidatePath("/settings");
}

export async function setRoleAction(userId: string, form: FormData) {
  const role = String(form.get("role")) as Role;
  if (!ROLES.includes(role)) return;
  await memberChange(userId, { role });
}

export async function removeMemberAction(userId: string) {
  await memberChange(userId, { remove: true });
}

/** Switches the dashboard to another organization the user belongs to. */
export async function switchOrgAction(form: FormData) {
  const user = await requireUser();
  const orgId = String(form.get("orgId"));
  if (!isUuid(orgId) || !(await isMember(user.userId, orgId))) redirect("/");
  await startLogin(user.userId, orgId);
  redirect("/");
}
