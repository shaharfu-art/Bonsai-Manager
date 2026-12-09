-- Scheduled job monitoring: every run of a cron-triggered Edge Function is recorded in job_runs
-- (incl. rejected calls with a wrong secret). job-monitor (run by pg_cron every 30 min) checks
-- health and pushes the admins when a job fails, is late, or recovers.

CREATE TABLE IF NOT EXISTS job_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job text NOT NULL,                          -- push | weather | care_insights | monitor
  trigger text NOT NULL CHECK (trigger IN ('cron', 'manual', 'unknown')),
  status text NOT NULL CHECK (status IN ('running', 'ok', 'error', 'unauthorized')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  duration_ms integer,
  http_status integer,
  summary jsonb,                              -- the function's JSON response (trimmed)
  push_counts jsonb,                          -- {"treatment_due": {"sent": 3, "failed": 0, "expired": 1}, ...}
  error text
);

CREATE INDEX IF NOT EXISTS job_runs_job_started_idx ON job_runs (job, started_at DESC);
CREATE INDEX IF NOT EXISTS job_runs_started_idx ON job_runs (started_at);

ALTER TABLE job_runs ENABLE ROW LEVEL SECURITY;
-- Only the service role writes; admins read.
CREATE POLICY "Admins read job runs" ON job_runs FOR SELECT TO authenticated USING (public.is_admin());

-- Last known health per job, so the monitor alerts only on changes (plus a daily reminder).
CREATE TABLE IF NOT EXISTS job_alert_state (
  job text PRIMARY KEY,
  state text NOT NULL DEFAULT 'ok',           -- ok | error | late
  since timestamptz NOT NULL DEFAULT now(),   -- also "monitoring started" for jobs that never ran
  alerted_at timestamptz
);
ALTER TABLE job_alert_state ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read job alert state" ON job_alert_state FOR SELECT TO authenticated USING (public.is_admin());

INSERT INTO job_alert_state (job) VALUES ('push'), ('weather'), ('care_insights'), ('monitor')
ON CONFLICT (job) DO NOTHING;

-- Retention: keep 30 days (called by job-monitor).
CREATE OR REPLACE FUNCTION cleanup_job_runs() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE deleted integer;
BEGIN
  DELETE FROM job_runs WHERE started_at < now() - interval '30 days';
  GET DIAGNOSTICS deleted = ROW_COUNT;
  RETURN deleted;
END;
$$;
REVOKE ALL ON FUNCTION cleanup_job_runs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION cleanup_job_runs() TO service_role;

-- Admin: push counts by type and status since a given time (aggregated server-side).
CREATE OR REPLACE FUNCTION admin_push_summary(p_since timestamptz)
RETURNS TABLE (type text, sent bigint, failed bigint, expired bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  RETURN QUERY
    SELECT l.type,
           count(*) FILTER (WHERE l.status = 'sent'),
           count(*) FILTER (WHERE l.status = 'failed'),
           count(*) FILTER (WHERE l.status = 'expired')
    FROM push_logs l
    WHERE l.created_at >= p_since
    GROUP BY l.type
    ORDER BY count(*) DESC;
END;
$$;
REVOKE ALL ON FUNCTION admin_push_summary(timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_push_summary(timestamptz) TO authenticated;

-- ── Scheduler for job-monitor (independent of cron-job.org) ──
-- The cron secret is read from Vault (secret name 'cron_secret'), created separately — never in git.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

SELECT cron.unschedule('job-monitor') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'job-monitor');
SELECT cron.schedule(
  'job-monitor',
  '*/30 * * * *',
  $cron$
  SELECT net.http_post(
    url := 'https://olfpjnirpoygayvcbfxg.supabase.co/functions/v1/job-monitor',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $cron$
);
