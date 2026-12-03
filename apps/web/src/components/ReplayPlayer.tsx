"use client";

import { useEffect, useRef, useState } from "react";
import "rrweb-player/dist/style.css";

/** Loads a session's recording from the dashboard API and plays it: rrweb-player for DOM, <video> for screen shares. */
export function ReplayPlayer({ sessionId, kind }: { sessionId: string; kind: "rrweb_dom" | "video" | "none" }) {
  const target = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "empty" | "error">("loading");
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    let player: { $destroy?: () => void } | null = null;
    (async () => {
      try {
        const res = await fetch(`/api/app/sessions/${sessionId}/recording`, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        if (kind === "video") {
          const blob = await res.blob();
          if (cancelled) return;
          if (blob.size === 0) return setStatus("empty");
          objectUrl = URL.createObjectURL(blob);
          setVideoUrl(objectUrl);
          setStatus("ready");
          return;
        }
        const events = (await res.json()) as unknown[];
        if (cancelled) return;
        if (events.length < 2) return setStatus("empty");
        const { default: RrwebPlayer } = await import("rrweb-player");
        if (cancelled || !target.current) return;
        const width = Math.min(target.current.clientWidth || 1024, 1024);
        player = new RrwebPlayer({
          target: target.current,
          // rrweb-player types expect eventWithTime; our API returns them verbatim.
          props: { events: events as never, width, height: Math.round(width * 0.6), autoPlay: false, showController: true },
        }) as unknown as { $destroy?: () => void };
        setStatus("ready");
      } catch {
        if (!cancelled) setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
      player?.$destroy?.();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [sessionId, kind]);

  return (
    <div className="player-wrap">
      {status === "loading" && <p className="muted">Loading recording…</p>}
      {status === "empty" && <p className="muted">This session has no recording yet.</p>}
      {status === "error" && <p className="error">Could not load the recording.</p>}
      {kind === "video" && videoUrl && <video src={videoUrl} controls style={{ maxWidth: "100%" }} data-testid="session-video" />}
      <div ref={target} data-testid="replay-target" />
    </div>
  );
}
