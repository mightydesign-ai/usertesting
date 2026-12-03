/**
 * Runs once when the server starts. Schedules the retention sweep in-process, every
 * RETENTION_SWEEP_MINUTES (default 60; 0 turns it off, for example when an external cron
 * calls POST /api/internal/retention instead). Several instances can run it safely:
 * a Postgres advisory lock lets only one sweep run at a time.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Serverless hosts don't keep a process running; Vercel calls the sweep from a cron job instead (vercel.json).
  if (process.env.VERCEL) return;
  const minutes = Number(process.env.RETENTION_SWEEP_MINUTES ?? "60");
  if (!Number.isFinite(minutes) || minutes <= 0) return;
  const { sweepExpired } = await import("./lib/retention");
  const run = async () => {
    try {
      const result = await sweepExpired();
      if (result.sessions || result.responses) console.log("retention sweep", result);
    } catch (err) {
      console.error("retention sweep failed", err);
    }
  };
  // First run shortly after start-up, then on the interval.
  setTimeout(run, 30_000).unref();
  setInterval(run, minutes * 60_000).unref();
}
