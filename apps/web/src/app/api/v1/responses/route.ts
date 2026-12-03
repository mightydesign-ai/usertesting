import { sanitizeAnswers } from "@usertest/core";
import { env } from "@/lib/env";
import { HttpError, handle, json, preflight, readJson } from "@/lib/http";
import { RULES, clientIp, limit } from "@/lib/rateLimit";
import { getStudy, isUuid, orgByPublicKey, saveResponse } from "@/lib/repo";
import { verifyUploadToken } from "@/lib/tokens";

export const OPTIONS = preflight;

type Body = {
  /** Snippet survey: the org's public key. */
  key?: string;
  studyId?: string;
  /** Task runner: the post-task questions for this task number. */
  taskIndex?: number;
  answers?: unknown;
  pageUrl?: string;
};

/**
 * Saves survey answers. Snippet surveys authenticate with the public key;
 * post-task answers from the runner authenticate with the session's upload token.
 */
export const POST = handle(async (req: Request) => {
  await limit([RULES.responseIp, clientIp(req.headers)]);
  const body = await readJson<Body>(req, 64 * 1024);
  const pageUrl = typeof body.pageUrl === "string" ? body.pageUrl.slice(0, 2000) : null;
  const header = req.headers.get("authorization") ?? "";

  if (header.startsWith("Bearer ")) {
    const claims = await verifyUploadToken(header.slice(7), env.authSecret);
    if (!claims || !claims.study) throw new HttpError(401, "Invalid upload token");
    await limit([RULES.taskResultSession, claims.sid]);
    const study = await getStudy(claims.org, claims.study);
    if (!study || study.type !== "task") throw new HttpError(404, "Unknown study");
    const taskIndex = Number(body.taskIndex);
    const task = Number.isInteger(taskIndex) ? study.tasks[taskIndex] : undefined;
    if (!task) throw new HttpError(400, "Unknown task");
    const answers = sanitizeAnswers(task.questions, body.answers);
    await saveResponse({ orgId: claims.org, studyId: study.id, sessionId: claims.sid, taskIndex, answers, pageUrl });
    return json({ ok: true }, 201);
  }

  const org = body.key ? await orgByPublicKey(String(body.key)) : undefined;
  if (!org) throw new HttpError(404, "Unknown key");
  if (org.region !== env.region) throw new HttpError(421, `This organization lives in region "${org.region}"`);
  await limit([RULES.responseOrg, org.id]);
  if (!isUuid(body.studyId)) throw new HttpError(400, "studyId is required");
  const study = await getStudy(org.id, body.studyId);
  if (!study || study.type !== "survey" || study.status !== "active") throw new HttpError(404, "No active survey");
  const answers = sanitizeAnswers(study.questions, body.answers);
  await saveResponse({ orgId: org.id, studyId: study.id, sessionId: null, taskIndex: null, answers, pageUrl });
  return json({ ok: true }, 201);
});
