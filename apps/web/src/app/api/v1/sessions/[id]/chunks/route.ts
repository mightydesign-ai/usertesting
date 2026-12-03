import { gzipSync } from "node:zlib";
import { HttpError, handle, json, preflight, readBody, uploadClaims } from "@/lib/http";
import { RULES, clientIp, limit } from "@/lib/rateLimit";
import { reserveChunk, saveChunk, sessionForUpload } from "@/lib/repo";
import { chunkKey, storage } from "@/lib/storage";

export const OPTIONS = preflight;

const MAX_DOM_CHUNK = 5 * 1024 * 1024;
const MAX_VIDEO_CHUNK = 25 * 1024 * 1024;
const MAX_DOM_SESSION = 200 * 1024 * 1024;
const MAX_VIDEO_SESSION = 2 * 1024 * 1024 * 1024;

/**
 * Appends one chunk to a session.
 * DOM sessions send a JSON array of rrweb events; video sessions send a WebM blob from MediaRecorder.
 */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const claims = await uploadClaims(req);
  if (claims.sid !== id) throw new HttpError(403, "Token is for a different session");
  await limit([RULES.chunkSession, id], [RULES.chunkIp, clientIp(req.headers)]);

  const session = await sessionForUpload(claims.org, id);
  if (!session) throw new HttpError(404, "Unknown session");
  if (session.ended_at) throw new HttpError(409, "Session has ended");

  const isVideo = session.recording_kind === "video";
  const raw = await readBody(req, isVideo ? MAX_VIDEO_CHUNK : MAX_DOM_CHUNK);
  if (raw.length === 0) throw new HttpError(400, "Empty chunk");

  let stored: Buffer;
  if (isVideo) {
    stored = raw;
  } else {
    let events: unknown;
    try {
      events = JSON.parse(raw.toString("utf8"));
    } catch {
      throw new HttpError(400, "Chunk must be a JSON array of events");
    }
    if (!Array.isArray(events) || events.some((e) => typeof e !== "object" || e === null || typeof (e as { timestamp?: unknown }).timestamp !== "number")) {
      throw new HttpError(400, "Chunk must be a JSON array of events");
    }
    stored = gzipSync(raw);
  }

  const reserved = await reserveChunk(claims.org, id, stored.length, isVideo ? MAX_VIDEO_SESSION : MAX_DOM_SESSION);
  if (!reserved) throw new HttpError(413, "Session is full or has ended");

  const key = chunkKey(claims.org, id, reserved.seq, isVideo ? "webm" : "json.gz");
  await storage().put(key, stored, isVideo ? "video/webm" : "application/gzip");
  await saveChunk(id, reserved.seq, key, stored.length);
  return json({ seq: reserved.seq }, 201);
});
