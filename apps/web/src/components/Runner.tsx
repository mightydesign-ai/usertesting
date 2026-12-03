"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CaptureMode, Task } from "@usertest/core";

const TaskQuestions = dynamic(() => import("./TaskQuestions").then((m) => m.TaskQuestions), { ssr: false });

type Props = {
  invite: string;
  orgName: string;
  studyName: string;
  startUrl: string;
  captureMode: CaptureMode;
  recordAudio: boolean;
  tasks: Task[];
};

type Phase =
  | { name: "intro" }
  | { name: "task"; index: number; startedAt: number | null }
  | { name: "questions"; index: number }
  | { name: "finishing" }
  | { name: "done" }
  | { name: "error"; message: string };

/** Uploads chunks one at a time, in order, so the server stores them in the order they were recorded. */
class UploadQueue {
  private chain: Promise<void> = Promise.resolve();
  failed = false;
  constructor(private readonly url: string, private readonly token: string) {}
  push(body: Blob, contentType: string) {
    this.chain = this.chain.then(async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetch(this.url, { method: "POST", headers: { Authorization: `Bearer ${this.token}`, "Content-Type": contentType }, body });
          if (res.status === 429) {
            // Sending too fast: wait as long as the server asks, then retry.
            const wait = Math.min(Number(res.headers.get("Retry-After")) || 5, 60);
            await new Promise((r) => setTimeout(r, wait * 1000));
            continue;
          }
          if (res.ok || res.status < 500) return;
        } catch {
          /* retry */
        }
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      }
      this.failed = true;
    });
  }
  flush() {
    return this.chain;
  }
}

