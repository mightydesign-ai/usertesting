/**
 * The site snippet. Customers install it with a tiny loader:
 *
 *   window.usertest = window.usertest || function () { (window.usertest.q = window.usertest.q || []).push(arguments); };
 *   usertest("init", { key: "pk_...", host: "https://ca.example.com" });
 *   <script async src="https://ca.example.com/snippet.js"></script>
 *
 * It does three things:
 *  1. Records sessions with rrweb for an active recording study (sampling + consent + masking).
 *  2. Records into a task-test session when opened from the task runner (token in the URL hash).
 *  3. Shows targeted surveys in a small built-in widget (see widget.ts).
 */
import { record } from "rrweb";
import { inSample, matchesTargeting, type MaskingConfig, type Question, type RecordingConfig, type Targeting } from "@usertest/core";
import { renderWidget } from "./widget";

type InitOptions = { key: string; host: string };
type SurveyDef = { studyId: string; targeting: Targeting; questions: Question[] };
type SiteConfig = { recording: ({ studyId: string } & RecordingConfig) | null; surveys: SurveyDef[] };

declare global {
  interface Window {
    usertest?: ((...args: unknown[]) => void) & { q?: unknown[][]; loaded?: boolean };
  }
}

const FLUSH_MS = 5000;
const MAX_BUFFER = 400;
// Upper bound on events held in memory while the server asks us to slow down.
const MAX_BUFFERED = 2000;
// Largest request body we send, in characters: below Vercel's 4.5 MB limit even if every character takes 3 bytes.
const MAX_BODY = 1_500_000;
const TASK_TOKEN_KEY = "ut_task_token";

// Storage can throw (privacy modes, blocked cookies); every access is guarded.
function safeGet(store: () => Storage, key: string): string | null {
  try {
    return store().getItem(key);
  } catch {
    return null;
  }
}
function safeSet(store: () => Storage, key: string, value: string) {
  try {
    store().setItem(key, value);
  } catch {
    /* ignore */
  }
}
const local = () => window.localStorage;
const session = () => window.sessionStorage;

function randomId() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function visitorId(): string {
  let id = safeGet(local, "ut_vid");
  if (!id) {
    id = randomId();
    safeSet(local, "ut_vid", id);
  }
  return id;
}

let options: InitOptions | null = null;
let consentGiven = false;
let siteConfig: SiteConfig | null = null;
let recordingStarted = false;
let pendingRecordingStart: (() => void) | null = null;

function api(path: string) {
  return `${options!.host.replace(/\/$/, "")}/api/v1${path}`;
}

function selectorList(...parts: (string | false | undefined)[]) {
  return parts.filter(Boolean).join(", ") || undefined;
}

/** Starts rrweb and uploads batches of events to one session. */
function startRecording(sessionId: string, token: string, masking: MaskingConfig) {
  if (recordingStarted) return;
  recordingStarted = true;
  let buffer: unknown[] = [];
  let sending = Promise.resolve();
  // When the server says we're sending too fast (429), hold events until this time.
  let pausedUntil = 0;

  const post = (events: unknown[], keepalive: boolean) => {
    const body = JSON.stringify(events);
    // Hosts cap request bodies (Vercel at 4.5 MB), so a big batch is split in half until it fits.
    // One event bigger than that (a huge page snapshot) can't be split and is sent as is.
    if (body.length > MAX_BODY && events.length > 1) {
      const mid = Math.ceil(events.length / 2);
      post(events.slice(0, mid), keepalive);
      post(events.slice(mid), keepalive);
      return;
    }
    sending = sending.then(() => {
      // After a 429, later batches from the same flush go back in the queue instead of being sent.
      if (Date.now() < pausedUntil) {
        buffer = events.concat(buffer).slice(0, MAX_BUFFERED);
        return;
      }
      return fetch(api(`/sessions/${sessionId}/chunks`), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body,
        // keepalive lets the last batch survive page navigation (browsers cap it at 64 KB).
        keepalive: keepalive && body.length < 60000,
      }).then(
        (res) => {
          if (res.status !== 429) return;
          pausedUntil = Date.now() + (Number(res.headers.get("Retry-After")) || 30) * 1000;
          // Put the batch back in front. If the pause runs long, the newest events are dropped
          // rather than the oldest, because a replay needs its first full snapshot.
          buffer = events.concat(buffer).slice(0, MAX_BUFFERED);
        },
        () => undefined
      );
    });
  };

  const send = (keepalive = false) => {
    if (buffer.length === 0) return;
    if (!keepalive && Date.now() < pausedUntil) return;
    const events = buffer;
    buffer = [];
    post(events, keepalive);
  };

  record({
    emit(event) {
      if (buffer.length >= MAX_BUFFERED) return; // paused for a long time: stop buffering
      buffer.push(event);
      if (buffer.length >= MAX_BUFFER) send();
    },
    maskAllInputs: masking.maskAllInputs,
    maskInputOptions: { password: true },
    maskTextClass: "ut-mask",
    maskTextSelector: selectorList(masking.maskAllText && "*", masking.maskTextSelector),
    blockClass: "ut-block",
    blockSelector: selectorList(masking.blockSelector),
    sampling: { mousemove: 50, scroll: 150, input: "last" },
    recordCanvas: false,
    collectFonts: false,
  });

  setInterval(() => send(), FLUSH_MS);
  window.addEventListener("pagehide", () => send(true));
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && send(true));
}

