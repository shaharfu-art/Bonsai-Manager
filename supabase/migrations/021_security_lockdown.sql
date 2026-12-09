-- Security step 1: lock down writes that were open to every signed-in (or even anonymous) user.

-- ── Helper: is the caller an admin? (SECURITY DEFINER avoids RLS recursion on user_profiles)
CREATE OR REPLACE FUNCTION public.is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM user_profiles WHERE id = auth.uid() AND role = 'admin');
$$;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

-- ── A. user_profiles: users update only their own row; admins any row
DROP POLICY IF EXISTS "Users update profiles" ON user_profiles;
DROP POLICY IF EXISTS "Users update own profile" ON user_profiles;
DROP POLICY IF EXISTS "Admins update all profiles" ON user_profiles;
CREATE POLICY "Users update own profile or admin" ON user_profiles FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (id = auth.uid() OR public.is_admin());

-- Sensitive columns can be changed only by admins or the server (service role / SQL).
CREATE OR REPLACE FUNCTION public.protect_profile_columns() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Server-side (service role, migrations, SQL editor) and admins may change anything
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
  THEN
    RAISE EXCEPTION 'Not allowed to change protected profile fields' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_profile_columns ON user_profiles;
CREATE TRIGGER protect_profile_columns BEFORE UPDATE ON user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_columns();

-- ── B. trees: remove the open UPDATE policy; keep likes_count correct with a trigger instead
DROP POLICY IF EXISTS "Anyone can update tree likes_count" ON trees;

CREATE OR REPLACE FUNCTION public.sync_tree_likes_count() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE tid uuid := coalesce(NEW.tree_id, OLD.tree_id);
BEGIN
  UPDATE trees SET likes_count = (SELECT count(*) FROM tree_likes WHERE tree_id = tid) WHERE id = tid;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS tree_likes_count_sync ON tree_likes;
CREATE TRIGGER tree_likes_count_sync AFTER INSERT OR DELETE ON tree_likes
  FOR EACH ROW EXECUTE FUNCTION public.sync_tree_likes_count();

-- One-time recompute so existing counts are exact
UPDATE trees t SET likes_count = sub.n
FROM (SELECT tr.id, count(tl.*) AS n FROM trees tr LEFT JOIN tree_likes tl ON tl.tree_id = tr.id GROUP BY tr.id) sub
WHERE sub.id = t.id AND t.likes_count IS DISTINCT FROM sub.n;

-- ── C. payment_logs: only the server writes (service role bypasses RLS anyway)
DROP POLICY IF EXISTS "Service role can insert payment logs" ON payment_logs;

-- ── D. notifications: you can only create notifications sent *by yourself*
DROP POLICY IF EXISTS "Authenticated can insert notifications" ON notifications;
CREATE POLICY "Users insert notifications from themselves" ON notifications FOR INSERT TO authenticated
  WITH CHECK (from_user_id = auth.uid());
