import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { requestPasswordReset } from "../account-actions";

export default function ForgotPage() {
  return (
    <main className="narrow card">
      <h1>Reset your password</h1>
      <p className="muted small">Enter your email and we'll send you a link to choose a new password.</p>
      <ActionForm action={requestPasswordReset} submitLabel="Send reset link">
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" required autoComplete="email" />
        <p />
      </ActionForm>
      <p className="muted small"><Link href="/login">Back to sign in</Link></p>
    </main>
  );
}
