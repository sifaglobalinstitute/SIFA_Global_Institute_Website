(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const panel = $('staffSettingsPanel'), status = $('staffSettingsStatus');
  const cfg = window.SIFA_SUPABASE_CONFIG || {};
  const roles = ['administrator', 'coordinator', 'finance_reviewer', 'instructor'];
  let owner = null, user = null, busy = false, blocked = false;
  const notice = (id, text, error = false) => {
    const el = $(id); el.textContent = text; el.dataset.error = String(error);
    el.setAttribute('role', error ? 'alert' : 'status');
  };
  const finish = (text, error = false) => {
    window.SIFASetBusy?.(status, false); status.removeAttribute('data-sifa-busy');
    notice('staffSettingsStatus', text, error);
  };
  function deny(text) {
    blocked = true; owner = null; user = null; panel.hidden = true;
    for (const form of panel.querySelectorAll('form')) form.reset();
    const avatar = $('settingsAvatar'); window.SIFAClearStaffPhoto?.(avatar); avatar.textContent = 'S';
    for (const id of ['settingsName','settingsRole','settingsEmail','roleValue','emailValue','verifiedValue','createdValue']) $(id).textContent = '';
    finish(text + ' Return to the Staff Console or reload this page to try again.', true);
  }
  if (!window.supabase || !cfg.url || !cfg.anonKey) { deny('The account service could not start.'); return; }
  const sb = window.supabase.createClient(cfg.url, cfg.anonKey, window.SIFA_AUTH_OPTIONS);
  const bucket = sb.storage.from('sifa-staff-photos');
  const path = () => `${owner}/avatar.jpg`;
  const pretty = value => String(value).replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
  async function verifyStaff() {
    const {data, error} = await sb.auth.getSession();
    if (error) throw error;
    const session = data.session;
    if (blocked || !session?.access_token || (owner && session.user.id !== owner)) {
      deny('An authorized staff session is required.'); throw new Error('Staff session unavailable.');
    }
    const response = await fetch(`${cfg.url}/functions/v1/sifa-admin-api`, {
      method: 'POST', headers: {'Content-Type':'application/json', apikey:cfg.anonKey, Authorization:`Bearer ${session.access_token}`},
      body: JSON.stringify({action:'whoami'}), signal: AbortSignal.timeout(20000)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.active !== true || !roles.includes(result.role)) {
      if (response.status === 401 || response.status === 403 || (response.ok && result.active !== true)) deny('Staff access could not be verified.');
      throw new Error('Staff access could not be verified. Please reload and try again.');
    }
    const {data: verified, error: userError} = await sb.auth.getUser();
    if (blocked || userError || verified.user?.id !== session.user.id || (owner && owner !== verified.user.id)) {
      deny('Your staff session changed or could not be verified.'); throw new Error('Session unavailable.');
    }
    return {user:verified.user, role:result.role};
  }
  function render(u, role, populate = false) {
    const name = String(u.user_metadata?.full_name || u.user_metadata?.name || 'Staff member');
    $('settingsName').textContent = name; $('settingsRole').textContent = pretty(role);
    $('settingsEmail').textContent = u.email || 'Not available'; $('emailValue').textContent = u.email || 'Not available';
    $('roleValue').textContent = pretty(role); $('verifiedValue').textContent = u.email_confirmed_at ? 'Confirmed' : 'Not confirmed';
    $('createdValue').textContent = u.created_at ? new Date(u.created_at).toLocaleDateString(undefined, {year:'numeric',month:'long',day:'numeric'}) : 'Not available';
    if (populate) {
      const form = $('profileForm');
      form.elements.full_name.value = u.user_metadata?.full_name || u.user_metadata?.name || '';
      form.elements.staff_phone.value = u.user_metadata?.staff_phone || '';
      form.elements.staff_country.value = u.user_metadata?.staff_country || '';
    }
    const avatar = $('settingsAvatar');
    const textNode = Array.from(avatar.childNodes).find(n => n.nodeType === Node.TEXT_NODE);
    const initials = name.trim().split(/\s+/).slice(0,2).map(x=>x[0] || '').join('').toUpperCase() || 'S';
    if (textNode) textNode.textContent = initials; else avatar.prepend(document.createTextNode(initials));
  }
  async function action(statusId, label, task) {
    if (busy || blocked || panel.hidden || !owner) return;
    busy = true;
    const controls = Array.from(panel.querySelectorAll('button,input')).map(el=>[el,el.disabled]);
    controls.forEach(([el])=>el.disabled = true);
    notice(statusId, label); window.SIFASetBusy?.($(statusId), true); panel.setAttribute('aria-busy','true');
    try {
      const checked = await verifyStaff(); user = checked.user;
      const text = await task(checked);
      if (!blocked) notice(statusId, text);
    } catch (error) {
      if (!blocked) notice(statusId, error?.message || 'Unable to complete this request. Please try again.', true);
    } finally {
      window.SIFASetBusy?.($(statusId), false); panel.removeAttribute('aria-busy');
      controls.forEach(([el,disabled])=>el.disabled=disabled); busy=false;
    }
  }
  function listen(formId, statusId, label, handler) {
    $(formId).addEventListener('submit', e=>{
      e.preventDefault(); if (busy || blocked) return;
      const form = e.currentTarget, fields = new FormData(form);
      void action(statusId,label, checked=>handler(form,fields,checked));
    });
  }
  listen('profileForm','profileStatus','Saving your profile…', async (form, fields, checked)=>{
    const full_name = String(fields.get('full_name')).trim();
    if (full_name.length < 2 || full_name.length > 160) throw new Error('Enter a name between 2 and 160 characters.');
    const data = {full_name,staff_phone:String(fields.get('staff_phone') || '').trim().slice(0,40),staff_country:String(fields.get('staff_country') || '').trim().slice(0,100)};
    const result = await sb.auth.updateUser({data}); if (result.error) throw result.error;
    const {data: confirmed,error} = await sb.auth.getUser();
    if (error || confirmed.user?.id !== owner || Object.keys(data).some(k=>confirmed.user.user_metadata?.[k] !== data[k])) throw new Error('We could not verify that the changes were saved. Reload to check your profile.');
    user=confirmed.user; render(user,checked.role,true); return 'Your profile has been saved and verified.';
  });
  async function preparePhoto(file) {
    if (!(file instanceof File) || !file.size || file.size > 8*1024*1024 || !['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Choose a JPEG, PNG or WebP image up to 8 MB.');
    const image = await createImageBitmap(file);
    try {
      if (!image.width || !image.height || image.width*image.height > 40000000) throw new Error('Choose a smaller image (up to 40 megapixels).');
      const canvas=document.createElement('canvas'); canvas.width=canvas.height=512;
      const ctx=canvas.getContext('2d'); if (!ctx) throw new Error('Image processing is unavailable in this browser.');
      const side=Math.min(image.width,image.height); ctx.fillStyle='#fff'; ctx.fillRect(0,0,512,512);
      ctx.drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,512,512);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.88));
      if (!blob || blob.size > 2097152) throw new Error('The photograph could not be prepared.'); return blob;
    } finally { image.close(); }
  }
  listen('photoForm','photoStatus','Preparing and uploading your photograph…', async (form,fields)=>{
    const file=await preparePhoto(fields.get('photo'));
    if (blocked || !owner) throw new Error('Staff session unavailable.');
    const {error}=await bucket.upload(path(),file,{contentType:'image/jpeg',upsert:true,cacheControl:'0'}); if(error)throw error;
    form.reset(); const shown=await window.SIFAStaffPhoto?.(sb,owner,$('settingsAvatar'));
    return shown ? 'Profile photograph updated.' : 'Upload completed, but the preview could not be verified. Reload to check.';
  });
  const photoRemoveConfirmation = $('photoRemoveConfirmation');
  $('removePhoto').addEventListener('click',()=>{
    if(busy || blocked)return;
    notice('photoStatus','');
    photoRemoveConfirmation.hidden=false;
    $('confirmPhotoRemoval').focus();
  });
  $('cancelPhotoRemoval').addEventListener('click',()=>{
    photoRemoveConfirmation.hidden=true;
    $('removePhoto').focus();
  });
  $('confirmPhotoRemoval').addEventListener('click',()=>{
    if(busy || blocked)return;
    photoRemoveConfirmation.hidden=true;
    void action('photoStatus','Removing your photograph…',async()=>{
      const {data,error}=await bucket.remove([path()]); if(error)throw error;
      const avatar=$('settingsAvatar'); window.SIFAClearStaffPhoto?.(avatar); $('photoForm').reset();
      return Array.isArray(data)&&data.length ? 'Profile photograph removed.' : 'No photograph was removed; it may already be absent. Reload to confirm.';
    });
  });
  listen('emailForm','emailStatus','Requesting email change…',async(form,fields,checked)=>{
    const email=String(fields.get('email')).trim();
    if(email.toLowerCase()===String(checked.user.email||'').toLowerCase())throw new Error('This is already your login email address.');
    const {error}=await sb.auth.updateUser({email},{emailRedirectTo:new URL('sifa-staff-account.html',location.href).href});
    if(error)throw error; form.reset(); return 'Email change requested. Follow the confirmation instructions sent to the relevant inboxes. Your account may require you to sign in again.';
  });
  listen('passwordForm','passwordStatus','Changing your password…',async(form,fields)=>{
    const password=String(fields.get('password')), current_password=String(fields.get('current'));
    try {
      if(password.length<12 || new TextEncoder().encode(password).length>72)throw new Error('Use a new password of at least 12 characters and at most 72 UTF-8 bytes.');
      if(password!==String(fields.get('confirm')))throw new Error('The new passwords do not match.');
      if(password===current_password)throw new Error('Choose a different new password.');
      const {error}=await sb.auth.updateUser({password,current_password}); if(error)throw error;
      return 'Password changed successfully. Consider signing out other sessions if you suspect unauthorized access.';
    } finally { form.reset(); }
  });
  for(const [id,scope] of [['localLogout','local'],['globalLogout','global']]) {
    $(id).addEventListener('click',()=>{
      if(busy || blocked || (scope==='global' && !window.confirm('Sign out all SIFA sessions for this account?')))return;
      void action('sessionStatus','Signing out…',async()=>{
        const {error}=await sb.auth.signOut({scope}); if(error)throw error;
        location.replace('sifa-admin.html'); return 'Signed out.';
      });
    });
  }
  sb.auth.onAuthStateChange((event,session)=>{
    if(event==='SIGNED_OUT' || (owner && session && session.user.id!==owner)) deny('You are no longer signed in to this staff account.');
  });
  const timer=setTimeout(()=>{if(panel.hidden&&!blocked){window.SIFASetBusy?.(status,false);notice('staffSettingsStatus','Verification is taking longer than expected. Reload this page if it does not finish.');}},30000);
  (async()=>{
    try {
      const checked=await verifyStaff(); if(blocked)return;
      user=checked.user;owner=user.id;render(user,checked.role,true);panel.hidden=false;finish('Staff access verified.');
      void window.SIFAStaffPhoto?.(sb,owner,$('settingsAvatar'));
    } catch(error){if(!blocked)deny(error?.message||'Unable to open staff settings.');}
    finally {clearTimeout(timer);}
  })();
})();
