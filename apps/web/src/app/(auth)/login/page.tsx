import Link from "next/link";
import { AuthForm } from "@/components/AuthForm";
import { login } from "../actions";

export default function LoginPage() {
  return (
    <main className="narrow card">
      <h1>Sign in</h1>
      <AuthForm mode="login" action={login} />
      <p className="muted small">
        New here? <Link href="/signup">Create an account</Link>
      </p>
    </main>
  );
}
