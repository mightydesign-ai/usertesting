import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { orgsForUser } from "@/lib/team";
import { logout } from "../(auth)/actions";
import { switchOrgAction } from "./settings/team-actions";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const orgs = await orgsForUser(user.userId);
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
        {orgs.length > 1 ? (
          <form action={switchOrgAction} className="who row">
            <select name="orgId" defaultValue={user.orgId} aria-label="Organization" style={{ maxWidth: 200 }}>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
            </select>
            <button type="submit">Switch</button>
            <span>region {user.region.toUpperCase()} · {user.email}</span>
          </form>
        ) : (
          <span className="who">
            {user.orgName} · region {user.region.toUpperCase()} · {user.email}
          </span>
        )}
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
