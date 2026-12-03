import { HttpError, handle, json, preflight, uploadClaims } from "@/lib/http";
import { endSession } from "@/lib/repo";

export const OPTIONS = preflight;

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const claims = await uploadClaims(req);
  if (claims.sid !== id) throw new HttpError(403, "Token is for a different session");
  await endSession(claims.org, id);
  return json({ ok: true });
});
