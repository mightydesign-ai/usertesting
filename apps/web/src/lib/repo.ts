import "server-only";
import { randomBytes } from "node:crypto";
import type pg from "pg";
import type { Question, StudyStatus, StudyType, Task } from "@usertest/core";
import { one, pool, query } from "./db";

/**
 * Data access. Every function that touches tenant data takes the orgId and filters on it,
 * so a bug in a page or route can't read another organization's rows by guessing an id.
 */

export type StudyRow = {
  id: string;
  org_id: string;
  type: StudyType;
  name: string;
  status: StudyStatus;
  config: Record<string, unknown>;
  questions: Question[];
  tasks: Task[];
  created_at: Date;
  updated_at: Date;
};

export type SessionRow = {
  id: string;
  org_id: string;
  study_id: string | null;
  invite_id: string | null;
  platform: string;
  recording_kind: "rrweb_dom" | "video" | "none";
  page_url: string | null;
  user_agent: string | null;
  chunk_count: number;
  bytes: string;
  started_at: Date;
  last_seen_at: Date;
  ended_at: Date | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

export function randomToken(bytes = 18) {
  return randomBytes(bytes).toString("base64url");
}

// ---------- Organizations and users ----------

export async function createOrgWithOwner(input: { orgName: string; region: string; email: string; passwordHash: string }) {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const org = (
      await client.query<{ id: string }>(
        "INSERT INTO organizations (name, region, public_key) VALUES ($1, $2, $3) RETURNING id",
        [input.orgName, input.region, `pk_${randomToken(12)}`]
      )
    ).rows[0];
    const user = (
      await client.query<{ id: string }>("INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id", [
        input.email,
        input.passwordHash,
      ])
    ).rows[0];
    await client.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, 'owner')", [org.id, user.id]);
    await client.query("COMMIT");
    return { orgId: org.id, userId: user.id };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function findUserForLogin(email: string) {
  return one<{ id: string; password_hash: string; org_id: string }>(
    `SELECT u.id, u.password_hash, m.org_id
       FROM users u JOIN memberships m ON m.user_id = u.id
      WHERE u.email = $1
      ORDER BY m.org_id LIMIT 1`,
    [email]
  );
}

export async function setRetentionDays(orgId: string, days: number) {
  await query("UPDATE organizations SET retention_days = $2 WHERE id = $1", [orgId, days]);
}

export async function orgByPublicKey(publicKey: string) {
  return one<{ id: string; region: string }>("SELECT id, region FROM organizations WHERE public_key = $1", [publicKey]);
}

// ---------- Studies ----------

export async function listStudies(orgId: string) {
  return query<StudyRow & { session_count: string; response_count: string }>(
    `SELECT s.*,
            (SELECT count(*) FROM sessions x WHERE x.org_id = s.org_id AND x.study_id = s.id) AS session_count,
            (SELECT count(*) FROM responses r WHERE r.org_id = s.org_id AND r.study_id = s.id) AS response_count
       FROM studies s WHERE s.org_id = $1 ORDER BY s.created_at DESC`,
    [orgId]
  );
}

export async function getStudy(orgId: string, studyId: string) {
  if (!isUuid(studyId)) return undefined;
  return one<StudyRow>("SELECT * FROM studies WHERE org_id = $1 AND id = $2", [orgId, studyId]);
}

export async function createStudy(orgId: string, input: { type: StudyType; name: string; config: unknown; questions: Question[]; tasks: Task[] }) {
  return one<{ id: string }>(
    "INSERT INTO studies (org_id, type, name, config, questions, tasks) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
    [orgId, input.type, input.name, JSON.stringify(input.config), JSON.stringify(input.questions), JSON.stringify(input.tasks)]
  );
}

export async function updateStudy(
  orgId: string,
  studyId: string,
  input: { name: string; status: StudyStatus; config: unknown; questions: Question[]; tasks: Task[] }
) {
  await query(
    `UPDATE studies SET name = $3, status = $4, config = $5, questions = $6, tasks = $7, updated_at = now()
      WHERE org_id = $1 AND id = $2`,
    [orgId, studyId, input.name, input.status, JSON.stringify(input.config), JSON.stringify(input.questions), JSON.stringify(input.tasks)]
  );
}

export async function activeStudiesForOrg(orgId: string) {
  return query<StudyRow>("SELECT * FROM studies WHERE org_id = $1 AND status = 'active' AND type IN ('recording', 'survey')", [orgId]);
}

// ---------- Invites ----------

export async function createInvite(orgId: string, studyId: string, label: string | null) {
  return one<{ token: string }>(
    "INSERT INTO invites (org_id, study_id, token, label) VALUES ($1, $2, $3, $4) RETURNING token",
    [orgId, studyId, `inv_${randomToken(18)}`, label]
  );
}

export async function listInvites(orgId: string, studyId: string) {
  return query<{ id: string; token: string; label: string | null; created_at: Date; session_count: string }>(
    `SELECT i.id, i.token, i.label, i.created_at,
            (SELECT count(*) FROM sessions s WHERE s.org_id = i.org_id AND s.invite_id = i.id) AS session_count
       FROM invites i WHERE i.org_id = $1 AND i.study_id = $2 ORDER BY i.created_at DESC`,
    [orgId, studyId]
  );
}

/** Looks up an invite for the public task runner. Only active task studies are returned. */
export async function inviteForRunner(token: string) {
  return one<{
    invite_id: string;
    org_id: string;
    region: string;
    study_id: string;
    study_name: string;
    org_name: string;
    config: Record<string, unknown>;
    tasks: Task[];
  }>(
    `SELECT i.id AS invite_id, i.org_id, o.region, o.name AS org_name, s.id AS study_id, s.name AS study_name, s.config, s.tasks
       FROM invites i JOIN studies s ON s.id = i.study_id AND s.org_id = i.org_id JOIN organizations o ON o.id = i.org_id
      WHERE i.token = $1 AND s.type = 'task' AND s.status = 'active'`,
    [token]
  );
}

// ---------- Sessions and chunks ----------

export async function createSession(input: {
  orgId: string;
  studyId: string | null;
  inviteId: string | null;
  kind: "rrweb_dom" | "video";
  pageUrl: string | null;
  userAgent: string | null;
}) {
  return (await one<{ id: string }>(
    `INSERT INTO sessions (org_id, study_id, invite_id, recording_kind, page_url, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [input.orgId, input.studyId, input.inviteId, input.kind, input.pageUrl, input.userAgent]
  ))!;
}

export async function sessionForUpload(orgId: string, sessionId: string) {
  return one<{ id: string; recording_kind: string; ended_at: Date | null; bytes: string }>(
    "SELECT id, recording_kind, ended_at, bytes FROM sessions WHERE org_id = $1 AND id = $2",
    [orgId, sessionId]
  );
}

/** Reserves the next chunk number atomically, so concurrent uploads from several tabs never collide. */
export async function reserveChunk(orgId: string, sessionId: string, bytes: number, maxSessionBytes: number) {
  return one<{ seq: number }>(
    `UPDATE sessions SET chunk_count = chunk_count + 1, bytes = bytes + $3, last_seen_at = now()
      WHERE org_id = $1 AND id = $2 AND ended_at IS NULL AND bytes + $3 <= $4
      RETURNING chunk_count - 1 AS seq`,
    [orgId, sessionId, bytes, maxSessionBytes]
  );
}

export async function saveChunk(sessionId: string, seq: number, key: string, bytes: number) {
  await query("INSERT INTO recording_chunks (session_id, seq, storage_key, bytes) VALUES ($1, $2, $3, $4)", [sessionId, seq, key, bytes]);
}

export async function endSession(orgId: string, sessionId: string) {
  await query("UPDATE sessions SET ended_at = coalesce(ended_at, now()) WHERE org_id = $1 AND id = $2", [orgId, sessionId]);
}

export async function listSessions(orgId: string, studyId?: string) {
  const params: unknown[] = [orgId];
  let where = "s.org_id = $1";
  if (studyId) {
    params.push(studyId);
    where += " AND s.study_id = $2";
  }
  return query<SessionRow & { study_name: string | null }>(
    `SELECT s.*, st.name AS study_name FROM sessions s LEFT JOIN studies st ON st.id = s.study_id AND st.org_id = s.org_id
      WHERE ${where} ORDER BY s.started_at DESC LIMIT 200`,
    params
  );
}

export async function getSession(orgId: string, sessionId: string) {
  if (!isUuid(sessionId)) return undefined;
  return one<SessionRow & { study_name: string | null; study_type: StudyType | null; tasks: Task[] | null }>(
    `SELECT s.*, st.name AS study_name, st.type AS study_type, st.tasks
       FROM sessions s LEFT JOIN studies st ON st.id = s.study_id AND st.org_id = s.org_id
      WHERE s.org_id = $1 AND s.id = $2`,
    [orgId, sessionId]
  );
}

export async function listChunks(orgId: string, sessionId: string) {
  return query<{ seq: number; storage_key: string }>(
    `SELECT c.seq, c.storage_key FROM recording_chunks c JOIN sessions s ON s.id = c.session_id
      WHERE s.org_id = $1 AND c.session_id = $2 ORDER BY c.seq`,
    [orgId, sessionId]
  );
}

// ---------- Answers and task results ----------

export async function saveResponse(input: {
  orgId: string;
  studyId: string;
  sessionId: string | null;
  taskIndex: number | null;
  answers: Record<string, unknown>;
  pageUrl: string | null;
}) {
  await query(
    "INSERT INTO responses (org_id, study_id, session_id, task_index, answers, page_url) VALUES ($1, $2, $3, $4, $5, $6)",
    [input.orgId, input.studyId, input.sessionId, input.taskIndex, JSON.stringify(input.answers), input.pageUrl]
  );
}

export async function listResponses(orgId: string, studyId: string) {
  return query<{ id: string; session_id: string | null; task_index: number | null; answers: Record<string, unknown>; page_url: string | null; created_at: Date }>(
    "SELECT id, session_id, task_index, answers, page_url, created_at FROM responses WHERE org_id = $1 AND study_id = $2 ORDER BY created_at DESC LIMIT 500",
    [orgId, studyId]
  );
}

export async function responsesForSession(orgId: string, sessionId: string) {
  return query<{ task_index: number | null; answers: Record<string, unknown>; created_at: Date }>(
    "SELECT task_index, answers, created_at FROM responses WHERE org_id = $1 AND session_id = $2 ORDER BY created_at",
    [orgId, sessionId]
  );
}

export async function saveTaskResult(input: {
  orgId: string;
  studyId: string;
  sessionId: string;
  taskIndex: number;
  outcome: "success" | "fail" | "skip";
  durationMs: number;
}) {
  await query(
    `INSERT INTO task_results (org_id, study_id, session_id, task_index, outcome, duration_ms) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (session_id, task_index) DO UPDATE SET outcome = EXCLUDED.outcome, duration_ms = EXCLUDED.duration_ms`,
    [input.orgId, input.studyId, input.sessionId, input.taskIndex, input.outcome, input.durationMs]
  );
}

export async function taskResultsForSession(orgId: string, sessionId: string) {
  return query<{ task_index: number; outcome: string; duration_ms: number }>(
    "SELECT task_index, outcome, duration_ms FROM task_results WHERE org_id = $1 AND session_id = $2 ORDER BY task_index",
    [orgId, sessionId]
  );
}

export async function taskSummary(orgId: string, studyId: string) {
  return query<{ task_index: number; total: string; successes: string; avg_ms: string | null }>(
    `SELECT task_index, count(*) AS total, count(*) FILTER (WHERE outcome = 'success') AS successes, avg(duration_ms)::int AS avg_ms
       FROM task_results WHERE org_id = $1 AND study_id = $2 GROUP BY task_index ORDER BY task_index`,
    [orgId, studyId]
  );
}

export type { pg };