/** Task-test mode: the runner opened this page with #ut=<upload token>. */
async function startTaskMode(token: string) {
  try {
    const res = await fetch(api("/session-config"), { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      safeSet(session, TASK_TOKEN_KEY, "");
      return;
    }
    const cfg = (await res.json()) as { sessionId: string; masking: MaskingConfig };
    startRecording(cfg.sessionId, token, cfg.masking);
    reportUrlToRunner();
  } catch {
    /* network error: no recording */
  }
}

/** Lets the runner window auto-complete tasks by URL. Only the URL is sent, and only to the window that opened us. */
function reportUrlToRunner() {
  const report = () => {
    try {
      window.opener?.postMessage({ type: "ut:url", url: location.href }, "*");
    } catch {
      /* opener gone */
    }
  };
  report();
  for (const method of ["pushState", "replaceState"] as const) {
    const original = history[method];
    history[method] = function (this: History, ...args: Parameters<History["pushState"]>) {
      const result = original.apply(this, args);
      report();
      return result;
    };
  }
  window.addEventListener("popstate", report);
  window.addEventListener("hashchange", report);
}

async function maybeStartSiteRecording() {
  const rec = siteConfig?.recording;
  if (!rec || recordingStarted) return;
  if (navigator.doNotTrack === "1") return;
  if (!inSample(visitorId(), rec.studyId, rec.sampleRate)) return;
  if (rec.consentMode === "required" && !consentGiven) {
    pendingRecordingStart = () => void maybeStartSiteRecording();
    return;
  }

  // One session per tab, kept across page loads on this site.
  const storeKey = `ut_session_${rec.studyId}`;
  const saved = safeGet(session, storeKey);
  if (saved) {
    const [sid, token] = saved.split(" ");
    if (sid && token) return startRecording(sid, token, rec.masking);
  }
  try {
    const res = await fetch(api("/sessions"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: options!.key, studyId: rec.studyId, kind: "rrweb_dom", pageUrl: location.href }),
    });
    if (!res.ok) return;
    const created = (await res.json()) as { sessionId: string; token: string };
    safeSet(session, storeKey, `${created.sessionId} ${created.token}`);
    startRecording(created.sessionId, created.token, rec.masking);
  } catch {
    /* ignore */
  }
}

function scheduleSurveys() {
  const vid = visitorId();
  for (const def of siteConfig?.surveys ?? []) {
    if (safeGet(local, `ut_seen_${def.studyId}`)) continue;
    if (!matchesTargeting(def.targeting, location.href, vid, def.studyId)) continue;
    setTimeout(() => showSurvey(def), def.targeting.delaySeconds * 1000);
    return; // one survey per page view
  }
}

function showSurvey(def: SurveyDef) {
  if (!document.body) return;
  safeSet(local, `ut_seen_${def.studyId}`, String(Date.now()));
  const host = document.createElement("div");
  host.setAttribute("data-usertest-survey", def.studyId);
  host.style.cssText =
    "position:fixed;right:16px;bottom:16px;z-index:2147483646;width:min(360px,calc(100vw - 32px));max-height:80vh;overflow:auto;box-shadow:0 8px 30px rgba(0,0,0,.2);border-radius:12px;background:#fff";
  document.body.appendChild(host);
  renderWidget(host, def.questions, (answers) => {
    void fetch(api("/responses"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: options!.key, studyId: def.studyId, answers, pageUrl: location.href }),
    }).catch(() => undefined);
  });
}

async function init(opts: InitOptions) {
  if (options || !opts?.key || !opts?.host) return;
  options = opts;

  // Task-test mode wins over everything else on this tab.
  const match = location.hash.match(/(?:^#|&)ut=([^&]+)/);
  if (match) {
    safeSet(session, TASK_TOKEN_KEY, decodeURIComponent(match[1]));
    // Remove the token from the address bar so it isn't shared or recorded.
    history.replaceState(null, "", location.pathname + location.search);
  }
  const taskToken = safeGet(session, TASK_TOKEN_KEY);
  if (taskToken) return startTaskMode(taskToken);

  try {
    const res = await fetch(api(`/config?key=${encodeURIComponent(opts.key)}`));
    if (!res.ok) return;
    siteConfig = (await res.json()) as SiteConfig;
  } catch {
    return;
  }
  void maybeStartSiteRecording();
  scheduleSurveys();
}

function consent() {
  consentGiven = true;
  const start = pendingRecordingStart;
  pendingRecordingStart = null;
  start?.();
}

function dispatch(command: unknown, arg?: unknown) {
  if (command === "init") void init(arg as InitOptions);
  else if (command === "consent") consent();
}

(function boot() {
  if (window.usertest?.loaded) return;
  const queued = window.usertest?.q ?? [];
  const api = (...args: unknown[]) => dispatch(args[0], args[1]);
  api.loaded = true;
  window.usertest = api as Window["usertest"];
  for (const args of queued) dispatch(args[0], args[1]);
})();
