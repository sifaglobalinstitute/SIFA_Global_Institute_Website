-- SIFA granular staff access and owner-controlled team management.
-- Run this migration AFTER backing up the database and confirming that
-- sifaglobalinstitute12@gmail.com is the active owner staff account.
BEGIN;

ALTER TABLE public.sifa_staff_roles
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_owner boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS permissions_initialized boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS position_title text;

DO $$
DECLARE
  v_owner_id uuid;
BEGIN
  SELECT id INTO v_owner_id
  FROM auth.users
  WHERE lower(email) = 'sifaglobalinstitute12@gmail.com'
  LIMIT 1;

  IF v_owner_id IS NULL THEN
    RAISE EXCEPTION 'Owner account sifaglobalinstitute12@gmail.com was not found in Supabase Auth. Stop and verify the owner email before continuing.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.sifa_staff_roles
    WHERE user_id = v_owner_id AND active IS TRUE
  ) THEN
    RAISE EXCEPTION 'The owner account exists but has no active SIFA staff role. Verify the staff role before continuing.';
  END IF;

  -- Exactly one account is marked as owner. The owner always receives every capability.
  UPDATE public.sifa_staff_roles
  SET is_owner = (user_id = v_owner_id);

  -- Existing non-owner accounts start with no operational permissions.
  -- The owner must explicitly assign each person's responsibilities.
  UPDATE public.sifa_staff_roles
  SET
    permissions = CASE
      WHEN user_id = v_owner_id THEN
        '["admissions","scholarships","students","certificates","payments","finance","classroom"]'::jsonb
      -- Existing non-owner staff start with no operational permissions.
      -- The owner assigns each person's actual responsibilities explicitly.
      ELSE
        '[]'::jsonb
    END,
    permissions_initialized = true,
    position_title = COALESCE(
      NULLIF(trim(position_title), ''),
      CASE
        WHEN user_id = v_owner_id THEN 'SIFA Owner'
        WHEN role = 'administrator' THEN 'Administrator'
        WHEN role = 'coordinator' THEN 'Team Leader / Coordinator'
        WHEN role = 'finance_reviewer' THEN 'Finance Officer / Reviewer'
        WHEN role = 'instructor' THEN 'Instructor / Staff Member'
        ELSE 'Staff Member'
      END
    )
  WHERE permissions_initialized IS FALSE OR user_id = v_owner_id;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'sifa_staff_roles_permissions_array_check'
      AND conrelid = 'public.sifa_staff_roles'::regclass
  ) THEN
    ALTER TABLE public.sifa_staff_roles
      ADD CONSTRAINT sifa_staff_roles_permissions_array_check
      CHECK (jsonb_typeof(permissions) = 'array');
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS sifa_staff_single_owner_idx
  ON public.sifa_staff_roles (is_owner)
  WHERE is_owner IS TRUE;

DO $$
BEGIN
  IF (SELECT count(*) FROM public.sifa_staff_roles WHERE is_owner IS TRUE AND active IS TRUE) <> 1 THEN
    RAISE EXCEPTION 'Exactly one active SIFA owner account must be configured.';
  END IF;
END $$;

COMMENT ON COLUMN public.sifa_staff_roles.is_owner IS
  'Protected SIFA owner account; owner status is never accepted from browser input.';
COMMENT ON COLUMN public.sifa_staff_roles.permissions IS
  'Explicit capability keys assigned by the SIFA owner.';
COMMENT ON COLUMN public.sifa_staff_roles.position_title IS
  'Display title for the staff member; this is not an authorization grant.';

