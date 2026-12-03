import { normalizeRecordingConfig, normalizeSurveyConfig } from "@usertest/core";
import { env } from "@/lib/env";
import { HttpError, handle, json, preflight } from "@/lib/http";
import { RULES, clientIp, limit } from "@/lib/rateLimit";
import { activeStudiesForOrg, orgByPublicKey } from "@/lib/repo";

export const OPTIONS = preflight;

/**
 * Called by the snippet on page load. Returns the org's active recording study (if any)
 * and its active surveys. The snippet applies sampling and targeting in the browser.
 */
export const GET = handle(async (req: Request) => {
  await limit([RULES.configIp, clientIp(req.headers)]);
  const key = new URL(req.url).searchParams.get("key") ?? "";
  const org = key ? await orgByPublicKey(key) : undefined;
  if (!org) throw new HttpError(404, "Unknown key");
  if (org.region !== env.region) throw new HttpError(421, `This organization lives in region "${org.region}"`);

  const studies = await activeStudiesForOrg(org.id);
  const recordingStudy = studies.find((s) => s.type === "recording");
  return json({
    recording: recordingStudy ? { studyId: recordingStudy.id, ...normalizeRecordingConfig(recordingStudy.config) } : null,
    surveys: studies
      .filter((s) => s.type === "survey" && s.questions.length > 0)
      .map((s) => ({
        studyId: s.id,
        targeting: normalizeSurveyConfig(s.config).targeting,
        questions: s.questions,
      })),
  });
});
