import "server-only";
import { one } from "./db";
import { HttpError } from "./http";

/**
 * Fixed-window rate limits kept in Postgres, so every app instance in a region shares the same counts
 * without extra infrastructure. Each call is one upsert. If volume outgrows this, swap in Redis behind
 * the same `limit()` function.
 */

export type Rule = { name: string; max: number; windowSeconds: number };

/** Default limits. Each can be overridden with RATE_LIMIT_<NAME>=<max>, e.g. RATE_LIMIT_SESSION_START_IP=60. */
export const RULES = {
  // Snippet config is fetched on every page view, so it is limited per visitor IP only.
  configIp: { name: "config_ip", max: 120, windowSeconds: 60 },
  sessionStartIp: { name: "session_start_ip", max: 30, windowSeconds: 60 },
  sessionStartOrg: { name: "session_start_org", max: 1200, windowSeconds: 60 },
  // A recording sends a chunk every 5 seconds, or sooner on very busy pages (about 12 to 30 a minute).
  chunkSession: { name: "chunk_session", max: 120, windowSeconds: 60 },
  chunkIp: { name: "chunk_ip", max: 600, windowSeconds: 60 },
  responseIp: { name: "response_ip", max: 20, windowSeconds: 60 },
  responseOrg: { name: "response_org", max: 600, windowSeconds: 60 },
  taskResultSession: { name: "task_result_session", max: 60, windowSeconds: 60 },
  loginIp: { name: "login_ip", max: 20, windowSeconds: 300 },
  loginEmail: { name: "login_email", max: 10, windowSeconds: 900 },
  signupIp: { name: "signup_ip", max: 5, windowSeconds: 3600 },
  forgotIp: { name: "forgot_ip", max: 10, windowSeconds: 3600 },
  forgotEmail: { name: "forgot_email", max: 3, windowSeconds: 3600 },
  // Token pages: guessing a 32-byte token is hopeless, but this also caps password guesses on join.
  tokenIp: { name: "token_ip", max: 20, windowSeconds: 900 },
  joinInvite: { name: "join_invite", max: 10, windowSeconds: 900 },
  teamInviteOrg: { name: "team_invite_org", max: 30, windowSeconds: 3600 },
  testerEmailOrg: { name: "tester_email_org", max: 200, windowSeconds: 3600 },
} satisfies Record<string, Rule>;

function maxFor(rule: Rule) {
  const override = Number(process.env[`RATE_LIMIT_${rule.name.toUpperCase()}`]);
  return Number.isInteger(override) && override > 0 ? override : rule.max;
}

export function windowStart(now: number, windowSeconds: number) {
  const size = windowSeconds * 1000;
  return Math.floor(now / size) * size;
}

/** Counts one hit and returns whether it is allowed, plus seconds until the window resets. */
export async function hit(rule: Rule, key: string, now = Date.now()): Promise<{ allowed: boolean; retryAfter: number }> {
  if (process.env.RATE_LIMITS === "off") return { allowed: true, retryAfter: 0 };
  const start = windowStart(now, rule.windowSeconds);
  const row = await one<{ count: number }>(
    `INSERT INTO rate_limits (bucket, window_start, count) VALUES ($1, to_timestamp($2 / 1000.0), 1)
     ON CONFLICT (bucket, window_start) DO UPDATE SET count = rate_limits.count + 1
     RETURNING count`,
    [`${rule.name}:${key}`, start]
  );
  const retryAfter = Math.max(1, Math.ceil((start + rule.windowSeconds * 1000 - now) / 1000));
  return { allowed: (row?.count ?? 0) <= maxFor(rule), retryAfter };
}

export class RateLimitError extends HttpError {
  constructor(public readonly retryAfter: number) {
    super(429, "Too many requests. Try again shortly.", { "Retry-After": String(retryAfter) });
  }
}

/** Throws a 429 when any of the given limits is exceeded. Every limit is counted, even after one fails. */
export async function limit(...checks: [Rule, string | null | undefined][]) {
  const results = await Promise.all(checks.filter(([, key]) => key).map(([rule, key]) => hit(rule, key!)));
  const blocked = results.filter((r) => !r.allowed);
  if (blocked.length) throw new RateLimitError(Math.max(...blocked.map((r) => r.retryAfter)));
}

/**
 * The visitor's IP address, read from the header set by the load balancer in front of the app.
 * Set TRUSTED_IP_HEADER (for example "x-forwarded-for" or "cf-connecting-ip") only when a proxy you
 * control always sets it; otherwise visitors could forge it. Without it, per-IP limits are skipped
 * and only the per-organization and per-session limits apply.
 */
export function clientIp(headers: Headers): string | null {
  const name = process.env.TRUSTED_IP_HEADER?.trim().toLowerCase();
  if (!name) return null;
  const value = headers.get(name);
  if (!value) return null;
  // X-Forwarded-For lists every hop, and only the entries our own proxies appended can be trusted.
  // TRUSTED_PROXY_HOPS is how many proxies we run in front of the app (default 1).
  const parts = value.split(",").map((p) => p.trim()).filter(Boolean);
  const hops = Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS) || 1);
  const ip = name === "x-forwarded-for" ? parts[Math.max(0, parts.length - hops)] : parts[0];
  return ip ? ip.slice(0, 64) : null;
}
