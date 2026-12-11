BEGIN;

ALTER TABLE public.sifa_enrollments
ADD COLUMN IF NOT EXISTS classroom_access_authorized
    boolean NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS classroom_access_authorized_by
    uuid,
ADD COLUMN IF NOT EXISTS classroom_access_authorized_at
    timestamptz,
ADD COLUMN IF NOT EXISTS classroom_access_authorization_reason
    text;

NOTIFY pgrst, 'reload schema';

COMMIT;
