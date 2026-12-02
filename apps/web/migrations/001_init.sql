-- Core schema. Every tenant-owned table carries org_id and every query filters on it.

CREATE TABLE organizations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  -- Region ("cell") that stores this org's tester data. Ingest rejects orgs from other regions.
  region      text NOT NULL,
  -- Public key embedded in the site snippet. Not a secret: it only allows writing new sessions.
  public_key  text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  org_id   uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role     text NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'member')),
  PRIMARY KEY (org_id, user_id)
);

CREATE TABLE studies (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  type        text NOT NULL CHECK (type IN ('recording', 'survey', 'task')),
  name        text NOT NULL,
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'closed')),
  -- Recording: masking + sampling. Survey: targeting. Task: capture mode + start URL.
  config      jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Simple editor questions (our own format); SurveyJS JSON is derived from it.
  questions   jsonb NOT NULL DEFAULT '[]'::jsonb,
  tasks       jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX studies_org_idx ON studies (org_id, created_at DESC);

CREATE TABLE invites (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  study_id    uuid NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  label       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invites_study_idx ON invites (org_id, study_id);

CREATE TABLE sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  study_id        uuid REFERENCES studies(id) ON DELETE SET NULL,
  invite_id       uuid REFERENCES invites(id) ON DELETE SET NULL,
  -- Platform-neutral from day one so native SDKs can plug in later.
  platform        text NOT NULL DEFAULT 'web' CHECK (platform IN ('web', 'ios', 'android', 'react-native')),
  recording_kind  text NOT NULL CHECK (recording_kind IN ('rrweb_dom', 'video', 'none')),
  page_url        text,
  user_agent      text,
  chunk_count     integer NOT NULL DEFAULT 0,
  bytes           bigint NOT NULL DEFAULT 0,
  started_at      timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now(),
  ended_at        timestamptz
);
CREATE INDEX sessions_org_idx ON sessions (org_id, started_at DESC);
CREATE INDEX sessions_study_idx ON sessions (org_id, study_id, started_at DESC);

CREATE TABLE recording_chunks (
  session_id   uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  seq          integer NOT NULL,
  storage_key  text NOT NULL,
  bytes        integer NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, seq)
);

CREATE TABLE responses (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  study_id    uuid NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
  session_id  uuid REFERENCES sessions(id) ON DELETE SET NULL,
  -- NULL for a standalone survey; the task number for a post-task question.
  task_index  integer,
  answers     jsonb NOT NULL,
  page_url    text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX responses_study_idx ON responses (org_id, study_id, created_at DESC);

CREATE TABLE task_results (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  study_id     uuid NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
  session_id   uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  task_index   integer NOT NULL,
  outcome      text NOT NULL CHECK (outcome IN ('success', 'fail', 'skip')),
  duration_ms  integer NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, task_index)
);

CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
