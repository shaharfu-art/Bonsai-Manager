-- Security step 2: restrict reads.
--  E. Full user_profiles rows are readable only by their owner and admins.
--     Other users see only safe public fields via the public_profiles view.
--  F. Photo files are readable only by their owner, or if the tree is visible to the caller
--     (own / public / friend / admin, per the trees RLS policies).

-- ── E1. Public view with safe fields only (runs as owner, so it bypasses user_profiles RLS)
CREATE OR REPLACE VIEW public.public_profiles
WITH (security_invoker = false) AS
  SELECT id, display_name, username, avatar_url, bio, is_public
  FROM public.user_profiles;

REVOKE ALL ON public.public_profiles FROM PUBLIC, anon;
GRANT SELECT ON public.public_profiles TO authenticated;

-- ── E2. Lock the full table to owner + admin
DROP POLICY IF EXISTS "Authenticated users can read profiles" ON user_profiles;
DROP POLICY IF EXISTS "Anyone reads own profile" ON user_profiles;
DROP POLICY IF EXISTS "Users read own profile" ON user_profiles;
DROP POLICY IF EXISTS "Admins read all profiles" ON user_profiles;
CREATE POLICY "Users read own profile or admin" ON user_profiles FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_admin());

-- ── E3. Find a user by EXACT email (for "add friend by email"), returning public fields only
CREATE OR REPLACE FUNCTION public.find_profile_by_email(p_email text)
RETURNS SETOF public.public_profiles
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT pp.* FROM public.public_profiles pp
  JOIN public.user_profiles up ON up.id = pp.id
  WHERE p_email IS NOT NULL AND length(trim(p_email)) > 3
    AND lower(up.email) = lower(trim(p_email))
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.find_profile_by_email(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_profile_by_email(text) TO authenticated;

-- ── F. Storage: no more anonymous reads of all photos
DROP POLICY IF EXISTS "Anyone can read bonsai storage" ON storage.objects;
DROP POLICY IF EXISTS "Users can read own photos" ON storage.objects;
CREATE POLICY "Read own or visible tree photos" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'bonsai-photos'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      -- path is {owner}/{tree_id}/{file}; the trees subquery runs with the caller's RLS,
      -- so it only matches trees the caller may see (own, public, friends, admin)
      OR EXISTS (SELECT 1 FROM public.trees t WHERE t.id::text = (storage.foldername(name))[2])
    )
  );
