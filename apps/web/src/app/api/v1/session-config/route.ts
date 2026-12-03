import { normalizeTaskConfig } from "@usertest/core";
import { HttpError, handle, json, preflight, uploadClaims } from "@/lib/http";
import { RULES, clientIp, limit } from "@/lib/rateLimit";
import { getStudy } from "@/lib/repo";

export const OPTIONS = preflight;

/**
 * Snippet mode for task tests: the runner opens the customer's site with an upload token in the URL hash.
 * The snippet calls this to get the study's masking rules before recording into that session.
 */
export const GET = handle(async (req: Request) => {
  const claims = await uploadClaims(req);
  if (!claims.study) throw new HttpError(404, "No study for this session");
  await limit([RULES.taskResultSession, claims.sid]);
  const study = await getStudy(claims.org, claims.study);
  if (!study || study.type !== "task" || study.status !== "active") throw new HttpError(404, "This test is not active");
  const config = normalizeTaskConfig(study.config);
  return json({ sessionId: claims.sid, masking: config.masking });
});
