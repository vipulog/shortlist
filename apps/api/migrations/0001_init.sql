-- Up Migration

CREATE TABLE users (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id SMALLINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE preferences (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  target_search_phrases TEXT[] NOT NULL DEFAULT '{}',
  country TEXT NOT NULL DEFAULT 'in',
  excluded_title_words TEXT[] NOT NULL DEFAULT '{}',
  freehire_source_types TEXT[] NOT NULL DEFAULT '{ats,company}'
    CHECK (
      cardinality(freehire_source_types) > 0
      AND freehire_source_types <@ ARRAY['ats', 'company', 'aggregator']::TEXT[]
    ),
  freehire_open_within_days INT NOT NULL DEFAULT 14
    CHECK (freehire_open_within_days BETWEEN 1 AND 365),
  freehire_countries_only BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE resumes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  label TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  original_filename TEXT NOT NULL,
  storage_key TEXT UNIQUE NOT NULL,
  sha256 TEXT UNIQUE NOT NULL,
  byte_size INT NOT NULL CHECK (byte_size BETWEEN 1 AND 5242880),
  extracted_text TEXT NOT NULL,
  scrubbed_text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ingest_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trigger TEXT NOT NULL CHECK (trigger IN ('manual', 'retry_failed')),
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'partial', 'failed')),
  phrases_json JSONB NOT NULL DEFAULT '[]',
  counts_json JSONB NOT NULL,
  provider_requests_json JSONB NOT NULL DEFAULT '[]',
  llm_calls INT NOT NULL DEFAULT 0,
  llm_input_tokens INT NOT NULL DEFAULT 0,
  llm_output_tokens INT NOT NULL DEFAULT 0,
  errors_json JSONB NOT NULL DEFAULT '[]',
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX ingest_runs_single_active
  ON ingest_runs ((true))
  WHERE status = 'running';

CREATE TABLE jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL CHECK (source IN ('freehire', 'manual')),
  upstream_source TEXT,
  external_id TEXT,
  canonical_url TEXT UNIQUE,
  apply_url TEXT,
  title TEXT NOT NULL,
  company TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  jd_text TEXT NOT NULL,
  posted_at TIMESTAMPTZ,
  discovered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  scoring_status TEXT NOT NULL CHECK (scoring_status IN ('pending', 'scored', 'failed')) DEFAULT 'pending',
  scoring_error TEXT,
  ingest_run_id UUID REFERENCES ingest_runs(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX jobs_source_external_id_uidx
  ON jobs (source, external_id)
  WHERE external_id IS NOT NULL;

CREATE INDEX jobs_recency_idx
  ON jobs (COALESCE(posted_at, discovered_at) DESC, id DESC);

CREATE TABLE job_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  resume_set_hash TEXT NOT NULL,
  model_id TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  score INT NOT NULL CHECK (score BETWEEN 0 AND 100),
  rubric_label TEXT NOT NULL CHECK (rubric_label IN ('Strong', 'Moderate', 'Weak')),
  recommended_resume_id UUID REFERENCES resumes(id) ON DELETE SET NULL,
  recommended_resume_label TEXT,
  reasoning TEXT NOT NULL,
  min_years_exp INT CHECK (min_years_exp IS NULL OR min_years_exp BETWEEN 0 AND 30),
  risk_notes TEXT[] NOT NULL DEFAULT '{}',
  input_tokens INT NOT NULL DEFAULT 0,
  output_tokens INT NOT NULL DEFAULT 0,
  latency_ms INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX job_scores_latest_idx
  ON job_scores (job_id, created_at DESC, id DESC);

CREATE TABLE applications (
  job_id UUID PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (
    status IN (
      'new',
      'saved',
      'dismissed',
      'applied',
      'screening',
      'interview',
      'offer',
      'accepted',
      'declined',
      'withdrawn',
      'rejected',
      'ghosted'
    )
  ) DEFAULT 'new',
  chosen_resume_id UUID REFERENCES resumes(id) ON DELETE SET NULL,
  chosen_resume_label TEXT,
  follow_up_date DATE,
  notes TEXT NOT NULL DEFAULT '',
  applied_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX applications_status_follow_up_idx
  ON applications (status, follow_up_date);

CREATE TABLE application_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (
    event_type IN ('created', 'status_changed', 'follow_up_set', 'follow_up_cleared')
  ),
  from_status TEXT,
  to_status TEXT,
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX application_events_job_created_idx
  ON application_events (job_id, created_at DESC);

-- Down Migration

DROP TABLE IF EXISTS application_events;
DROP TABLE IF EXISTS applications;
DROP TABLE IF EXISTS job_scores;
DROP TABLE IF EXISTS jobs;
DROP TABLE IF EXISTS ingest_runs;
DROP TABLE IF EXISTS resumes;
DROP TABLE IF EXISTS preferences;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS users;
