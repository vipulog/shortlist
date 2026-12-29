-- Up Migration

ALTER TABLE ingest_runs
  ADD COLUMN fetch_capped BOOLEAN NOT NULL DEFAULT false;

-- Down Migration

ALTER TABLE ingest_runs
  DROP COLUMN IF EXISTS fetch_capped;
