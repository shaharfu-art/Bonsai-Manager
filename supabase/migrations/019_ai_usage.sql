-- AI usage meter: one row per Gemini call. Numbers only — no prompt or answer content.
-- Kept 6 months (cleanup_ai_usage), readable by admins only.
CREATE TABLE IF NOT EXISTS ai_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('mentor', 'care_insight', 'weather')),
  model text NOT NULL,
  has_image boolean NOT NULL DEFAULT false,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  thinking_tokens integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_usage_created_idx ON ai_usage (created_at);
CREATE INDEX IF NOT EXISTS ai_usage_user_created_idx ON ai_usage (user_id, created_at);

ALTER TABLE ai_usage ENABLE ROW LEVEL SECURITY;

-- Writes only via Edge Functions (service role); reads for admins only.
CREATE POLICY "Admins read ai usage" ON ai_usage FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM user_profiles WHERE id = auth.uid() AND role = 'admin'));

CREATE OR REPLACE FUNCTION cleanup_ai_usage() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE deleted integer;
BEGIN
  DELETE FROM ai_usage WHERE created_at < now() - interval '6 months';
  GET DIAGNOSTICS deleted = ROW_COUNT;
  RETURN deleted;
END;
$$;

REVOKE ALL ON FUNCTION cleanup_ai_usage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION cleanup_ai_usage() TO service_role;
