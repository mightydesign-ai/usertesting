import Link from "next/link";
import { AuthForm } from "@/components/AuthForm";
import { env } from "@/lib/env";
import { signup } from "../actions";

export const dynamic = "force-dynamic";

export default function SignupPage() {
  return (
    <main className="narrow card">
      <h1>Create your account</h1>
      <AuthForm mode="signup" action={signup} regions={env.regions} defaultRegion={env.region} />
      <p className="muted small">
        Already have an account? <Link href="/login">Sign in</Link>
      </p>
    </main>
  );
}
