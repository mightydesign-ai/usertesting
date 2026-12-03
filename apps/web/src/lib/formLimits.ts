import "server-only";
import { createHash } from "node:crypto";
import { RateLimitError, limit } from "./rateLimit";

/** Runs the limits and returns a form error instead of throwing when one is exceeded. */
export async function checkLimits(...checks: Parameters<typeof limit>): Promise<string | null> {
  try {
    await limit(...checks);
    return null;
  } catch (err) {
    if (err instanceof RateLimitError) {
      const minutes = Math.ceil(err.retryAfter / 60);
      return `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
    }
    throw err;
  }
}

// Emails are hashed before they're used as a rate-limit key, so the counters table holds no addresses.
export const emailKey = (email: string) => createHash("sha256").update(email).digest("base64url");