CREATE OR REPLACE FUNCTION public.sifa_review_payment_receipt(p_receipt_id uuid, p_status text, p_reviewer uuid, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_receipt public.sifa_payment_receipts%ROWTYPE;
    v_invoice public.sifa_fee_invoices%ROWTYPE;
    v_quote public.sifa_payment_quotes%ROWTYPE;
    v_invoice_id uuid;
    v_owner uuid;
    v_now timestamptz := now();
    v_today date := (now() AT TIME ZONE 'UTC')::date;
BEGIN
    -- Execution is restricted to the trusted backend by grants below.
    IF p_receipt_id IS NULL OR p_status IS NULL
       OR p_status NOT IN ('approved', 'rejected') THEN
        RAISE EXCEPTION 'Invalid receipt decision';
    END IF;
    PERFORM 1 FROM public.sifa_staff_roles
    WHERE user_id = p_reviewer AND active = true
      AND (is_owner IS TRUE OR COALESCE(permissions, '[]'::jsonb) ? 'finance')
    FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active staff finance permission required';
    END IF;

    -- Acquire invoice lock before receipt/quote locks.
    SELECT invoice_id INTO v_invoice_id
    FROM public.sifa_payment_receipts WHERE id = p_receipt_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Receipt not found'; END IF;
    SELECT * INTO v_invoice FROM public.sifa_fee_invoices
    WHERE id = v_invoice_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found'; END IF;
    SELECT * INTO v_receipt FROM public.sifa_payment_receipts
    WHERE id = p_receipt_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Receipt not found'; END IF;
    IF v_receipt.invoice_id IS DISTINCT FROM v_invoice.id
       OR v_receipt.status IS DISTINCT FROM 'pending_review' THEN
        RAISE EXCEPTION 'Receipt no longer eligible for review';
    END IF;
    SELECT student_user_id INTO v_owner FROM public.sifa_enrollments
    WHERE id = v_invoice.enrollment_id FOR UPDATE;
    IF NOT FOUND OR v_owner IS NULL
       OR v_owner IS DISTINCT FROM v_receipt.student_user_id THEN
        RAISE EXCEPTION 'Receipt does not belong to invoice owner';
    END IF;

    IF v_invoice.status IS DISTINCT FROM 'receipt_submitted' THEN
        RAISE EXCEPTION
            'Invoice is not awaiting receipt review';
    END IF;

    IF p_status = 'approved' THEN

        IF v_receipt.claimed_amount IS NULL
           OR v_receipt.claimed_amount::text IN ('NaN','Infinity','-Infinity')
           OR v_receipt.claimed_amount <= 0
           OR v_invoice.amount_due IS NULL
           OR v_invoice.amount_due::text IN ('NaN','Infinity','-Infinity')
           OR v_invoice.amount_due <= 0 THEN
            RAISE EXCEPTION 'Invalid financial amount';
        END IF;
        IF NOT COALESCE(
            (v_receipt.claimed_currency = 'RWF' AND v_receipt.payment_method = 'Rwanda Mobile Money') OR
            (v_receipt.claimed_currency = 'TRY' AND v_receipt.payment_method = 'Ziraat Bank Transfer') OR
            (v_receipt.claimed_currency = 'USD' AND v_receipt.payment_method = 'Ziraat USD Bank Transfer'), false
        ) THEN RAISE EXCEPTION 'Invalid payment method or currency'; END IF;

        IF v_receipt.payment_quote_id IS NULL THEN
            -- Preserve submission behavior; hold overpayments for reconciliation.
            IF v_receipt.claimed_currency IS DISTINCT FROM v_invoice.currency
               OR v_receipt.claimed_amount IS DISTINCT FROM v_invoice.amount_due THEN
                RAISE EXCEPTION 'Direct payment requires exact invoice amount and currency';
            END IF;
        ELSE
            SELECT * INTO v_quote FROM public.sifa_payment_quotes
            WHERE id = v_receipt.payment_quote_id FOR UPDATE;
            IF NOT FOUND THEN RAISE EXCEPTION 'Payment quote not found'; END IF;
            -- Timely submissions may be reviewed after the quote's validity ends.
            IF v_quote.invoice_id IS DISTINCT FROM v_invoice.id
               OR v_quote.status IS DISTINCT FROM 'approved'
               OR v_quote.approved_by IS NULL
               OR v_quote.approved_at IS NULL OR v_quote.valid_until IS NULL
               OR v_receipt.submitted_at IS NULL
               OR v_receipt.submitted_at < v_quote.approved_at
               OR v_receipt.submitted_at >= v_quote.valid_until
               OR v_quote.payment_currency IS DISTINCT FROM v_receipt.claimed_currency
               OR v_quote.payment_method IS DISTINCT FROM v_receipt.payment_method
               OR v_quote.payable_amount IS DISTINCT FROM v_receipt.claimed_amount
               OR v_quote.exchange_rate IS NULL
               OR v_quote.exchange_rate::text IN ('NaN','Infinity','-Infinity')
               OR v_quote.exchange_rate <= 0 THEN
                RAISE EXCEPTION 'Receipt does not match a valid approved quote';
            END IF;
            IF v_quote.payable_amount IS DISTINCT FROM
   round(v_invoice.amount_due * v_quote.exchange_rate, 2)
               OR (v_quote.payment_currency = v_invoice.currency AND
                   (v_quote.exchange_rate <> 1 OR v_quote.payable_amount <> v_invoice.amount_due)) THEN
                RAISE EXCEPTION 'Approved quote no longer matches invoice';
            END IF;
        END IF;

        UPDATE public.sifa_fee_invoices
        SET status = 'paid'
        WHERE id = v_invoice.id;

        -- Activate only a current monthly-course enrollment.
        -- Never activate certificate-fee invoices.
        -- Never automatically reactivate suspended enrollments.
        IF v_invoice.invoice_type = 'monthly_course'
           AND v_invoice.period_start <= v_today
           AND v_invoice.period_end >= v_today THEN

            UPDATE public.sifa_enrollments
            SET status = 'active',
                updated_at = v_now
            WHERE id = v_invoice.enrollment_id
              AND student_user_id = v_receipt.student_user_id
              AND status = 'pending_payment'
              AND (start_date IS NULL OR start_date <= v_today)
              AND (end_date IS NULL OR end_date >= v_today);

        END IF;

    ELSE
        UPDATE public.sifa_fee_invoices
        SET status = 'unpaid'
        WHERE id = v_invoice.id;
    END IF;

    UPDATE public.sifa_payment_receipts
    SET status = p_status,
        reviewer_user_id = p_reviewer,
        reviewed_at = v_now,
        reviewer_note = NULLIF(TRIM(COALESCE(p_note, '')), '')
    WHERE id = v_receipt.id;

    INSERT INTO public.sifa_audit_log(
        actor_user_id,
        action,
        entity_type,
        entity_id,
        before_data,
        after_data,
        reason
    )
    VALUES (
        p_reviewer,
        'payment_receipt_review',
        'payment_receipt',
        v_receipt.id,
        jsonb_build_object(
            'receipt_status', v_receipt.status,
            'invoice_status', v_invoice.status
        ),
        jsonb_build_object(
            'receipt_status', p_status,
            'invoice_id', v_invoice.id,
            'invoice_status',
            CASE WHEN p_status = 'approved'
                 THEN 'paid' ELSE 'unpaid' END
        ),
        p_note
    );

    RETURN jsonb_build_object(
        'id', v_receipt.id,
        'invoice_id', v_receipt.invoice_id,
        'status', p_status,
        'reviewed_at', v_now
    );
END;
$function$;
REVOKE ALL ON FUNCTION public.sifa_review_payment_receipt(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sifa_review_payment_receipt(uuid, text, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.sifa_approve_payment_quote(
    p_invoice_id uuid,
    p_payment_method text,
    p_payment_currency text,
    p_payable_amount numeric,
    p_exchange_rate numeric,
    p_valid_until timestamp with time zone,
    p_approval_note text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_invoice public.sifa_fee_invoices%ROWTYPE;
    v_quote_id uuid;
    v_admin_id uuid;
    v_now timestamptz;
BEGIN
    v_admin_id := auth.uid();

    -- Verify active administrator authorization.
    PERFORM 1
    FROM public.sifa_staff_roles
    WHERE user_id = v_admin_id
      AND active = true
      AND (is_owner IS TRUE OR COALESCE(permissions, '[]'::jsonb) ? 'payments')
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Payment approval permission required';
    END IF;

    -- Validate payment method and currency.
    IF NOT COALESCE(
        (p_payment_currency = 'RWF'
         AND p_payment_method = 'Rwanda Mobile Money')
        OR
        (p_payment_currency = 'TRY'
         AND p_payment_method = 'Ziraat Bank Transfer')
        OR
        (p_payment_currency = 'USD'
         AND p_payment_method = 'Ziraat USD Bank Transfer'),
        false
    ) THEN
        RAISE EXCEPTION 'Invalid payment method or currency';
    END IF;

    -- Reject invalid financial values.
    IF p_payable_amount IS NULL
       OR p_payable_amount::text IN
          ('NaN', 'Infinity', '-Infinity')
       OR p_payable_amount <= 0
      OR p_payable_amount > 9999999999.99
OR p_payable_amount <> round(p_payable_amount, 2) THEN
        RAISE EXCEPTION 'Invalid payable amount';
    END IF;

    IF p_exchange_rate IS NULL
       OR p_exchange_rate::text IN
          ('NaN', 'Infinity', '-Infinity')
       OR p_exchange_rate <= 0
OR p_exchange_rate > 999999999999.99999999
OR p_exchange_rate <> round(p_exchange_rate, 8) THEN
        RAISE EXCEPTION 'Invalid exchange rate';
    END IF;

    IF p_approval_note IS NULL
       OR length(trim(p_approval_note)) < 10
       OR length(p_approval_note) > 1000 THEN
        RAISE EXCEPTION 'A detailed approval note is required';
    END IF;

    -- Lock invoice to serialize payment operations.
    SELECT *
    INTO v_invoice
    FROM public.sifa_fee_invoices
    WHERE id = p_invoice_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invoice not found';
    END IF;

    v_now := clock_timestamp();

    IF p_valid_until IS NULL
       OR p_valid_until <= v_now
       OR p_valid_until > v_now + interval '7 days' THEN
        RAISE EXCEPTION 'Quote validity must be within 7 days';
    END IF;

    IF v_invoice.status NOT IN ('unpaid', 'overdue') THEN
        RAISE EXCEPTION 'Invoice is not eligible for payment';
    END IF;

    IF v_invoice.amount_due IS NULL
       OR v_invoice.amount_due::text IN
          ('NaN', 'Infinity', '-Infinity')
       OR v_invoice.amount_due <= 0 THEN
        RAISE EXCEPTION 'Invalid invoice amount';
    END IF;

    -- Protect receipts awaiting verification.
    IF EXISTS (
        SELECT 1
        FROM public.sifa_payment_receipts
        WHERE invoice_id = p_invoice_id
          AND status = 'pending_review'
    ) THEN
        RAISE EXCEPTION
            'Cannot replace a quote while a receipt is under review';
    END IF;

    -- Verify conversion amount.
    IF p_payable_amount IS DISTINCT FROM
    round(v_invoice.amount_due * p_exchange_rate, 2)
THEN
        RAISE EXCEPTION 'Amount does not match the exchange rate';
    END IF;

    -- Same-currency quotes must match the invoice.
    IF v_invoice.currency = p_payment_currency
       AND (
           p_exchange_rate <> 1
           OR p_payable_amount <> v_invoice.amount_due
       ) THEN
        RAISE EXCEPTION 'Same-currency quote must match invoice';
    END IF;

    -- Expire old quotes without deleting financial history.
    UPDATE public.sifa_payment_quotes
    SET status = 'expired',
        updated_at = v_now
    WHERE invoice_id = p_invoice_id
      AND status = 'approved'
      AND valid_until <= v_now;

    -- An unexpired approved quote must not be replaced.
    IF EXISTS (
        SELECT 1
        FROM public.sifa_payment_quotes
        WHERE invoice_id = p_invoice_id
          AND status = 'approved'
    ) THEN
        RAISE EXCEPTION
            'An active approved quote already exists for this invoice';
    END IF;

    -- Create the replacement quote.
    INSERT INTO public.sifa_payment_quotes (
        invoice_id,
        payment_method,
        payment_currency,
        payable_amount,
        exchange_rate,
        status,
        approved_by,
        approved_at,
        valid_until,
        approval_note
    )
    VALUES (
        p_invoice_id,
        p_payment_method,
        p_payment_currency,
        p_payable_amount,
        p_exchange_rate,
        'approved',
        v_admin_id,
        v_now,
        p_valid_until,
        trim(p_approval_note)
    )
    RETURNING id INTO v_quote_id;

    INSERT INTO public.sifa_audit_log (
    actor_user_id,
    action,
    entity_type,
    entity_id,
    after_data,
    reason
)
VALUES (
    v_admin_id,
    'payment_quote_approved',
    'payment_quote',
    v_quote_id,
    jsonb_build_object(
        'invoice_id', p_invoice_id,
        'payment_currency', p_payment_currency,
        'payment_method', p_payment_method,
        'payable_amount', p_payable_amount,
        'exchange_rate', p_exchange_rate,
        'valid_until', p_valid_until
    ),
    trim(p_approval_note)
);

RETURN v_quote_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.sifa_approve_payment_quote(uuid, text, text, numeric, numeric, timestamp with time zone, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sifa_approve_payment_quote(uuid, text, text, numeric, numeric, timestamp with time zone, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.sifa_set_classroom_authorization(
 p_enrollment_id uuid, p_actor uuid, p_mode text, p_reason text,
 p_expires_at timestamptz DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
 e public.sifa_enrollments%ROWTYPE;
 v_after jsonb;
 v_now timestamptz;
BEGIN
 IF p_mode IS NULL OR p_mode NOT IN ('grant','revoke','grace') OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 8 AND 1000 THEN
  RAISE EXCEPTION 'A valid action and reason are required.';
 END IF;
 PERFORM 1 FROM public.sifa_staff_roles
 WHERE user_id=p_actor AND active=true
   AND (is_owner IS TRUE OR COALESCE(permissions,'[]'::jsonb) ? 'students')
 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active student-management permission required.'; END IF;
 SELECT * INTO e FROM public.sifa_enrollments WHERE id=p_enrollment_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Enrollment not found.'; END IF;
 v_now := clock_timestamp();
 IF p_mode <> 'revoke' THEN
  IF e.status NOT IN ('active','pending_payment') THEN RAISE EXCEPTION 'Enrollment is not eligible for authorization.'; END IF;
  IF NOT (EXISTS (SELECT 1 FROM public.sifa_public_applications a WHERE a.id=e.public_application_id AND a.linked_user_id=e.student_user_id AND a.program=e.program AND a.status='Accepted') OR EXISTS (SELECT 1 FROM public.applications a WHERE a.id=e.application_id AND a.user_id=e.student_user_id AND a.payload->>'course'=e.program AND a.status='Accepted')) THEN
   RAISE EXCEPTION 'A matching accepted application is required.';
  END IF;
 END IF;
 IF p_mode='grace' AND (p_expires_at IS NULL OR p_expires_at<=v_now OR p_expires_at>v_now+interval '31 days') THEN RAISE EXCEPTION 'Grace period must expire within 31 days.'; END IF;
 IF p_mode='grace' AND (e.start_date IS NULL OR e.end_date IS NULL OR e.end_date<(v_now AT TIME ZONE 'UTC')::date OR p_expires_at <= (e.start_date::timestamp AT TIME ZONE 'UTC')) THEN RAISE EXCEPTION 'Grace period must overlap the enrollment dates.'; END IF;
 UPDATE public.sifa_enrollments SET
  classroom_access_authorized=(p_mode<>'revoke'),
  classroom_access_authorized_by=CASE WHEN p_mode='revoke' THEN NULL ELSE p_actor END,
  classroom_access_authorized_at=CASE WHEN p_mode='revoke' THEN NULL ELSE v_now END,
  classroom_access_authorization_reason=CASE WHEN p_mode='revoke' THEN NULL ELSE trim(p_reason) END,
  status=CASE WHEN p_mode='grace' THEN 'active' ELSE status END,
  access_exception_reason=CASE WHEN p_mode='grace' THEN trim(p_reason) ELSE NULL END,
  access_exception_approved_by=CASE WHEN p_mode='grace' THEN p_actor ELSE NULL END,
  access_exception_expires_at=CASE WHEN p_mode='grace' THEN p_expires_at ELSE NULL END,
  updated_at=v_now
 WHERE id=e.id
 RETURNING jsonb_build_object('id',id,'status',status,'program',program,'classroom_access_authorized',classroom_access_authorized,'access_exception_expires_at',access_exception_expires_at) INTO v_after;
 INSERT INTO public.sifa_audit_log(actor_user_id,action,entity_type,entity_id,before_data,after_data,reason)
 VALUES(p_actor,'classroom_authorization_'||p_mode,'enrollment',e.id,jsonb_build_object('status',e.status,'classroom_access_authorized',e.classroom_access_authorized,'access_exception_expires_at',e.access_exception_expires_at),v_after,trim(p_reason));
 RETURN v_after;
END;
$$;
REVOKE ALL ON FUNCTION public.sifa_set_classroom_authorization(uuid, uuid, text, text, timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sifa_set_classroom_authorization(uuid, uuid, text, text, timestamp with time zone) TO service_role;

COMMIT;
