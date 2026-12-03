import "server-only";
import { pool, query } from "./db";
import { storage } from "./storage";

/**
 * Deletes tester data: recordings (files and rows), task results and survey answers.
 * Storage files are deleted before the database rows, so if storage fails the rows stay
 * and the next sweep tries again; nothing is left in storage without a row pointing at it.
 */

export const RETENTION_CHOICES = [7, 30, 90, 180, 365, 730] as const;
export const DEFAULT_RETENTION_DAYS = 90;

const BATCH = 200;
// Any constant works; it just has to be the same for every instance so only one sweep runs at a time.
const SWEEP_LOCK = 724_001;

export function sessionPrefix(orgId: string, sessionId: string) {
  return `orgs/${orgId}/sessions/${sessionId}/`;
}

/** Deletes the given sessions of one org: their files, chunks, task results and answers. */
export async function deleteSessions(orgId: string, sessionIds: string[]): Promise<number> {
  if (sessionIds.length === 0) return 0;
  const owned = await query<{ id: string }>("SELECT id FROM sessions WHERE org_id = $1 AND id = ANY($2::uuid[])", [orgId, sessionIds]);
  const deleted: string[] = [];
  for (const { id } of owned) {
    try {
      await storage().deletePrefix(sessionPrefix(orgId, id));
      deleted.push(id);
    } catch (err) {
      console.error(`retention: could not delete files for session ${id}`, err);
    }
  }
  if (deleted.length === 0) return 0;
  // Answers given during the session go too; recording_chunks and task_results cascade.
  await query("DELETE FROM responses WHERE org_id = $1 AND session_id = ANY($2::uuid[])", [orgId, deleted]);
  await query("DELETE FROM sessions WHERE org_id = $1 AND id = ANY($2::uuid[])", [orgId, deleted]);
  return deleted.length;
}

/** Deletes a study and everything collected for it. */
export async function deleteStudyData(orgId: string, studyId: string) {
  for (;;) {
    const batch = await query<{ id: string }>("SELECT id FROM sessions WHERE org_id = $1 AND study_id = $2 LIMIT $3", [orgId, studyId, BATCH]);
    if (batch.length === 0) break;
    const n = await deleteSessions(orgId, batch.map((r) => r.id));
    if (n === 0) throw new Error("Could not delete this study's recordings. Try again later.");
  }
  // Responses, invites and task results cascade with the study.
  await query("DELETE FROM studies WHERE org_id = $1 AND id = $2", [orgId, studyId]);
}

export type SweepResult = { sessions: number; responses: number; rateLimitRows: number; skipped?: boolean };

/** Deletes everything older than each org's retention period. Safe to run from several instances at once. */
export async function sweepExpired(now = new Date()): Promise<SweepResult> {
  const client = await pool().connect();
  try {
    const { rows } = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_lock($1) AS locked", [SWEEP_LOCK]);
    if (!rows[0]?.locked) return { sessions: 0, responses: 0, rateLimitRows: 0, skipped: true };
    try {
      let sessions = 0;
      for (;;) {
        const expired = await query<{ id: string; org_id: string }>(
          `SELECT s.id, s.org_id FROM sessions s JOIN organizations o ON o.id = s.org_id
            WHERE s.started_at < $1::timestamptz - make_interval(days => o.retention_days)
            ORDER BY s.started_at LIMIT $2`,
          [now, BATCH]
        );
        if (expired.length === 0) break;
        const byOrg = new Map<string, string[]>();
        for (const r of expired) byOrg.set(r.org_id, [...(byOrg.get(r.org_id) ?? []), r.id]);
        let n = 0;
        for (const [orgId, ids] of byOrg) n += await deleteSessions(orgId, ids);
        sessions += n;
        if (n === 0) break; // storage is failing; try again next sweep instead of looping
      }
      // Standalone survey answers (no session) expire on their own.
      const responses = await query(
        `DELETE FROM responses r USING organizations o
          WHERE o.id = r.org_id AND r.created_at < $1::timestamptz - make_interval(days => o.retention_days)
          RETURNING r.id`,
        [now]
      );
      const rateLimitRows = await query("DELETE FROM rate_limits WHERE window_start < $1::timestamptz - interval '1 day' RETURNING 1", [now]);
      // Expired or used tokens: team invitations (kept 30 days for the pending list) and reset links.
      await query("DELETE FROM team_invites WHERE expires_at < $1::timestamptz - interval '30 days'", [now]);
      await query("DELETE FROM password_resets WHERE expires_at < $1::timestamptz - interval '1 day'", [now]);
      return { sessions, responses: responses.length, rateLimitRows: rateLimitRows.length };
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [SWEEP_LOCK]);
    }
  } finally {
    client.release();
  }
}
