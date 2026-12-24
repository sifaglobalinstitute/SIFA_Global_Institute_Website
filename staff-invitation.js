(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const cfg = window.SIFA_SUPABASE_CONFIG || {};
  const form = $('invitePasswordForm');
  const acceptButton = $('inviteAcceptExisting');
  const status = $('inviteStatus');
  const setStatus = (text, type='') => {
    status.textContent = text;
    status.className = 'invite-message' + (type ? ' ' + type : '');
  };

  if (!window.supabase?.createClient || !cfg.url || !cfg.anonKey) {
    setStatus('The SIFA account service is temporarily unavailable. Please try again later.', 'error');
    return;
  }

  const sb = window.supabase.createClient(cfg.url, cfg.anonKey, window.SIFA_AUTH_OPTIONS);
  let invitedUserId = null;

  async function callInvitationAction(action, payload={}) {
    const {data, error} = await sb.auth.getSession();
    if (error) throw error;
    const session = data.session;
    if (!session?.access_token) {
      throw new Error('Your invitation session is missing or has expired. Open the latest SIFA invitation email again.');
    }

    const response = await fetch(`${cfg.url}/functions/v1/sifa-admin-api`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: cfg.anonKey,
        Authorization: `Bearer ${session.access_token}`
      },
      body: JSON.stringify({action, ...payload}),
      signal: AbortSignal.timeout(20000)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'The invitation could not be verified.');

    const latest = await sb.auth.getSession();
    if (latest.data.session?.user.id !== session.user.id) {
      throw new Error('Your account session changed. Please reopen your invitation link.');
    }
    return result;
  }

  async function getInvitationStatusWithRetry() {
    let lastError;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await callInvitationAction('get_staff_invitation_status');
      } catch (error) {
        lastError = error;
        if (attempt < 4) await new Promise(resolve => setTimeout(resolve, 900));
      }
    }
    throw lastError || new Error('Your invitation could not be verified.');
  }

  function showAccepted(message) {
    form.hidden = true;
    acceptButton.hidden = true;
    $('inviteContinue').hidden = false;
    $('invitePasswordHelp').hidden = false;
    setStatus(message || 'Your SIFA staff invitation has been accepted. Your assigned access is now active.', 'success');
  }

  async function initialize() {
    form.hidden = true;
    acceptButton.hidden = true;
    try {
      const {data, error} = await sb.auth.getSession();
      if (error) throw error;
      if (!data.session?.access_token) {
        throw new Error('Open the confirmation link from your SIFA invitation email. The link may have expired.');
      }

      const {data: userData, error: userError} = await sb.auth.getUser();
      if (userError || !userData.user) {
        throw new Error('Your invitation session could not be verified. Please request a new invitation.');
      }
      if (!userData.user.email_confirmed_at) {
        throw new Error('Your email has not been confirmed. Open the confirmation link in your SIFA invitation email first.');
      }

      const invitation = await getInvitationStatusWithRetry();
      $('inviteIntro').textContent = invitation.requires_password === true
        ? 'Confirm your invitation and create a password to access your assigned SIFA workspace.'
        : 'Review your assigned responsibilities and accept the invitation. If you need a password, you can securely set one from the Staff Console after acceptance.';
      invitedUserId = userData.user.id;
      $('inviteIdentity').hidden = false;
      $('inviteIdentity').textContent = `${userData.user.email || 'Staff account'} · ${String(invitation.position_title || invitation.role || 'Staff member')} · ${String(invitation.role || 'staff').replaceAll('_', ' ')}`;
      const permissionLabels = {
        admissions:'Admissions and applications',
        scholarships:'Scholarships',
        students:'Student records and enrollments',
        certificates:'Certificates',
        payments:'Payment approvals',
        finance:'Finance and payment receipts',
        classroom:'Classroom materials and resources'
      };
      const permissionList = $('invitePermissionList');
      permissionList.replaceChildren();
      for (const key of invitation.permissions || []) {
        const item = document.createElement('li');
        item.textContent = permissionLabels[key] || String(key);
        permissionList.append(item);
      }
      $('inviteResponsibilities').hidden = false;
      try { history.replaceState(null, '', location.pathname); } catch {}

      if (invitation.active === true) {
        const finalized = await callInvitationAction('accept_staff_invitation');
        showAccepted(finalized.message || 'Your SIFA staff invitation has already been accepted. Your assigned access is active.');
        return;
      }

      if (invitation.requires_password === true) {
        form.hidden = false;
        setStatus('Your email is confirmed. Create your password to complete the invitation. Your SIFA staff access will activate after this step.', 'success');
      } else {
        acceptButton.hidden = false;
        setStatus('Your identity is verified. Review and accept your assigned SIFA staff responsibilities to activate access.', 'success');
      }
    } catch (error) {
      form.hidden = true;
      acceptButton.hidden = true;
      setStatus(error.message || 'Unable to verify this invitation. Please contact the SIFA owner.', 'error');
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    if (submit.disabled || !invitedUserId) return;
    const password = form.elements.password.value;
    const confirm = form.elements.confirm.value;
    const bytes = new TextEncoder().encode(password).length;
    if (password.length < 12 || bytes > 72) {
      setStatus('Use a password of at least 12 characters and no more than 72 UTF-8 bytes.', 'error');
      return;
    }
    if (password !== confirm) {
      setStatus('The passwords do not match. Please check both fields.', 'error');
      return;
    }

    submit.disabled = true;
    submit.textContent = 'Completing account setup…';
    try {
      const result = await callInvitationAction('accept_staff_invitation', {password});
      if (result.active !== true) throw new Error('Your invitation was not activated. Please contact the SIFA owner.');
      showAccepted(result.message);
      form.reset();
    } catch (error) {
      setStatus(error.message || 'Your password could not be saved. Please try again.', 'error');
    } finally {
      submit.disabled = false;
      submit.textContent = 'Confirm invitation & set password';
    }
  });

  acceptButton.addEventListener('click', async () => {
    if (acceptButton.disabled || !invitedUserId) return;
    acceptButton.disabled = true;
    acceptButton.textContent = 'Activating assigned access…';
    try {
      const result = await callInvitationAction('accept_staff_invitation');
      if (result.active !== true) throw new Error('Your invitation was not activated. Please contact the SIFA owner.');
      showAccepted(result.message);
    } catch (error) {
      setStatus(error.message || 'Your invitation could not be accepted. Please try again.', 'error');
    } finally {
      acceptButton.disabled = false;
      acceptButton.textContent = 'Accept SIFA staff responsibilities';
    }
  });

  void initialize();
})();
