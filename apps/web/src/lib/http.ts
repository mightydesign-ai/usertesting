import "server-only";
import { NextResponse } from "next/server";
import { env } from "./env";
import { verifyUploadToken, type UploadClaims } from "./tokens";

/**
 * Public ingest endpoints are called from customers' sites, so they allow any origin.
 * They never use cookies; access comes from the public key or a per-session upload token.
 */
export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": "Retry-After",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};

export function preflight() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: CORS_HEADERS });
}

export function error(message: string, status = 400, headers: Record<string, string> = {}) {
  return NextResponse.json({ error: message }, { status, headers: { ...CORS_HEADERS, ...headers } });
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly headers: Record<string, string> = {}
  ) {
    super(message);
  }
}

/** Reads the request body with a hard size cap, without trusting Content-Length. */
export async function readBody(req: Request, maxBytes: number): Promise<Buffer> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new HttpError(413, "Body too large");
  if (!req.body) return Buffer.alloc(0);
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new HttpError(413, "Body too large");
    }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

export async function readJson<T = unknown>(req: Request, maxBytes = 256 * 1024): Promise<T> {
  const body = await readBody(req, maxBytes);
  try {
    return JSON.parse(body.toString("utf8")) as T;
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
}

export async function uploadClaims(req: Request): Promise<UploadClaims> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const claims = token ? await verifyUploadToken(token, env.authSecret) : null;
  if (!claims) throw new HttpError(401, "Missing or invalid upload token");
  return claims;
}

/** Wraps a route handler so HttpErrors become JSON responses with CORS headers. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      if (err instanceof HttpError) return error(err.message, err.status, err.headers);
      if (err instanceof Error && err.name === "ValidationError") return error(err.message, 400);
      console.error(err);
      return error("Internal error", 500);
    }
  };
}
