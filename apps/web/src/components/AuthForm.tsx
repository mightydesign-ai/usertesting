"use client";

import { useActionState } from "react";
import type { FormState } from "@/app/(auth)/actions";

type Props = {
  mode: "login" | "signup";
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  regions?: { id: string; label: string }[];
  defaultRegion?: string;
};

export function AuthForm({ mode, action, regions = [], defaultRegion }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction}>
      {mode === "signup" && (
        <>
          <label htmlFor="orgName">Organization name</label>
          <input id="orgName" name="orgName" type="text" required autoComplete="organization" />
          <label htmlFor="region">Where should your testers' data be stored?</label>
          <select id="region" name="region" defaultValue={defaultRegion}>
            {regions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </>
      )}
      <label htmlFor="email">Email</label>
      <input id="email" name="email" type="email" required autoComplete="email" />
      <label htmlFor="password">Password</label>
      <input
        id="password"
        name="password"
        type="password"
        required
        minLength={mode === "signup" ? 10 : undefined}
        autoComplete={mode === "signup" ? "new-password" : "current-password"}
      />
      {state.error && <p className="error" role="alert">{state.error}</p>}
      <p>
        <button className="primary" type="submit" disabled={pending}>
          {mode === "signup" ? "Create account" : "Sign in"}
        </button>
      </p>
    </form>
  );
}