export function Runner({ invite, orgName, studyName, startUrl, captureMode, recordAudio, tasks }: Props) {
  const [phase, setPhase] = useState<Phase>({ name: "intro" });
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const session = useRef<{ id: string; token: string } | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const streams = useRef<MediaStream[]>([]);
  const queue = useRef<UploadQueue | null>(null);
  const siteWindow = useRef<Window | null>(null);
  const [lastUrl, setLastUrl] = useState<string | null>(null);
  const screenSupported = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getDisplayMedia);

  const api = useCallback(
    async (path: string, body: unknown) => {
      const res = await fetch(`/api/v1${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(session.current ? { Authorization: `Bearer ${session.current.token}` } : {}) },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Request failed (${res.status})`);
      return res.json();
    },
    []
  );

  // Snippet mode: the snippet on the tested site reports its URL so tasks can auto-complete.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== siteWindow.current || !e.data || e.data.type !== "ut:url" || typeof e.data.url !== "string") return;
      setLastUrl(e.data.url.slice(0, 2000));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const stopCapture = useCallback(() => {
    if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
    streams.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    streams.current = [];
  }, []);

  useEffect(() => stopCapture, [stopCapture]);

  async function start() {
    setBusy(true);
    try {
      if (captureMode === "screen") {
        // Ask for the screen first: browsers only allow it right after a click.
        const display = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 10 }, audio: false });
        streams.current.push(display);
        const tracks = [...display.getVideoTracks()];
        if (recordAudio) {
          try {
            const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
            streams.current.push(mic);
            tracks.push(...mic.getAudioTracks());
          } catch {
            /* tester declined the mic: continue with screen only */
          }
        }
        const created = await api("/sessions", { invite, kind: "video", pageUrl: startUrl });
        session.current = { id: created.sessionId, token: created.token };
        queue.current = new UploadQueue(`/api/v1/sessions/${created.sessionId}/chunks`, created.token);
        const mimeType = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
        const rec = new MediaRecorder(new MediaStream(tracks), { mimeType, videoBitsPerSecond: 1_000_000 });
        rec.ondataavailable = (e) => e.data.size > 0 && queue.current?.push(e.data, "video/webm");
        display.getVideoTracks()[0].addEventListener("ended", () => rec.state !== "inactive" && rec.stop());
        rec.start(5000);
        recorder.current = rec;
      } else {
        // Open the window during the click so popup blockers allow it, then point it at the site.
        const win = window.open("about:blank", "ut-site", "popup,width=1200,height=800");
        const created = await api("/sessions", { invite, kind: "rrweb_dom", pageUrl: startUrl });
        session.current = { id: created.sessionId, token: created.token };
        const target = `${startUrl}#ut=${encodeURIComponent(created.token)}`;
        if (win) {
          win.location.href = target;
          siteWindow.current = win;
        } else {
          window.open(target, "_blank");
        }
      }
      setPhase({ name: "task", index: 0, startedAt: null });
    } catch (err) {
      stopCapture();
      setPhase({ name: "error", message: err instanceof Error && err.name === "NotAllowedError" ? "Screen sharing was not allowed. Reload the page to try again." : (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function finishTask(index: number, startedAt: number, outcome: "success" | "fail" | "skip") {
    setBusy(true);
    try {
      await api(`/sessions/${session.current!.id}/tasks`, { taskIndex: index, outcome, durationMs: Date.now() - startedAt });
      if (tasks[index].questions.length > 0) setPhase({ name: "questions", index });
      else next(index);
    } catch (err) {
      setPhase({ name: "error", message: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function next(index: number) {
    if (index + 1 < tasks.length) setPhase({ name: "task", index: index + 1, startedAt: null });
    else void finish();
  }

  async function finish() {
    setPhase({ name: "finishing" });
    stopCapture();
    // Give MediaRecorder a moment to emit its last chunk, then wait for uploads.
    await new Promise((r) => setTimeout(r, 500));
    await queue.current?.flush();
    try {
      await api(`/sessions/${session.current!.id}/end`, {});
    } catch {
      /* the session will be treated as abandoned; answers are already saved */
    }
    siteWindow.current?.close();
    setPhase({ name: "done" });
  }

  // Auto-complete a task when the tested site reports a matching URL (snippet mode).
  useEffect(() => {
    if (phase.name !== "task" || phase.startedAt === null || !lastUrl) return;
    const rule = tasks[phase.index].successUrlContains;
    if (rule && lastUrl.includes(rule)) void finishTask(phase.index, phase.startedAt, "success");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastUrl, phase]);

  return (
    <main className="narrow card" style={{ maxWidth: 560 }}>
      <p className="muted small">{orgName} · {studyName}</p>

      {phase.name === "intro" && (
        <>
          <h1>Thanks for helping test this site</h1>
          <p>You'll get {tasks.length} short {tasks.length === 1 ? "task" : "tasks"}. There are no wrong answers: we're testing the site, not you.</p>
          {captureMode === "screen" ? (
            <>
              <p>
                We'll ask you to <strong>share your screen</strong>{recordAudio ? " and microphone" : ""}. Everything visible on the screen you share is recorded,
                so close anything private first. Recording stops when you finish or click "Stop sharing".
              </p>
              {!screenSupported && <p className="error">Your browser can't share its screen. Please open this link in Chrome, Edge or Firefox on a computer.</p>}
            </>
          ) : (
            <p>
              The site will open in a new window and <strong>your clicks and scrolling there will be recorded</strong>. Anything you type into forms is hidden from the recording.
              Keep this window open next to it for the instructions.
            </p>
          )}
          <label className="inline">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> I agree to be recorded for this test
          </label>
          <p>
            <button className="primary" type="button" disabled={!consent || busy || (captureMode === "screen" && !screenSupported)} onClick={start}>
              {captureMode === "screen" ? "Share screen and start" : "Open the site and start"}
            </button>
          </p>
        </>
      )}

      {phase.name === "task" && (
        <>
          <p className="muted small">Task {phase.index + 1} of {tasks.length}</p>
          <h1>{tasks[phase.index].title}</h1>
          <p style={{ whiteSpace: "pre-wrap" }}>{tasks[phase.index].instructions}</p>
          {phase.startedAt === null ? (
            <button className="primary" type="button" onClick={() => setPhase({ ...phase, startedAt: Date.now() })}>Start task</button>
          ) : (
            <div className="row">
              <button className="primary" type="button" disabled={busy} onClick={() => finishTask(phase.index, phase.startedAt!, "success")}>I'm done</button>
              <button type="button" disabled={busy} onClick={() => finishTask(phase.index, phase.startedAt!, "fail")}>I couldn't do it</button>
            </div>
          )}
          {captureMode === "snippet" && <p className="muted small">The site is open in another window. If you closed it, <a href={startUrl} target="ut-site">open it again</a> (it won't be recorded).</p>}
        </>
      )}

      {phase.name === "questions" && session.current && (
        <TaskQuestions
          questions={tasks[phase.index].questions}
          onSubmit={async (answers) => {
            await api("/responses", { taskIndex: phase.index, answers, pageUrl: lastUrl });
            next(phase.index);
          }}
        />
      )}

      {phase.name === "finishing" && <p>Saving your session…</p>}
      {phase.name === "done" && (
        <>
          <h1>All done, thank you!</h1>
          <p>Your session has been saved. You can close this window.</p>
          {queue.current?.failed && <p className="error">Part of the recording may not have uploaded because of a connection problem.</p>}
        </>
      )}
      {phase.name === "error" && (
        <>
          <h1>Something went wrong</h1>
          <p className="error">{phase.message}</p>
        </>
      )}
    </main>
  );
}
