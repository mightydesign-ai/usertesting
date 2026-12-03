import { gunzipSync } from "node:zlib";
import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { getSession, listChunks } from "@/lib/repo";
import { storage } from "@/lib/storage";

/**
 * Returns a session's recording for the dashboard player (login required, same org only).
 * DOM sessions: one JSON array of rrweb events, sorted by time across all chunks and page loads.
 * Video sessions: the WebM chunks joined in order (MediaRecorder output is a single stream).
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await ctx.params;
  const session = await getSession(user.orgId, id);
  if (!session) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const chunks = await listChunks(user.orgId, id);
  const blobs = await Promise.all(chunks.map((c) => storage().get(c.storage_key)));

  if (session.recording_kind === "video") {
    return new NextResponse(new Uint8Array(Buffer.concat(blobs)), {
      headers: { "Content-Type": "video/webm", "Cache-Control": "private, no-store" },
    });
  }

  const events = blobs
    .flatMap((b) => JSON.parse(gunzipSync(b).toString("utf8")) as { timestamp: number }[])
    .sort((a, b) => a.timestamp - b.timestamp);
  return NextResponse.json(events, { headers: { "Cache-Control": "private, no-store" } });
}
