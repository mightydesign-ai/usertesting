import Link from "next/link";
import { notFound } from "next/navigation";
import { normalizeConfig } from "@usertest/core";
import { ActionForm } from "@/components/ActionForm";
import { DeleteForm } from "@/components/DeleteForm";
import { StudyEditor } from "@/components/StudyEditor";
import { requireUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { getStudy, listInvites, listResponses, listSessions, taskSummary } from "@/lib/repo";
import { mailEnabled } from "@/lib/mail";
import { createInviteAction, deleteStudyAction, emailTesterInvitesAction } from "../actions";

export default async function StudyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ deleted?: string }>;
}) {
  const { id } = await params;
  const { deleted } = await searchParams;
  const user = await requireUser();
  const study = await getStudy(user.orgId, id);
  if (!study) notFound();

  const [sessions, responses, invites, summary] = await Promise.all([
    study.type === "survey" ? Promise.resolve([]) : listSessions(user.orgId, study.id),
    study.type === "recording" ? Promise.resolve([]) : listResponses(user.orgId, study.id),
    study.type === "task" ? listInvites(user.orgId, study.id) : Promise.resolve([]),
    study.type === "task" ? taskSummary(user.orgId, study.id) : Promise.resolve([]),
  ]);

  const questionTitle = (taskIndex: number | null, qid: string) => {
    const list = taskIndex === null ? study.questions : study.tasks[taskIndex]?.questions ?? [];
    return list.find((q) => q.id === qid)?.title ?? qid;
  };

  return (
    <main>
      <p className="small"><Link href="/">← Studies</Link></p>
      <h1>{study.name}</h1>
      {deleted === "session" && <p className="notice" role="status">Session deleted.</p>}

      <StudyEditor
        studyId={study.id}
        type={study.type}
        initial={{
          name: study.name,
          status: study.status,
          config: normalizeConfig(study.type, study.config) as Record<string, unknown>,
          questions: study.questions,
          tasks: study.tasks,
        }}
      />

      {(study.type === "recording" || study.type === "survey") && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Collecting data</h2>
          <p>
            This study runs through your site snippet. Set it to <strong>Live</strong> and make sure the snippet is installed (
            <Link href="/install">install instructions</Link>).
          </p>
        </div>
      )}

      {study.type === "task" && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Invite testers</h2>
          <p className="muted small">Each link starts a new test session. Set the study to Live first.</p>
          <form action={createInviteAction.bind(null, study.id)} className="row">
            <input name="label" type="text" placeholder="Label (optional), e.g. Panel batch 1" style={{ maxWidth: 320 }} />
            <button type="submit">Create invite link</button>
          </form>
          {mailEnabled() && (
            <>
              <h3>Or email testers their own links</h3>
              <ActionForm action={emailTesterInvitesAction.bind(null, study.id)} submitLabel="Send invitations">
                <label htmlFor="tester-emails">Email addresses (one per line, or separated by commas)</label>
                <textarea id="tester-emails" name="emails" rows={3} placeholder={"ana@example.com\nli@example.com"} />
                <label htmlFor="tester-note">Personal note (optional)</label>
                <textarea id="tester-note" name="note" rows={2} maxLength={1000} />
                <p className="muted small">Each person gets their own link. Only a masked address is kept with the link.</p>
              </ActionForm>
            </>
          )}
          {invites.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Link</th><th>Label</th><th>Sessions</th></tr></thead>
                <tbody>
                  {invites.map((inv) => (
                    <tr key={inv.id}>
                      <td><code>{`${env.publicUrl}/t/${inv.token}`}</code></td>
                      <td>{inv.label ?? "—"}</td>
                      <td>{inv.session_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {summary.length > 0 && (
            <>
              <h2>Task results</h2>
              <table>
                <thead><tr><th>Task</th><th>Attempts</th><th>Success rate</th><th>Average time</th></tr></thead>
                <tbody>
                  {summary.map((s) => (
                    <tr key={s.task_index}>
                      <td>{study.tasks[s.task_index]?.title ?? `Task ${s.task_index + 1}`}</td>
                      <td>{s.total}</td>
                      <td>{Math.round((Number(s.successes) / Number(s.total)) * 100)}%</td>
                      <td>{s.avg_ms ? `${Math.round(Number(s.avg_ms) / 1000)} s` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}

      {study.type !== "survey" && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Sessions</h2>
          {sessions.length === 0 ? (
            <p className="muted">No sessions yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Started</th><th>Page</th><th>Kind</th><th>Size</th></tr></thead>
                <tbody>
                  {sessions.map((s) => (
                    <tr key={s.id}>
                      <td><Link href={`/sessions/${s.id}`}>{s.started_at.toLocaleString("en-CA")}</Link></td>
                      <td className="small">{s.page_url ?? "—"}</td>
                      <td>{s.recording_kind === "video" ? "Screen video" : "Page recording"}</td>
                      <td>{Math.round(Number(s.bytes) / 1024)} KB</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {study.type !== "recording" && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Responses</h2>
          {responses.length === 0 ? (
            <p className="muted">No responses yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>When</th>{study.type === "task" && <th>Task</th>}<th>Answers</th></tr></thead>
                <tbody>
                  {responses.map((r) => (
                    <tr key={r.id}>
                      <td className="small">{r.created_at.toLocaleString("en-CA")}</td>
                      {study.type === "task" && <td>{r.task_index === null ? "—" : `Task ${r.task_index + 1}`}</td>}
                      <td>
                        {Object.entries(r.answers).map(([k, v]) => (
                          <div key={k}>
                            <span className="muted">{questionTitle(r.task_index, k)}:</span> {Array.isArray(v) ? v.join(", ") : String(v)}
                          </div>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {user.role === "owner" && (
        <DeleteForm
          action={deleteStudyAction.bind(null, study.id)}
          label="Delete study"
          warning="This deletes the study and everything collected for it: sessions, recordings, task results, answers and invite links. It can't be undone."
        />
      )}
    </main>
  );
}
