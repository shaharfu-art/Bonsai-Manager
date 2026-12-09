-- Trial (30 days, full access) + plan limits enforced on the server.
-- After the trial: Free = 3 active trees, 2 mentor questions/day. Premium = 15 trees. Pro = unlimited.
-- Trees beyond the limit are READ-ONLY (kept, viewable; no new care logs/photos/reminders).

-- ── Columns
-- Existing users get 30 days from now (launch); new users get 30 days from sign-up (column default).
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz DEFAULT (now() + interval '30 days');
UPDATE user_profiles SET trial_ends_at = now() + interval '30 days' WHERE trial_ends_at IS NULL;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS trial_reminder_sent_at timestamptz;

-- Mentor "overview" (auto summary) is logged separately so only real questions count toward the daily limit
ALTER TABLE ai_usage DROP CONSTRAINT IF EXISTS ai_usage_kind_check;
ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_kind_check CHECK (kind IN ('mentor', 'mentor_overview', 'care_insight', 'weather'));

-- ── Plan logic (single source of truth)
CREATE OR REPLACE FUNCTION public.effective_plan(p_user uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN up.plan IN ('premium', 'pro') AND (up.plan_expires_at IS NULL OR up.plan_expires_at > now()) THEN up.plan
    WHEN up.trial_ends_at IS NOT NULL AND up.trial_ends_at > now() THEN 'trial'
    ELSE 'free'
  END
  FROM user_profiles up WHERE up.id = p_user;
$$;

-- NULL = unlimited
CREATE OR REPLACE FUNCTION public.tree_limit(p_user uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE public.effective_plan(p_user)
    WHEN 'free' THEN 3
    WHEN 'premium' THEN 15
    ELSE NULL  -- trial, pro
  END;
$$;

-- A tree is active if it is among the user's first N trees (by creation) or there is no limit
CREATE OR REPLACE FUNCTION public.is_tree_active(p_tree uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH t AS (SELECT user_id, created_at, id FROM trees WHERE id = p_tree),
       lim AS (SELECT public.tree_limit((SELECT user_id FROM t)) AS n)
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM t) THEN false
    WHEN (SELECT n FROM lim) IS NULL THEN true
    ELSE (
      SELECT count(*) FROM trees o, t
      WHERE o.user_id = t.user_id AND (o.created_at, o.id) < (t.created_at, t.id)
    ) < (SELECT n FROM lim)
  END;
$$;

REVOKE ALL ON FUNCTION public.effective_plan(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.tree_limit(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_tree_active(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.effective_plan(uuid), public.tree_limit(uuid), public.is_tree_active(uuid) TO authenticated, service_role;

-- Per-tree status for the app and the push job (security_invoker: callers see only trees they may see)
CREATE OR REPLACE VIEW public.tree_status WITH (security_invoker = true) AS
  SELECT t.id AS tree_id, t.user_id, public.is_tree_active(t.id) AS is_active FROM trees t;
GRANT SELECT ON public.tree_status TO authenticated, service_role;

-- Mentor questions asked today, in the user's local time zone
CREATE OR REPLACE FUNCTION public.mentor_questions_today(p_user uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT count(*) FROM ai_usage a, user_profiles up
  WHERE up.id = p_user AND a.user_id = p_user AND a.kind = 'mentor'
    AND a.created_at >= (date_trunc('day', now() AT TIME ZONE coalesce(up.timezone, 'Asia/Jerusalem')) AT TIME ZONE coalesce(up.timezone, 'Asia/Jerusalem'));
$$;
REVOKE ALL ON FUNCTION public.mentor_questions_today(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mentor_questions_today(uuid) TO authenticated, service_role;

-- The current user's plan summary (one row)
CREATE OR REPLACE FUNCTION public.my_plan() RETURNS TABLE(plan text, tree_limit integer, tree_count bigint, trial_ends_at timestamptz, plan_expires_at timestamptz, mentor_questions_today bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.effective_plan(up.id),
         public.tree_limit(up.id),
         (SELECT count(*) FROM trees WHERE user_id = up.id),
         up.trial_ends_at,
         up.plan_expires_at,
         public.mentor_questions_today(up.id)
  FROM user_profiles up WHERE up.id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.my_plan() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_plan() TO authenticated;

-- ── Enforcement (skipped for the server / service role)
CREATE OR REPLACE FUNCTION public.enforce_tree_limit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE lim integer; cnt integer;
BEGIN
  IF auth.uid() IS NULL OR coalesce(auth.role(), '') = 'service_role' THEN RETURN NEW; END IF;
  lim := public.tree_limit(NEW.user_id);
  IF lim IS NULL THEN RETURN NEW; END IF;
  SELECT count(*) INTO cnt FROM trees WHERE user_id = NEW.user_id;
  IF cnt >= lim THEN
    RAISE EXCEPTION 'TREE_LIMIT_REACHED' USING ERRCODE = 'P0001', HINT = 'Upgrade to add more trees';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS enforce_tree_limit ON trees;
CREATE TRIGGER enforce_tree_limit BEFORE INSERT ON trees FOR EACH ROW EXECUTE FUNCTION public.enforce_tree_limit();

CREATE OR REPLACE FUNCTION public.enforce_tree_active() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR coalesce(auth.role(), '') = 'service_role' THEN RETURN NEW; END IF;
  IF NEW.tree_id IS NOT NULL AND NOT public.is_tree_active(NEW.tree_id) THEN
    RAISE EXCEPTION 'TREE_READ_ONLY' USING ERRCODE = 'P0001', HINT = 'This tree is read-only on the current plan';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS enforce_tree_active ON treatment_logs;
CREATE TRIGGER enforce_tree_active BEFORE INSERT ON treatment_logs FOR EACH ROW EXECUTE FUNCTION public.enforce_tree_active();
DROP TRIGGER IF EXISTS enforce_tree_active ON photos;
CREATE TRIGGER enforce_tree_active BEFORE INSERT ON photos FOR EACH ROW EXECUTE FUNCTION public.enforce_tree_active();
DROP TRIGGER IF EXISTS enforce_tree_active ON alert_configs;
CREATE TRIGGER enforce_tree_active BEFORE INSERT ON alert_configs FOR EACH ROW EXECUTE FUNCTION public.enforce_tree_active();

-- ── Protect the new columns from self-editing (extends 021)
CREATE OR REPLACE FUNCTION public.protect_profile_columns() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR coalesce(auth.role(), '') = 'service_role' OR public.is_admin() THEN
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.plan IS DISTINCT FROM OLD.plan
     OR NEW.plan_expires_at IS DISTINCT FROM OLD.plan_expires_at
     OR NEW.max_trees IS DISTINCT FROM OLD.max_trees
     OR NEW.max_photos_per_tree IS DISTINCT FROM OLD.max_photos_per_tree
     OR NEW.payment_provider IS DISTINCT FROM OLD.payment_provider
     OR NEW.payment_customer_id IS DISTINCT FROM OLD.payment_customer_id
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.trial_ends_at IS DISTINCT FROM OLD.trial_ends_at
     OR NEW.trial_reminder_sent_at IS DISTINCT FROM OLD.trial_reminder_sent_at
  THEN
    RAISE EXCEPTION 'Not allowed to change protected profile fields' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
