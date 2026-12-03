import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { findPasswordReset } from "@/lib/team";
import { resetPassword } from "../../account-actions";

export const dynamic = "force-dynamic";

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const reset = await findPasswordReset(token);
  if (!reset) {
    return (
      <main className="narrow card">
        <h1>This link has expired</h1>
        <p>Reset links work once, for an hour. <Link href="/forgot">Send a new link</Link>.</p>
      </main>
    );
  }
  return (
    <main className="narrow card">
      <h1>Choose a new password</h1>
      <p className="muted small">For {reset.email}. Saving it signs you out on every other device.</p>
      <ActionForm action={resetPassword.bind(null, token)} submitLabel="Save password and sign in">
        <input type="hidden" name="username" value={reset.email} autoComplete="username" />
        <label htmlFor="password">New password</label>
        <input id="password" name="password" type="password" required minLength={10} autoComplete="new-password" />
        <p />
      </ActionForm>
    </main>
  );
}
