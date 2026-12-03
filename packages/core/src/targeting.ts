import type { Targeting } from "./types";

/**
 * Stable 0–99 bucket for a visitor and a study, so the same visitor
 * gets the same answer for "should I see this?" on every page load.
 */
export function bucket(visitorId: string, studyId: string): number {
  let h = 2166136261;
  const s = `${visitorId}:${studyId}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 100;
}

export function inSample(visitorId: string, studyId: string, percent: number): boolean {
  const p = Math.max(0, Math.min(100, percent));
  return bucket(visitorId, studyId) < p;
}

export function matchesTargeting(t: Targeting, url: string, visitorId: string, studyId: string): boolean {
  if (t.urlContains && !url.includes(t.urlContains)) return false;
  return inSample(visitorId, studyId, t.percent);
}

export function clampTargeting(input: Partial<Targeting> | undefined): Targeting {
  return {
    urlContains: String(input?.urlContains ?? "").slice(0, 300),
    delaySeconds: clampNumber(input?.delaySeconds, 0, 600, 5),
    percent: clampNumber(input?.percent, 0, 100, 100),
  };
}

export function clampNumber(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}
