import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { currentUser } from "@/lib/auth";
import { findTeamInvite } from "@/lib/team";
import { joinTeam } from "../../account-actions";

export const dynamic = "force-dynamic";

export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await findTeamInvite(token);
  if (!invite) {
    return (
      <main className="narrow card">
        <h1>This invitation has expired</h1>
        <p>Invitations work once, for 7 days. Ask the person who invited you to send a new one.</p>
        <p className="muted small"><Link href="/login">Sign in</Link></p>
      </main>
    );
  }
  const user = await currentUser();
  const signedInAsInvitee = user?.email === invite.email;
  return (
    <main className="narrow card">
      <h1>Join {invite.org_name}</h1>
      <p>
        You've been invited to join <strong>{invite.org_name}</strong> on Usertest as {invite.role === "owner" ? "an owner" : "a member"}, using{" "}
        <strong>{invite.email}</strong>.
      </p>
      <ActionForm action={joinTeam.bind(null, token)} submitLabel={`Join ${invite.org_name}`}>
        {!signedInAsInvitee && (
          <>
            <input type="hidden" name="username" value={invite.email} autoComplete="username" />
            <label htmlFor="password">{invite.has_account ? "Your password" : "Choose a password"}</label>
            <input
              id="password"
              name="password"
              type="password"
              required
              minLength={invite.has_account ? undefined : 10}
              autoComplete={invite.has_account ? "current-password" : "new-password"}
            />
            {invite.has_account && (
              <p className="muted small">You already have an account with this email. <Link href="/forgot">Forgot your password?</Link></p>
            )}
          </>
        )}
        <p />
      </ActionForm>
    </main>
  );
}
