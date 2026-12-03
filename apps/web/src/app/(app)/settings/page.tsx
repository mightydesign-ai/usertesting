import { requireUser } from "@/lib/auth";
import { RETENTION_CHOICES } from "@/lib/retention";
import { saveRetentionAction } from "./actions";

const label = (days: number) => (days % 365 === 0 ? `${days / 365} year${days === 365 ? "" : "s"}` : `${days} days`);

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const user = await requireUser();
  const { saved, error } = await searchParams;
  const isOwner = user.role === "owner";
  return (
    <main>
      <h1>Settings</h1>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Data retention</h2>
        <p>
          Recordings, task results and survey answers are deleted automatically once they are older than this. Deletion runs about once an hour and
          can't be undone. Shortening the period deletes older data at the next run.
        </p>
        {saved && <p className="notice" role="status">Saved. Data is now kept for {label(user.retentionDays)}.</p>}
        {error && <p className="error" role="alert">Choose one of the listed periods.</p>}
        <form action={saveRetentionAction} className="row">
          <label htmlFor="retentionDays">Keep tester data for</label>
          <select id="retentionDays" name="retentionDays" defaultValue={String(user.retentionDays)} disabled={!isOwner} style={{ maxWidth: 200 }}>
            {RETENTION_CHOICES.map((d) => (
              <option key={d} value={d}>{label(d)}</option>
            ))}
          </select>
          <button type="submit" className="primary" disabled={!isOwner}>Save</button>
        </form>
        {!isOwner && <p className="muted small">Only an organization owner can change this.</p>}
        <p className="muted small">
          To delete one tester's data sooner, open their session and use <strong>Delete session</strong>. Deleting a study deletes everything
          collected for it.
        </p>
      </div>
    </main>
  );
}
