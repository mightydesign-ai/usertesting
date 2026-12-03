import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { sweepExpired } from "@/lib/retention";

export const dynamic = "force-dynamic";

/**
 * Runs the retention sweep now. For hosts without long-running servers, call it from a cron job:
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<cell>/api/internal/retention
 * Vercel Cron calls it with GET and the same header (see vercel.json). Disabled unless CRON_SECRET is set.
 */
export async function GET(req: Request) {
  return POST(req);
}

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  const ok = b.length >= 32 && a.length === b.length && timingSafeEqual(a, b);
  if (!ok) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(await sweepExpired());
}
