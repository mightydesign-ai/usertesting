"use client";

import dynamic from "next/dynamic";

/** rrweb-player touches the DOM on import, so it only loads in the browser. */
export const ReplayPlayerClient = dynamic(() => import("./ReplayPlayer").then((m) => m.ReplayPlayer), {
  ssr: false,
  loading: () => <p className="muted">Loading player…</p>,
});
