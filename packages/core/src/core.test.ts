import { describe, expect, it } from "vitest";
import {
  bucket,
  clampTargeting,
  inSample,
  matchesTargeting,
  normalizeMasking,
  normalizeRecordingConfig,
  normalizeTaskConfig,
  sanitizeAnswers,
  sanitizeQuestions,
  sanitizeTasks,
  toSurveyJson,
  type Question,
} from "./index";

const questions: Question[] = [
  { id: "nps", type: "nps", title: "Recommend?", required: true },
  { id: "why", type: "single", title: "Why?", required: false, choices: ["Price", "Speed"] },
  { id: "tags", type: "multi", title: "Tags", required: false, choices: ["A", "B", "C"] },
  { id: "note", type: "text", title: "Anything else?", required: false },
  { id: "ok", type: "yesno", title: "Did it work?", required: false },
  { id: "stars", type: "rating", title: "Rate it", required: false },
];

describe("sanitizeQuestions", () => {
  it("keeps valid questions and trims input", () => {
    const out = sanitizeQuestions([{ id: "a", type: "single", title: "  Pick  ", required: 1, choices: [" x ", "", "y"] }]);
    expect(out).toEqual([{ id: "a", type: "single", title: "Pick", required: true, choices: ["x", "y"] }]);
  });

  it("rejects unknown types, empty titles and too few choices", () => {
    expect(() => sanitizeQuestions([{ type: "evil", title: "x" }])).toThrow(/unknown type/);
    expect(() => sanitizeQuestions([{ type: "text", title: " " }])).toThrow(/needs a title/);
    expect(() => sanitizeQuestions([{ type: "single", title: "x", choices: ["only"] }])).toThrow(/two choices/);
    expect(() => sanitizeQuestions("nope")).toThrow(/list/);
  });

  it("makes ids safe and unique", () => {
    const out = sanitizeQuestions([
      { id: "<script>", type: "text", title: "a" },
      { id: "script", type: "text", title: "b" },
    ]);
    expect(out.map((q) => q.id)).toEqual(["script", "script_2"]);
  });
});

describe("toSurveyJson", () => {
  it("maps every question type to a SurveyJS element", () => {
    const json = toSurveyJson(questions);
    const types = json.pages[0].elements.map((e) => e.type);
    expect(types).toEqual(["rating", "radiogroup", "checkbox", "comment", "boolean", "rating"]);
    expect(json.pages[0].elements[0]).toMatchObject({ name: "nps", rateMin: 0, rateMax: 10, isRequired: true });
  });
});

describe("sanitizeAnswers", () => {
  it("accepts valid answers and drops unknown keys", () => {
    const out = sanitizeAnswers(questions, { nps: 9, why: "Price", tags: ["A", "C"], note: "hi", ok: true, stars: 5, extra: "x" });
    expect(out).toEqual({ nps: 9, why: "Price", tags: ["A", "C"], note: "hi", ok: true, stars: 5 });
  });

  it("rejects missing required answers and out-of-range values", () => {
    expect(() => sanitizeAnswers(questions, {})).toThrow(/required/);
    expect(() => sanitizeAnswers(questions, { nps: 11 })).toThrow(/out of range/);
    expect(() => sanitizeAnswers(questions, { nps: 5, stars: 0 })).toThrow(/out of range/);
    expect(() => sanitizeAnswers(questions, { nps: 5, why: "Other" })).toThrow(/unknown choice/);
    expect(() => sanitizeAnswers(questions, { nps: 5, tags: ["Z"] })).toThrow(/unknown choice/);
    expect(() => sanitizeAnswers(questions, [])).toThrow(/object/);
  });

  it("caps long text", () => {
    const out = sanitizeAnswers(questions, { nps: 1, note: "x".repeat(10000) });
    expect((out.note as string).length).toBe(5000);
  });
});

describe("targeting and sampling", () => {
  it("buckets are stable and spread across 0–99", () => {
    expect(bucket("v1", "s1")).toBe(bucket("v1", "s1"));
    const seen = new Set(Array.from({ length: 2000 }, (_, i) => bucket(`v${i}`, "s")));
    expect(seen.size).toBeGreaterThan(90);
  });

  it("respects 0% and 100%", () => {
    expect(inSample("v", "s", 0)).toBe(false);
    expect(inSample("v", "s", 100)).toBe(true);
  });

  it("roughly matches the percentage", () => {
    const n = Array.from({ length: 5000 }, (_, i) => inSample(`visitor-${i}`, "study", 30)).filter(Boolean).length;
    expect(n / 5000).toBeGreaterThan(0.25);
    expect(n / 5000).toBeLessThan(0.35);
  });

  it("matches URLs", () => {
    const t = clampTargeting({ urlContains: "/pricing", percent: 100 });
    expect(matchesTargeting(t, "https://x.com/pricing?a=1", "v", "s")).toBe(true);
    expect(matchesTargeting(t, "https://x.com/", "v", "s")).toBe(false);
  });

  it("clamps bad numbers", () => {
    expect(clampTargeting({ delaySeconds: -5, percent: 500 })).toEqual({ urlContains: "", delaySeconds: 0, percent: 100 });
    expect(clampTargeting({ delaySeconds: Number.NaN })).toMatchObject({ delaySeconds: 5 });
  });
});

describe("study config", () => {
  it("masks inputs by default and requires consent by default", () => {
    expect(normalizeMasking(undefined).maskAllInputs).toBe(true);
    expect(normalizeRecordingConfig(undefined)).toMatchObject({ consentMode: "required", sampleRate: 100 });
  });

  it("only allows http(s) start URLs", () => {
    expect(() => normalizeTaskConfig({ startUrl: "javascript:alert(1)" })).toThrow(/http/);
    expect(normalizeTaskConfig({ startUrl: "https://a.com", captureMode: "screen" })).toMatchObject({ captureMode: "screen" });
  });

  it("validates tasks", () => {
    expect(() => sanitizeTasks([{ title: "" }])).toThrow(/needs a title/);
    expect(sanitizeTasks([{ title: "T", questions: [] }])[0]).toMatchObject({ title: "T", instructions: "", questions: [] });
  });
});
