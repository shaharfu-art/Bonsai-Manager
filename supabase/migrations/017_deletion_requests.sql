-- Account deletion requests. Users request from the app; the admin handles them manually
-- (within 30 days, per the privacy policy). Rows are removed with the user (CASCADE),
-- so no email is kept after the account is actually deleted.
CREATE TABLE IF NOT EXISTS deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'handled', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  handled_at timestamptz
);

-- At most one open request per user
CREATE UNIQUE INDEX IF NOT EXISTS deletion_requests_one_pending
  ON deletion_requests (user_id) WHERE status = 'pending';

ALTER TABLE deletion_requests ENABLE ROW LEVEL SECURITY;

-- Inserts go through the request-account-deletion Edge Function (service role).
CREATE POLICY "Users read own deletion requests" ON deletion_requests FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Admins read deletion requests" ON deletion_requests FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM user_profiles WHERE id = auth.uid() AND role = 'admin'));

CREATE POLICY "Admins update deletion requests" ON deletion_requests FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM user_profiles WHERE id = auth.uid() AND role = 'admin'));
