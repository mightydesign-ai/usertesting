import { clampNumber } from "@usertest/core";
import { HttpError, handle, json, preflight, readJson, uploadClaims } from "@/lib/http";
import { RULES, clientIp, limit } from "@/lib/rateLimit";
import { getStudy, saveTaskResult } from "@/lib/repo";

export const OPTIONS = preflight;

type Body = { taskIndex?: number; outcome?: string; durationMs?: number };

/** Records whether the tester completed a task, and how long it took. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const claims = await uploadClaims(req);
  if (claims.sid !== id || !claims.study) throw new HttpError(403, "Token is for a different session");
  await limit([RULES.taskResultSession, id]);

  const body = await readJson<Body>(req, 4 * 1024);
  const study = await getStudy(claims.org, claims.study);
  if (!study || study.type !== "task") throw new HttpError(404, "Unknown study");

  const taskIndex = Number(body.taskIndex);
  if (!Number.isInteger(taskIndex) || taskIndex < 0 || taskIndex >= study.tasks.length) throw new HttpError(400, "Unknown task");
  if (body.outcome !== "success" && body.outcome !== "fail" && body.outcome !== "skip") throw new HttpError(400, "Unknown outcome");

  await saveTaskResult({
    orgId: claims.org,
    studyId: study.id,
    sessionId: id,
    taskIndex,
    outcome: body.outcome,
    durationMs: clampNumber(body.durationMs, 0, 24 * 60 * 60 * 1000, 0),
  });
  return json({ ok: true });
});
