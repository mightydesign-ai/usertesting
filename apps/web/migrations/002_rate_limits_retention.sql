-- Rate limiting and data retention.

-- Fixed-window counters, shared by every app instance in this region's cell.
-- Old windows are removed by the retention sweep.
CREATE TABLE rate_limits (
  bucket        text NOT NULL,
  window_start  timestamptz NOT NULL,
  count         integer NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, window_start)
);
CREATE INDEX rate_limits_window_idx ON rate_limits (window_start);

-- How long tester data (recordings, task results, answers) is kept. The sweep deletes anything older.
ALTER TABLE organizations
  ADD COLUMN retention_days integer NOT NULL DEFAULT 90 CHECK (retention_days BETWEEN 1 AND 730);

-- The sweep looks up old rows across all orgs.
CREATE INDEX sessions_started_idx ON sessions (started_at);
CREATE INDEX responses_created_idx ON responses (created_at);
