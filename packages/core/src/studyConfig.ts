import { ValidationError } from "./errors";
import { sanitizeQuestions } from "./questions";
import { clampNumber, clampTargeting } from "./targeting";
import {
  DEFAULT_MASKING,
  type MaskingConfig,
  type RecordingConfig,
  type StudyType,
  type SurveyConfig,
  type Task,
  type TaskConfig,
} from "./types";

const MAX_SELECTOR = 500;
const MAX_TASKS = 20;

export function normalizeMasking(input: Partial<MaskingConfig> | undefined): MaskingConfig {
  return {
    maskAllInputs: input?.maskAllInputs === undefined ? DEFAULT_MASKING.maskAllInputs : Boolean(input.maskAllInputs),
    maskAllText: Boolean(input?.maskAllText),
    maskTextSelector: String(input?.maskTextSelector ?? "").slice(0, MAX_SELECTOR),
    blockSelector: String(input?.blockSelector ?? "").slice(0, MAX_SELECTOR),
  };
}

export function normalizeRecordingConfig(input: Partial<RecordingConfig> | undefined): RecordingConfig {
  return {
    masking: normalizeMasking(input?.masking),
    sampleRate: clampNumber(input?.sampleRate, 0, 100, 100),
    consentMode: input?.consentMode === "implied" ? "implied" : "required",
  };
}

export function normalizeSurveyConfig(input: Partial<SurveyConfig> | undefined): SurveyConfig {
  return { targeting: clampTargeting(input?.targeting) };
}

export function normalizeTaskConfig(input: Partial<TaskConfig> | undefined): TaskConfig & { masking: MaskingConfig } {
  const startUrl = String(input?.startUrl ?? "").trim().slice(0, 2000);
  if (startUrl && !/^https?:\/\//i.test(startUrl)) throw new ValidationError("Start URL must begin with http:// or https://");
  return {
    startUrl,
    captureMode: input?.captureMode === "screen" ? "screen" : "snippet",
    recordAudio: Boolean(input?.recordAudio),
    masking: normalizeMasking((input as { masking?: Partial<MaskingConfig> } | undefined)?.masking),
  };
}

export function normalizeConfig(type: StudyType, input: unknown) {
  const obj = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  switch (type) {
    case "recording":
      return normalizeRecordingConfig(obj as Partial<RecordingConfig>);
    case "survey":
      return normalizeSurveyConfig(obj as Partial<SurveyConfig>);
    case "task":
      return normalizeTaskConfig(obj as Partial<TaskConfig>);
  }
}

export function sanitizeTasks(input: unknown): Task[] {
  if (!Array.isArray(input)) throw new ValidationError("Tasks must be a list");
  if (input.length > MAX_TASKS) throw new ValidationError(`At most ${MAX_TASKS} tasks`);
  return input.map((raw, i) => {
    const t = (raw ?? {}) as Partial<Task>;
    const title = String(t.title ?? "").trim().slice(0, 200);
    if (!title) throw new ValidationError(`Task ${i + 1} needs a title`);
    return {
      title,
      instructions: String(t.instructions ?? "").trim().slice(0, 4000),
      successUrlContains: String(t.successUrlContains ?? "").trim().slice(0, 300),
      questions: sanitizeQuestions(t.questions ?? []),
    };
  });
}
