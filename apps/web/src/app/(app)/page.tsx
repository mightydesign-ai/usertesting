import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { listStudies } from "@/lib/repo";

const TYPE_LABEL = { recording: "Session recording", survey: "Survey / widget", task: "Task test" } as const;

export default async function StudiesPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const { deleted } = await searchParams;
  const user = await requireUser();
  const studies = await listStudies(user.orgId);
  return (
    <main>
      <div className="row spread">
        <h1>Studies</h1>
        <Link className="button primary" href="/studies/new">New study</Link>
      </div>
      {deleted && <p className="notice" role="status">Study deleted.</p>}
      {studies.length === 0 ? (
        <div className="card">
          <p>No studies yet. Start with a session recording, a quick survey, or a task test.</p>
        </div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr><th>Name</th><th>Type</th><th>Status</th><th>Sessions</th><th>Responses</th></tr>
            </thead>
            <tbody>
              {studies.map((s) => (
                <tr key={s.id}>
                  <td><Link href={`/studies/${s.id}`}>{s.name}</Link></td>
                  <td>{TYPE_LABEL[s.type]}</td>
                  <td><span className={`badge ${s.status}`}>{s.status}</span></td>
                  <td>{s.session_count}</td>
                  <td>{s.response_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
