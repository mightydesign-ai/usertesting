import Link from "next/link";
import { notFound } from "next/navigation";
import { ReplayPlayerClient } from "@/components/ReplayPlayerClient";
import { requireUser } from "@/lib/auth";
import { getSession, responsesForSession, taskResultsForSession } from "@/lib/repo";

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const session = await getSession(user.orgId, id);
  if (!session) notFound();
  const [results, answers] = await Promise.all([taskResultsForSession(user.orgId, id), responsesForSession(user.orgId, id)]);
  const tasks = session.tasks ?? [];

  return (
    <main>
      <p className="small">
        {session.study_id ? <Link href={`/studies/${session.study_id}`}>← {session.study_name}</Link> : <Link href="/sessions">← Sessions</Link>}
      </p>
      <h1>Session {session.started_at.toLocaleString("en-CA")}</h1>
      <p className="muted small">
        {session.recording_kind === "video" ? "Screen video" : "Page recording"} · {session.platform} · {session.page_url ?? "no URL"} ·{" "}
        {session.ended_at ? "ended" : "in progress or abandoned"}
      </p>
      <div className="card">
        <ReplayPlayerClient sessionId={session.id} kind={session.recording_kind} />
      </div>

      {session.study_type === "task" && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Tasks</h2>
          {tasks.map((t, i) => {
            const r = results.find((x) => x.task_index === i);
            const a = answers.filter((x) => x.task_index === i);
            return (
              <div key={i} className="question">
                <div className="row spread">
                  <strong>{i + 1}. {t.title}</strong>
                  {r ? (
                    <span className={`badge ${r.outcome}`}>
                      {r.outcome} · {Math.round(r.duration_ms / 1000)} s
                    </span>
                  ) : (
                    <span className="badge">not reached</span>
                  )}
                </div>
                {a.flatMap((x) =>
                  Object.entries(x.answers).map(([k, v]) => (
                    <div key={k} className="small">
                      <span className="muted">{t.questions.find((q) => q.id === k)?.title ?? k}:</span> {Array.isArray(v) ? v.join(", ") : String(v)}
                    </div>
                  ))
                )}
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
