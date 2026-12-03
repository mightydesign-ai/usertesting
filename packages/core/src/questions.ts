import { ValidationError } from "./errors";
import type { Question, QuestionType } from "./types";

export const QUESTION_TYPES: { type: QuestionType; label: string }[] = [
  { type: "nps", label: "NPS (0–10)" },
  { type: "rating", label: "Rating (1–5)" },
  { type: "single", label: "Single choice" },
  { type: "multi", label: "Multiple choice" },
  { type: "text", label: "Open text" },
  { type: "yesno", label: "Yes / no" },
];

const MAX_QUESTIONS = 30;
const MAX_TITLE = 500;
const MAX_CHOICES = 20;
const MAX_CHOICE = 200;

/**
 * Validates untrusted editor input and returns clean questions.
 * Throws with a readable message when the input is not usable.
 */
export function sanitizeQuestions(input: unknown): Question[] {
  if (!Array.isArray(input)) throw new ValidationError("Questions must be a list");
  if (input.length > MAX_QUESTIONS) throw new ValidationError(`At most ${MAX_QUESTIONS} questions`);
  const allowed = new Set(QUESTION_TYPES.map((t) => t.type));
  const seen = new Set<string>();
  return input.map((raw, i) => {
    const q = raw as Partial<Question>;
    if (!q || typeof q !== "object") throw new ValidationError(`Question ${i + 1} is not valid`);
    if (!q.type || !allowed.has(q.type)) throw new ValidationError(`Question ${i + 1} has an unknown type`);
    const title = String(q.title ?? "").trim().slice(0, MAX_TITLE);
    if (!title) throw new ValidationError(`Question ${i + 1} needs a title`);
    let id = String(q.id ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || `q${i + 1}`;
    while (seen.has(id)) id = `${id}_${i + 1}`;
    seen.add(id);
    const clean: Question = { id, type: q.type, title, required: Boolean(q.required) };
    if (q.type === "single" || q.type === "multi") {
      const choices = (Array.isArray(q.choices) ? q.choices : [])
        .map((c) => String(c).trim().slice(0, MAX_CHOICE))
        .filter(Boolean)
        .slice(0, MAX_CHOICES);
      if (choices.length < 2) throw new ValidationError(`Question ${i + 1} needs at least two choices`);
      clean.choices = choices;
    }
    return clean;
  });
}

/** Converts our simple question list into a SurveyJS survey definition. */
export function toSurveyJson(questions: Question[], options: { title?: string; completeText?: string } = {}) {
  return {
    title: options.title,
    showQuestionNumbers: "off",
    completeText: options.completeText ?? "Send",
    completedHtml: "<p>Thanks for your feedback!</p>",
    pages: [
      {
        name: "page1",
        elements: questions.map((q) => toElement(q)),
      },
    ],
  };
}

function toElement(q: Question): Record<string, unknown> {
  const base = { name: q.id, title: q.title, isRequired: q.required };
  switch (q.type) {
    case "nps":
      return {
        ...base,
        type: "rating",
        rateMin: 0,
        rateMax: 10,
        displayMode: "buttons",
        minRateDescription: "Not likely",
        maxRateDescription: "Very likely",
      };
    case "rating":
      return { ...base, type: "rating", rateMin: 1, rateMax: 5, displayMode: "buttons" };
    case "single":
      return { ...base, type: "radiogroup", choices: q.choices ?? [] };
    case "multi":
      return { ...base, type: "checkbox", choices: q.choices ?? [] };
    case "text":
      return { ...base, type: "comment", maxLength: 5000 };
    case "yesno":
      return { ...base, type: "boolean", labelTrue: "Yes", labelFalse: "No", renderAs: "radio" };
  }
}

/** Validates submitted answers against the question list: drops unknown keys and caps sizes. */
export function sanitizeAnswers(questions: Question[], input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ValidationError("Answers must be an object");
  const raw = input as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const q of questions) {
    const v = raw[q.id];
    if (v === undefined || v === null || v === "") {
      if (q.required) throw new ValidationError(`"${q.title}" is required`);
      continue;
    }
    switch (q.type) {
      case "nps":
      case "rating": {
        const n = Number(v);
        const [min, max] = q.type === "nps" ? [0, 10] : [1, 5];
        if (!Number.isInteger(n) || n < min || n > max) throw new ValidationError(`"${q.title}" is out of range`);
        out[q.id] = n;
        break;
      }
      case "single":
        if (!q.choices?.includes(String(v))) throw new ValidationError(`"${q.title}" has an unknown choice`);
        out[q.id] = String(v);
        break;
      case "multi": {
        const list = Array.isArray(v) ? v.map(String) : [];
        if (!list.every((c) => q.choices?.includes(c))) throw new ValidationError(`"${q.title}" has an unknown choice`);
        out[q.id] = list;
        break;
      }
      case "text":
        out[q.id] = String(v).slice(0, 5000);
        break;
      case "yesno":
        out[q.id] = v === true || v === "true";
        break;
    }
  }
  return out;
}
