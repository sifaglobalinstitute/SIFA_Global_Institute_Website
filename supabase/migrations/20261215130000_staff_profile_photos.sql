-- Separate, private staff photograph storage. Run in Supabase SQL Editor once.
-- Does not alter staff roles, enrollment, student profiles, or authentication settings.
BEGIN;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='storage' AND c.relname='objects' AND c.relrowsecurity) THEN
    RAISE EXCEPTION 'Storage row-level security must be enabled before continuing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='sifa_staff_roles' AND c.relrowsecurity) THEN
    RAISE EXCEPTION 'Staff role row-level security must be enabled before continuing';
  END IF;
END $$;
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('sifa-staff-photos', 'sifa-staff-photos', false, 2097152, ARRAY['image/jpeg']::text[])
ON CONFLICT (id) DO NOTHING;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id='sifa-staff-photos' AND public=false
    AND file_size_limit=2097152 AND allowed_mime_types=ARRAY['image/jpeg']::text[]) THEN
    RAISE EXCEPTION 'Existing staff photo bucket has unexpected settings; review before proceeding';
  END IF;
END $$;

-- Only the signed-in caller's active role is tested; no user ID parameter or role data returned.
CREATE OR REPLACE FUNCTION public.sifa_can_manage_own_staff_photo()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS (
   SELECT 1 FROM public.sifa_staff_roles r
   WHERE r.user_id = auth.uid() AND r.active IS TRUE
   AND r.role::text IN ('administrator','coordinator','finance_reviewer','instructor')
 );
$$;
REVOKE ALL ON FUNCTION public.sifa_can_manage_own_staff_photo() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sifa_can_manage_own_staff_photo() TO authenticated;

-- Restrictive guards ensure other permissive policies cannot grant access to this bucket.
-- The predicate leaves all other buckets unchanged.
DROP POLICY IF EXISTS sifa_staff_photo_auth_guard ON storage.objects;
CREATE POLICY sifa_staff_photo_auth_guard ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
USING (CASE WHEN bucket_id = 'sifa-staff-photos' THEN
    name = (SELECT auth.uid())::text || '/avatar.jpg' AND (SELECT public.sifa_can_manage_own_staff_photo())
    ELSE true END)
WITH CHECK (CASE WHEN bucket_id = 'sifa-staff-photos' THEN
    name = (SELECT auth.uid())::text || '/avatar.jpg' AND (SELECT public.sifa_can_manage_own_staff_photo())
    ELSE true END);
DROP POLICY IF EXISTS sifa_staff_photo_anon_guard ON storage.objects;
CREATE POLICY sifa_staff_photo_anon_guard ON storage.objects AS RESTRICTIVE FOR ALL TO anon
USING (bucket_id <> 'sifa-staff-photos') WITH CHECK (bucket_id <> 'sifa-staff-photos');
DROP POLICY IF EXISTS sifa_staff_photo_own_object ON storage.objects;
CREATE POLICY sifa_staff_photo_own_object ON storage.objects AS PERMISSIVE FOR ALL TO authenticated
USING (bucket_id='sifa-staff-photos' AND name=(SELECT auth.uid())::text || '/avatar.jpg'
       AND (SELECT public.sifa_can_manage_own_staff_photo()))
WITH CHECK (bucket_id='sifa-staff-photos' AND name=(SELECT auth.uid())::text || '/avatar.jpg'
       AND (SELECT public.sifa_can_manage_own_staff_photo()));
COMMIT;
