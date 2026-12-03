import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { listSessions } from "@/lib/repo";

export default async function SessionsPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const { deleted } = await searchParams;
  const user = await requireUser();
  const sessions = await listSessions(user.orgId);
  return (
    <main>
      <h1>Sessions</h1>
      {deleted && <p className="notice" role="status">Session deleted.</p>}
      <div className="card table-wrap">
        {sessions.length === 0 ? (
          <p className="muted">No sessions yet. Install the snippet and set a recording study to Live.</p>
        ) : (
          <table>
            <thead><tr><th>Started</th><th>Study</th><th>Page</th><th>Kind</th><th>Size</th></tr></thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td><Link href={`/sessions/${s.id}`}>{s.started_at.toLocaleString("en-CA")}</Link></td>
                  <td>{s.study_name ?? "—"}</td>
                  <td className="small">{s.page_url ?? "—"}</td>
                  <td>{s.recording_kind === "video" ? "Screen video" : "Page recording"}</td>
                  <td>{Math.round(Number(s.bytes) / 1024)} KB</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </main>
  );
}
