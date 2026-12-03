import { env } from "@/lib/env";
import { HttpError, handle, json, preflight, readJson } from "@/lib/http";
import { RULES, clientIp, limit } from "@/lib/rateLimit";
import { createSession, getStudy, inviteForRunner, isUuid, orgByPublicKey } from "@/lib/repo";
import { signUploadToken } from "@/lib/tokens";

export const OPTIONS = preflight;

type Body = {
  /** Snippet: the org's public key plus the active recording study. */
  key?: string;
  studyId?: string;
  /** Task runner: the invite token from the tester's link. */
  invite?: string;
  kind?: "rrweb_dom" | "video";
  pageUrl?: string;
};

/** Starts a recording session and returns an upload token that can only write to it. */
export const POST = handle(async (req: Request) => {
  await limit([RULES.sessionStartIp, clientIp(req.headers)]);
  const body = await readJson<Body>(req, 8 * 1024);
  const kind = body.kind === "video" ? "video" : "rrweb_dom";
  const pageUrl = typeof body.pageUrl === "string" ? body.pageUrl.slice(0, 2000) : null;
  const userAgent = req.headers.get("user-agent")?.slice(0, 500) ?? null;

  let orgId: string;
  let region: string;
  let studyId: string | null = null;
  let inviteId: string | null = null;

  if (body.invite) {
    const invite = await inviteForRunner(String(body.invite));
    if (!invite) throw new HttpError(404, "This test link is not active");
    orgId = invite.org_id;
    region = invite.region;
    studyId = invite.study_id;
    inviteId = invite.invite_id;
  } else if (body.key) {
    const org = await orgByPublicKey(String(body.key));
    if (!org) throw new HttpError(404, "Unknown key");
    if (kind !== "rrweb_dom") throw new HttpError(400, "The snippet records DOM sessions only");
    if (!isUuid(body.studyId)) throw new HttpError(400, "studyId is required");
    const study = await getStudy(org.id, body.studyId);
    if (!study || study.type !== "recording" || study.status !== "active") throw new HttpError(404, "No active recording study");
    orgId = org.id;
    region = org.region;
    studyId = study.id;
  } else {
    throw new HttpError(400, "key or invite is required");
  }

  if (region !== env.region) throw new HttpError(421, `This organization lives in region "${region}"`);
  await limit([RULES.sessionStartOrg, orgId]);

  const session = await createSession({ orgId, studyId, inviteId, kind, pageUrl, userAgent });
  const token = await signUploadToken({ sid: session.id, org: orgId, study: studyId }, env.authSecret);
  return json({ sessionId: session.id, token }, 201);
});
