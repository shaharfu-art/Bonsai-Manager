-- Push notification log (internal debugging). One row per delivery attempt
-- (per user subscription). Rows older than 2 months are removed by cleanup_push_logs().
CREATE TABLE IF NOT EXISTS push_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES push_subscriptions(id) ON DELETE SET NULL,
  type text NOT NULL,            -- treatment_due | weather | care_insight | friend_request | community_share | ...
  title text,
  body text,
  url text,
  status text NOT NULL CHECK (status IN ('sent', 'failed', 'expired')),
  status_code integer,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS push_logs_user_created_idx ON push_logs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS push_logs_created_idx ON push_logs (created_at);

ALTER TABLE push_logs ENABLE ROW LEVEL SECURITY;

-- No policies for regular users: only the service role (Edge Functions) writes,
-- and only admins can read.
CREATE POLICY "Admins read push logs" ON push_logs FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM user_profiles WHERE id = auth.uid() AND role = 'admin'));

-- Retention: keep 2 months.
CREATE OR REPLACE FUNCTION cleanup_push_logs() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE deleted integer;
BEGIN
  DELETE FROM push_logs WHERE created_at < now() - interval '2 months';
  GET DIAGNOSTICS deleted = ROW_COUNT;
  RETURN deleted;
END;
$$;

REVOKE ALL ON FUNCTION cleanup_push_logs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION cleanup_push_logs() TO service_role;
