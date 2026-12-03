import { NextResponse } from "next/server";
import { one } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Health check for the load balancer and uptime monitors: 200 when the app can reach its database,
 * 503 otherwise. Reveals nothing beyond the region name and the app version.
 */
export async function GET() {
  const body = { region: process.env.REGION ?? null, version: process.env.APP_VERSION ?? "dev" };
  try {
    await one("SELECT 1");
    return NextResponse.json({ ok: true, ...body }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false, ...body }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
