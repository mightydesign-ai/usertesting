/** Shared types between the dashboard, the ingest API, the snippet and the task runner. */

export type StudyType = "recording" | "survey" | "task";
export type StudyStatus = "draft" | "active" | "closed";

export type Platform = "web" | "ios" | "android" | "react-native";
export type RecordingKind = "rrweb_dom" | "video" | "none";

/** Privacy settings for DOM recordings. Defaults are the safest choice. */
export type MaskingConfig = {
  /** Mask the value of every input, textarea and select. Default true. */
  maskAllInputs: boolean;
  /** Mask all visible text on the page. Default false. */
  maskAllText: boolean;
  /** Extra CSS selectors whose text is masked. */
  maskTextSelector: string;
  /** CSS selectors that are not recorded at all (shown as a grey box). */
  blockSelector: string;
};

export const DEFAULT_MASKING: MaskingConfig = {
  maskAllInputs: true,
  maskAllText: false,
  maskTextSelector: "",
  blockSelector: "",
};

export type RecordingConfig = {
  masking: MaskingConfig;
  /** Percentage of visitors to record, 0–100. */
  sampleRate: number;
  /** "required": record only after the site calls usertest("consent"). "implied": record right away. */
  consentMode: "required" | "implied";
};

export type Targeting = {
  /** Show only when the page URL contains this text. Empty means every page. */
  urlContains: string;
  /** Seconds to wait on a page before showing. */
  delaySeconds: number;
  /** Percentage of visitors who see it, 0–100. */
  percent: number;
};

export type SurveyConfig = { targeting: Targeting };

export type CaptureMode = "snippet" | "screen";

export type TaskConfig = {
  /** Where testers start. In snippet mode this site must have the snippet installed. */
  startUrl: string;
  captureMode: CaptureMode;
  /** Ask for the microphone too (think-aloud), screen mode only. */
  recordAudio: boolean;
};

export type Task = {
  title: string;
  instructions: string;
  /** Optional: the task counts as a success when the tester reaches a URL containing this text (snippet mode). */
  successUrlContains: string;
  /** Simple editor questions asked right after the task. */
  questions: Question[];
};

export type QuestionType = "nps" | "rating" | "single" | "multi" | "text" | "yesno";

export type Question = {
  id: string;
  type: QuestionType;
  title: string;
  required: boolean;
  /** For single and multi choice. */
  choices?: string[];
};
