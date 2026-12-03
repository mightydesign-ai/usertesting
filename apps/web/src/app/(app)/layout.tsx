import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { logout } from "../(auth)/actions";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const sourceUrl = process.env.SOURCE_URL;
  return (
    <div className="shell">
      <header className="topbar">
        <Link className="brand" href="/">Usertest</Link>
        <nav>
          <Link href="/">Studies</Link>
          <Link href="/sessions">Sessions</Link>
          <Link href="/install">Install snippet</Link>
          <Link href="/settings">Settings</Link>
        </nav>
        <span className="who">
          {user.orgName} · region {user.region.toUpperCase()} · {user.email}
        </span>
        <form action={logout}>
          <button type="submit">Sign out</button>
        </form>
      </header>
      {children}
      <footer className="footer">
        Licensed under AGPL-3.0.{" "}
        {sourceUrl ? <a href={sourceUrl}>Source code</a> : "Set SOURCE_URL to link the source code here."}
      </footer>
    </div>
  );
}
