import { ActionForm } from "@/components/ActionForm";
import { requireUser } from "@/lib/auth";
import { RETENTION_CHOICES } from "@/lib/retention";
import { listMembers, listPendingInvites } from "@/lib/team";
import { saveRetentionAction } from "./actions";
import { inviteTeammateAction, removeMemberAction, revokeInviteAction, setRoleAction } from "./team-actions";

const label = (days: number) => (days % 365 === 0 ? `${days / 365} year${days === 365 ? "" : "s"}` : `${days} days`);

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string; team_error?: string }>;
}) {
  const user = await requireUser();
  const { saved, error, team_error } = await searchParams;
  const isOwner = user.role === "owner";
  const [members, pending] = await Promise.all([listMembers(user.orgId), isOwner ? listPendingInvites(user.orgId) : Promise.resolve([])]);
  return (
    <main>
      <h1>Settings</h1>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Team</h2>
        <p className="muted small">Owners can change settings, manage the team and delete studies. Members can do everything else.</p>
        {team_error && <p className="error" role="alert">{team_error.slice(0, 200)}</p>}
        <div className="table-wrap">
          <table>
            <thead><tr><th>Email</th><th>Role</th>{isOwner && <th />}</tr></thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.user_id} data-testid="member-row">
                  <td>{m.email}{m.user_id === user.userId && <span className="muted"> (you)</span>}</td>
                  <td>
                    {isOwner ? (
                      <form action={setRoleAction.bind(null, m.user_id)} className="row">
                        <select name="role" defaultValue={m.role} aria-label={`Role for ${m.email}`} style={{ maxWidth: 130 }}>
                          <option value="owner">Owner</option>
                          <option value="member">Member</option>
                        </select>
                        <button type="submit">Change</button>
                      </form>
                    ) : m.role === "owner" ? "Owner" : "Member"}
                  </td>
                  {isOwner && (
                    <td>
                      <form action={removeMemberAction.bind(null, m.user_id)}>
                        <button type="submit" className="danger">{m.user_id === user.userId ? "Leave" : "Remove"}</button>
                      </form>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {isOwner && (
          <>
            {pending.length > 0 && (
              <>
                <h3>Pending invitations</h3>
                <ul className="plain">
                  {pending.map((p) => (
                    <li key={p.id} className="row">
                      <span>{p.email} · {p.role} · expires {p.expires_at.toLocaleDateString("en-CA")}</span>
                      <form action={revokeInviteAction.bind(null, p.id)}>
                        <button type="submit" className="danger">Cancel</button>
                      </form>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h3>Invite a teammate</h3>
            <ActionForm action={inviteTeammateAction} submitLabel="Send invitation" className="row">
              <input name="email" type="email" required placeholder="name@company.com" aria-label="Teammate's email" style={{ maxWidth: 280 }} />
              <select name="role" defaultValue="member" aria-label="Role" style={{ maxWidth: 130 }}>
                <option value="member">Member</option>
                <option value="owner">Owner</option>
              </select>
            </ActionForm>
          </>
        )}
      </div>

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
