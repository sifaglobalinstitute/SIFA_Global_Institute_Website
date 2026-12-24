(() => {
 const cfg=window.SIFA_SUPABASE_CONFIG||{};const $=id=>document.getElementById(id);const msg=(text,type='')=>{const el=$('adminMessage');if(text==='Please sign in to continue.' && !$('loginCard').classList.contains('hidden')){text='';type='';}el.textContent=text;el.className='admin-message'+(type?' '+type:'');el.setAttribute('role',type==='error'?'alert':'status');if(type==='error')el.scrollIntoView({block:'center',behavior:'smooth'});};
 if(!window.supabase||!cfg.url||!cfg.anonKey){finishStartup();msg('Supabase client is not configured.','error');return;}
 
const sb = window.supabase.createClient(
  cfg.url,
  cfg.anonKey,
  window.SIFA_AUTH_OPTIONS
);
let session = null;
let currentRole = "";
let isOwner = false;
let currentPermissions = [];
const OWNER_EMAIL = "sifaglobalinstitute12@gmail.com";
const ACCESS_MODEL_VERSION = 2;
const hasPermission = permission => isOwner || currentPermissions.includes(permission);

 // Session recovery: only retry the read-only identity check, never a write.
 let recoveryInFlight=null;
 const sessionReturnMessage='Please sign in to continue.';
 function sessionFailure(){const e=new Error(sessionReturnMessage);e.sifaSessionEnded=true;return e;}
 function showSignedOut(){window.SIFAClearStaffPhoto?.($('staffAvatar'));$('console').classList.add('hidden');$('loginCard').classList.remove('hidden');currentRole='';isOwner=false;currentPermissions=[];session=null;$('admin-team')?.classList.add('hidden');$('admin-activity')?.classList.add('hidden');$('teamAccessGroup')?.classList.add('hidden');$('teamAccessNav')?.classList.add('hidden');$('staffActivityNav')?.classList.add('hidden');setQuoteAccess(false);loadedCounts={};$('staffKpis').replaceChildren();for(const id of Object.keys(sectionMap))$(id)?.replaceChildren();$('staffWelcome').textContent='Staff Administration Portal';$('staffHeroEyebrow').textContent='SECURE STAFF WORKSPACE';$('staffHeroDescription').textContent='Secure access to SIFA institutional operations.';msg('');}
 async function endRejectedSession(userId){
   const {data}=await sb.auth.getSession();
   if(data.session && data.session.user.id!==userId)return;
   showSignedOut();
   try{const {error}=await sb.auth.signOut({scope:'local'});if(error)console.warn('SIFA local sign-out could not be confirmed:',error.message);}catch(e){console.warn('SIFA local sign-out failed:',e.message);}
 }
 async function api(action,payload={}){
   const {data,error}=await sb.auth.getSession();
   if(error)throw error;
   const initial=data.session;
   if(!initial?.access_token){showSignedOut();throw sessionFailure();}
   const request=token=>fetch(`${cfg.url}/functions/v1/sifa-admin-api`,{method:'POST',headers:{'Content-Type':'application/json',apikey:cfg.anonKey,Authorization:`Bearer ${token}`},body:JSON.stringify({action,...payload}),signal:AbortSignal.timeout(20000)});
   let r=await request(initial.access_token);
   if(r.status===401 && action==='whoami'){
     if(!recoveryInFlight)recoveryInFlight=sb.auth.refreshSession().finally(()=>{recoveryInFlight=null;});
     const refreshed=await recoveryInFlight;
     if(refreshed.error && (refreshed.error.status===0 || refreshed.error.status>=500 || refreshed.error.name==='AuthRetryableFetchError'))throw refreshed.error;
     const next=refreshed.data?.session;
     if(next?.user.id===initial.user.id && next.access_token)r=await request(next.access_token);
   }
   if(r.status===401){await endRejectedSession(initial.user.id);throw sessionFailure();}
   const b=await r.json().catch(()=>({}));
   if(!r.ok)throw Error(b.error||'The request could not be completed.');
   const latest=await sb.auth.getSession();
   if(latest.data.session?.user.id!==initial.user.id)throw sessionFailure();
   return b;
 }

 function button(label,handler,cls='btn btn-secondary'){const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=label;b.addEventListener('click',handler);return b;}

 // Shared, accessible institutional workflow dialog. No HTML interpolation.
 function workflowDialog(title, description, context, fields=[], tone='#166534', action='Confirm', acknowledgement='') {
   return new Promise(resolve => {
     const d=document.createElement('dialog');
     Object.assign(d.style,{position:'fixed',inset:'0',margin:'auto',width:'min(540px, calc(100vw - 32px))',maxHeight:'85vh',overflow:'auto',boxSizing:'border-box',border:'1px solid #d6e2ed',borderRadius:'16px',padding:'24px',background:'#fff',color:'#102c49',boxShadow:'0 20px 70px #0005'});
     const form=document.createElement('form');
     const add=(tag,text,parent=form)=>{const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;};
     add('p','SIFA GLOBAL INSTITUTE · STAFF ADMINISTRATION').className='small-muted';
     const heading=add('h2',title);heading.id='sifa-workflow-title';d.setAttribute('aria-labelledby',heading.id);
     add('p',description);if(context)add('p',context).style.cssText='background:#f1f5f9;padding:12px;border-radius:8px;white-space:pre-wrap;overflow-wrap:anywhere';
     const inputs={};
     for(const f of fields){const label=add('label',f.label);label.style.cssText='display:block;margin:12px 0;font-weight:600';const input=document.createElement(f.type==='textarea'?'textarea':'input');if(f.type!=='textarea')input.type=f.type||'text';input.required=true;if(f.minLength)input.minLength=f.minLength;if(f.value)input.value=f.value;input.style.cssText='display:block;width:100%;box-sizing:border-box;margin-top:6px;padding:10px;border:1px solid #cbd5e1;border-radius:8px';label.append(input);inputs[f.key]=input;}
     if(acknowledgement){const label=add('label','');const check=document.createElement('input');check.type='checkbox';check.required=true;check.style.cssText='display:inline-block;flex:none;width:18px;height:18px;min-width:18px;padding:0;margin:2px 0 0;vertical-align:middle';label.append(check,document.createTextNode(' '+acknowledgement));label.style.cssText='display:flex;align-items:flex-start;gap:9px;margin-top:14px;font-weight:600';}
     const controls=add('div','');controls.style.cssText='display:flex;flex-wrap:wrap;justify-content:flex-end;gap:10px;margin-top:20px';
     controls.append(button('Cancel',()=>d.close('cancel')));const ok=add('button',action,controls);ok.type='submit';ok.className='btn';ok.style.cssText=`background:${tone};color:white;border:1px solid ${tone};font-weight:700`;
     let result=null;form.addEventListener('submit',e=>{e.preventDefault();const values={};for(const f of fields){const v=inputs[f.key].value.trim();if(!v||v.length<(f.minLength||1)){inputs[f.key].setCustomValidity('Please enter a valid value.');inputs[f.key].reportValidity();inputs[f.key].setCustomValidity('');return;}if(f.type==='datetime-local'&&(!Number.isFinite(new Date(v).getTime())||new Date(v).getTime()<=Date.now())){inputs[f.key].setCustomValidity('Choose a future expiry date and time.');inputs[f.key].reportValidity();inputs[f.key].setCustomValidity('');return;}values[f.key]=f.type==='datetime-local'?new Date(v).toISOString():v;}result=values;d.close('confirm');});
     d.append(form);d.addEventListener('close',()=>{d.remove();resolve(d.returnValue==='confirm'?result:null);},{once:true});document.body.append(d);try{d.showModal();}catch{d.remove();resolve(null);}
   });
 }

 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
 const pretty=k=>({status:'Occupation / status',mode:'Learning mode',kinyarwanda:'Speaks Kinyarwanda',financialSupport:'Financial support requested',application_ref:'Application reference',monthly_discount_percent:'Monthly discount (%)',uploaded_photo:'Photograph uploaded',uploaded_identityDocument:'Identification uploaded',uploaded_educationCertificate:'Qualification uploaded'}[k]||k.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/_/g,' ').replace(/^./,c=>c.toUpperCase()));
 function fields(obj){const grid=el('div',undefined,'staff-fields');for(const [k,v] of Object.entries(obj||{})){if(v===null||v===undefined||v==='')continue;const f=el('div',undefined,'staff-field');f.append(el('small',pretty(k)));if(typeof v==='object'&&!Array.isArray(v))f.append(fields(v));else f.append(el('span',Array.isArray(v)?v.map(x=>typeof x==='object'?JSON.stringify(x):x).join(', '):String(v)));grid.append(f);}return grid;}
 function record(card,status,search){card.dataset.status=String(status||'').toLowerCase().replaceAll(' ','_');card.dataset.search=String(search||'').toLowerCase();return card;}
 function fold(title,child){const d=el('details',undefined,'staff-record');d.append(el('summary',title),child);return d;}

  const staffPermissionDefinitions=[
    {key:'admissions',label:'Admissions',description:'Applications, applicant documents and decisions'},
    {key:'scholarships',label:'Scholarships',description:'Scholarship requests and decisions'},
    {key:'students',label:'Students',description:'Enrollments, student status and classroom access'},
    {key:'certificates',label:'Certificates',description:'Certificate records, issue and revoke'},
    {key:'payments',label:'Payment approvals',description:'Payment quote approvals'},
    {key:'finance',label:'Finance',description:'Receipts, payment reviews and invoices'},
    {key:'classroom',label:'Classroom',description:'Course materials and learning resources'}
  ];
  const staffRoleOptions=[
    ['administrator','Administrator'],['coordinator','Coordinator'],
    ['finance_reviewer','Finance reviewer'],['instructor','Instructor']
  ];
  function teamMessage(text,type=''){
    const node=$('staffTeamMessage');if(!node)return;
    node.textContent=text;node.className='admin-message'+(type?' '+type:'');
  }
  function permissionPicker(selected=[],name='permissions'){
    const fieldset=el('fieldset',undefined,'staff-permission-picker');
    const legend=el('legend','Responsibilities');fieldset.append(legend);
    const grid=el('div',undefined,'staff-permission-grid');
    for(const permission of staffPermissionDefinitions){
      const label=el('label',undefined,'staff-permission-option');
      const input=document.createElement('input');input.type='checkbox';input.name=name;input.value=permission.key;input.checked=selected.includes(permission.key);
      const copy=el('span',undefined,'staff-permission-copy');copy.append(el('strong',permission.label),el('small',permission.description));
      label.append(input,copy);grid.append(label);
    }
    fieldset.append(grid);return fieldset;
  }
  function roleSelect(value){
    const select=document.createElement('select');select.name='role';select.required=true;
    for(const [key,label] of staffRoleOptions)select.add(new Option(label,key));
    select.value=value||'coordinator';return select;
  }
  function teamField(labelText,input){
    const label=el('label',labelText,'staff-team-field');label.append(input);return label;
  }
  function initials(name){
    return String(name||'S').trim().split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]).join('').toUpperCase()||'S';
  }
  function collapseWorkspaceAccordions(){
    document.querySelectorAll('.staff-nav-group,.staff-team-accounts-panel,.staff-invite-panel,.staff-member-edit,.staff-removed-accounts-panel,[data-sifa-receipt-group],[data-program],[data-enrollment-id]').forEach(panel=>{panel.open=false;});
  }
  function resetAllAccordions(){
    document.querySelectorAll('details').forEach(panel=>{panel.open=false;});
  }
  function setRefreshButtonLoading(button,loadingText,idleText,busy){
    if(!button)return;
    button.disabled=Boolean(busy);
    button.setAttribute('aria-busy',String(Boolean(busy)));
    if(busy){
      const spinner=document.createElement('span');
      spinner.className='staff-refresh-spinner';
      spinner.setAttribute('aria-hidden','true');
      button.replaceChildren(spinner,document.createTextNode(loadingText));
    }else{
      button.textContent=idleText;
      button.removeAttribute('aria-busy');
    }
  }
  function staffDateLabel(value){
    if(!value)return 'Date unavailable';
    const date=new Date(value);
    return Number.isNaN(date.getTime())?'Date unavailable':date.toLocaleString();
  }
  function filterTeamDirectory(){
    const host=$('staffMembersList');if(!host)return;
    const query=String($('staffTeamSearch')?.value||'').trim().toLowerCase();
    const status=String($('staffTeamStatus')?.value||'all');
    const cards=[...host.querySelectorAll('.staff-member-card')];
    let visible=0;
    for(const card of cards){
      const matchesText=!query||(card.dataset.search||'').includes(query);
      // Keep the protected owner visible for every status filter. The filter
      // is intended to narrow regular staff accounts, not hide the owner.
      const isProtectedOwner=card.dataset.teamStatus==='owner';
      const matchesStatus=isProtectedOwner||status==='all'||card.dataset.teamStatus===status;
      card.hidden=!(matchesText&&matchesStatus);
      if(!card.hidden)visible++;
    }
    const note=$('staffTeamNoResults');
    if(note)note.hidden=cards.length===0||visible>0;
  }
  function filterRemovedDirectory(){
    const host=$('removedStaffList');if(!host)return;
    const query=String($('staffRemovedSearch')?.value||'').trim().toLowerCase();
    for(const card of host.querySelectorAll('.staff-removed-card'))card.hidden=Boolean(query)&&!(card.dataset.search||'').includes(query);
  }
  function scrollToTeamSection(element){
    if(!element)return;
    element.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  }
  function focusCurrentTeam(status='all'){
    const search=$('staffTeamSearch');if(search)search.value='';
    const filter=$('staffTeamStatus');if(filter)filter.value=status;
    filterTeamDirectory();
    scrollToTeamSection(document.querySelector('.staff-directory-section'));
  }
  function focusRemovedAccounts(){
    const panel=$('staffRemovedPanel');if(!panel)return;
    const search=$('staffRemovedSearch');if(search)search.value='';
    filterRemovedDirectory();
    panel.open=true;
    scrollToTeamSection(panel);
  }
  async function permanentlyDeleteStaffAccount(item,triggerButton){
    const email=String(item?.email||'').trim().toLowerCase();
    const userId=String(item?.user_id||'').trim();
    if(!email||!userId){teamMessage('This staff record is missing its login identity. Refresh the team list before trying again.','error');return;}
    if(item.is_owner||email==='sifaglobalinstitute12@gmail.com'){
      teamMessage('The protected SIFA owner account cannot be deleted.','error');return;
    }
    const pending=item.invitation_pending===true;
    const active=item.active===true&&!pending;
    const statusText=pending?'pending invitation':active?'active staff account':item.status==='removed'?'removed staff account':'inactive staff account';
    const confirmation=await workflowDialog(
      'Permanently delete SIFA account',
      'This permanently deletes the Supabase login, cancels any pending invitation, removes the staff profile and photo, and erases this account’s SIFA staff-access activity entries. The person will no longer be able to sign in. This action cannot be undone.',
      'Account: '+email+'\nStatus: '+statusText+'\n\nThe account and its staff-access activity entries will disappear from Current team, Removed accounts and Staff access activity. Student, payment and classroom records are protected; SIFA will refuse deletion if those records are still linked to this login.',
      [{key:'confirm_email',label:'Type this exact email address to confirm: '+email,type:'email'}],
      '#a92f27','Delete permanently',
      'I understand this permanently deletes the SIFA login and all staff-access activity entries for this account.'
    );
    if(!confirmation)return;
    if(String(confirmation.confirm_email||'').trim().toLowerCase()!==email){
      teamMessage('The email address did not match. No account was deleted.','error');return;
    }
    const oldLabel=triggerButton?.textContent||'Delete permanently';
    if(triggerButton){triggerButton.disabled=true;triggerButton.textContent='Deleting…';}
    try{
      const result=await api('permanently_delete_staff_account',{user_id:userId});
      teamMessage(result.message||'The SIFA login and its staff-access activity entries were permanently deleted.','success');
      await Promise.all([loadTeamMembers(),loadRemovedStaff(),loadStaffActivity()]);
    }catch(error){
      teamMessage(error.message||'The SIFA login could not be permanently deleted.','error');
    }finally{
      if(triggerButton){triggerButton.disabled=false;triggerButton.textContent=oldLabel;}
    }
  }

  async function loadTeamMembers(showRefreshLoading=false){
    if(!isOwner)return;
    const host=$('staffMembersList');if(!host)return;
    const refreshButton=$('staffTeamRefresh');
    if(showRefreshLoading)setRefreshButtonLoading(refreshButton,'Refreshing team…','Refresh team',true);
    host.setAttribute('aria-busy','true');
    host.replaceChildren(el('p','Loading current team…','small-muted'));
    try{
      const result=await api('list_staff_members');
      host.replaceChildren();
      if($('staffTeamMessage')?.classList.contains('error'))teamMessage('Owner access verified. You have full institutional access.');
      const members=Array.isArray(result.items)?result.items:[];
      const staff=members.filter(member=>!member.is_owner);
      const activeCount=staff.filter(member=>member.active&&!member.invitation_pending).length;
      const pendingCount=staff.filter(member=>member.invitation_pending).length;
      $('staffTeamCount').textContent=String(activeCount);
      $('staffTeamPending').textContent=String(pendingCount);
      $('staffTeamTotal').textContent=String(members.length);
      const panelCount=$('staffTeamPanelCount');
      if(panelCount)panelCount.textContent=members.length===1?'1 account':members.length+' accounts';
      if(!members.length){host.append(el('p','No team accounts are currently registered. Invite a new administrator or staff member to begin.','staff-empty'));}
      else for(const member of members)host.append(renderTeamMember(member));
      filterTeamDirectory();
    }catch(error){
      host.replaceChildren(el('p',error.message||'Unable to load current team accounts.','admin-message error'));
      teamMessage(error.message||'Unable to refresh team accounts.','error');
    }finally{
      host.removeAttribute('aria-busy');
      if(showRefreshLoading)setRefreshButtonLoading(refreshButton,'Refreshing team…','Refresh team',false);
    }
  }

  function renderRemovedStaffMember(item){
    const card=el('article',undefined,'staff-removed-card');
    const permissions=(item.permissions||[]).map(key=>{
      const match=staffPermissionDefinitions.find(permission=>permission.key===key);
      return match?match.label:pretty(key);
    });
    const head=el('div',undefined,'staff-removed-card-head');
    const avatar=el('div',initials(item.full_name||item.email),'staff-member-avatar');
    if(item.photo_url){
      const img=document.createElement('img');img.src=item.photo_url;img.alt='';img.loading='lazy';
      img.onerror=()=>{avatar.textContent=initials(item.full_name||item.email);};
      avatar.replaceChildren(img);
    }
    const identity=el('div');
    const displayName=item.full_name&&item.full_name.toLowerCase()!==String(item.email||'').toLowerCase()?item.full_name:'Former staff member';
    identity.append(el('h4',displayName),el('p',item.email||'Email unavailable','staff-removed-email'));
    head.append(avatar,identity,el('span','Removed from SIFA','staff-removed-badge'));
    card.append(head);
    card.append(el('p','Former position: '+(item.position_title||pretty(item.role)||'Staff member')));
    card.append(el('p','Removed: '+staffDateLabel(item.removed_at)+' · By '+(item.removed_by||'SIFA owner')));
    card.append(el('p','Responsibilities: '+(permissions.length?permissions.join(', '):'None recorded')));
    if(item.reason)card.append(el('p','Note: '+item.reason));
    card.append(el('p','Staff access revoked. The Supabase login still exists until the owner permanently deletes it.'));
    const actions=el('div',undefined,'staff-removed-actions');
    const permanentDelete=button('Delete permanently',()=>permanentlyDeleteStaffAccount({...item,status:'removed'},permanentDelete),'btn btn-secondary staff-action-permanent-delete');
    actions.append(permanentDelete);card.append(actions);
    record(card,'removed',[item.full_name,item.email,item.position_title,item.role,permissions.join(' '),item.removed_by,item.reason].join(' '));
    return card;
  }
  async function loadRemovedStaff(){
    if(!isOwner)return;
    const host=$('removedStaffList');if(!host)return;
    host.setAttribute('aria-busy','true');
    host.replaceChildren(el('p','Loading removed accounts…','small-muted'));
    try{
      const result=await api('list_removed_staff');
      const items=Array.isArray(result.items)?result.items:[];
      host.replaceChildren();
      $('staffRemovedCount').textContent=String(items.length);
      const panelCount=$('staffRemovedPanelCount');
      if(panelCount)panelCount.textContent=items.length===1?'1 removed account':items.length+' removed accounts';
      if(!items.length)host.append(el('p','No staff accounts have been removed from SIFA.','staff-empty'));
      else for(const item of items)host.append(renderRemovedStaffMember(item));
      filterRemovedDirectory();
    }catch(error){
      host.replaceChildren(el('p',error.message||'Unable to load the removed accounts archive.','admin-message error'));
      $('staffRemovedCount').textContent='—';
      const panelCount=$('staffRemovedPanelCount');if(panelCount)panelCount.textContent='Unavailable';
    }finally{host.removeAttribute('aria-busy');}
  }

  async function loadStaffActivity(){
    if(!isOwner)return;
    const host=$('activity');
    if(!host)return;
    host.replaceChildren(el('p','Loading staff access activity…','small-muted'));
    try{
      const result=await api('list_staff_activity');
      const items=Array.isArray(result.items)?result.items:[];
      host.replaceChildren();
      if(!items.length){
        host.append(el('p','No staff access changes have been recorded yet.','staff-empty'));
        count('activity',0);
        return;
      }
      const actionLabels={
        staff_invited:'Staff invitation sent',
        staff_invitation_accepted:'Staff invitation accepted',
        staff_access_updated:'Responsibilities updated',
        staff_access_deactivated:'Staff account deactivated',
        staff_access_reactivated:'Staff account reactivated',
        staff_access_removed:'SIFA staff access removed',
        staff_account_permanently_deleted:'Staff login permanently deleted'
      };
      const permissionLabels=Object.fromEntries(staffPermissionDefinitions.map(item=>[item.key,item.label]));
      const transitionActions=new Set([
        'staff_invited','staff_invitation_accepted','staff_access_reactivated',
        'staff_access_deactivated','staff_access_removed','staff_account_permanently_deleted'
      ]);
      const laterStatusFor=(item)=>{
        const itemTime=Date.parse(item.created_at||'');
        if(!item.user_id||!Number.isFinite(itemTime))return null;
        return items
          .filter(candidate=>candidate.user_id===item.user_id&&transitionActions.has(candidate.action)&&Date.parse(candidate.created_at||'')>itemTime)
          .sort((a,b)=>Date.parse(b.created_at||'')-Date.parse(a.created_at||''))[0]||null;
      };
      for(const item of items){
        const card=el('details',undefined,'staff-activity-item');
        const action=item.action||'';
        const invited=action==='staff_invited';
        const removed=action==='staff_access_removed';
        const accepted=action==='staff_invitation_accepted';
        const permanentlyDeleted=action==='staff_account_permanently_deleted';
        const inactive=action==='staff_access_deactivated'||(action!=='staff_invited'&&!accepted&&!removed&&!permanentlyDeleted&&item.active===false);
        const pending=invited||item.invitation_pending===true;
        const laterStatus=invited?laterStatusFor(item):null;
        let statusText=permanentlyDeleted?'Login permanently deleted':removed?'Removed from SIFA':pending?'Awaiting acceptance':inactive?'Inactive':'Active';
        let statusClass=(permanentlyDeleted||removed)?'is-removed':pending?'is-pending':inactive?'is-inactive':'is-active';
        if(laterStatus){
          if(laterStatus.action==='staff_access_removed'){
            statusText='Removed after invitation';statusClass='is-removed';
          }else if(laterStatus.action==='staff_invitation_accepted'||laterStatus.action==='staff_access_reactivated'){
            statusText='Accepted later';statusClass='is-active';
          }else if(laterStatus.action==='staff_access_deactivated'){
            statusText='Deactivated later';statusClass='is-inactive';
          }else if(laterStatus.action==='staff_invited'){
            statusText='Reinvited later';statusClass='is-pending';
          }else if(laterStatus.action==='staff_account_permanently_deleted'){
            statusText='Login permanently deleted';statusClass='is-removed';
          }
        }
        const subjectName=String(item.full_name||'').trim();
        const targetEmail=String(item.target_email||'').trim();
        const nameIsEmail=Boolean(subjectName&&targetEmail&&subjectName.toLowerCase()===targetEmail.toLowerCase());
        const displayName=subjectName&&!nameIsEmail?subjectName:(targetEmail||'Name not recorded');
        const summary=el('summary',undefined,'staff-activity-summary');
        const summaryTop=el('div',undefined,'staff-activity-summary-topline');
        summaryTop.append(el('strong',actionLabels[action]||pretty(action)),el('span',statusText,'staff-activity-status '+statusClass));
        const summaryBottom=el('div',undefined,'staff-activity-summary-bottom');
        summaryBottom.append(el('span',displayName,'staff-activity-summary-name'),el('span',staffDateLabel(item.created_at),'staff-activity-summary-date'));
        summary.append(summaryTop,summaryBottom);

        const expanded=el('div',undefined,'staff-activity-expanded');
        expanded.append(el('div','Action by: '+(item.actor_name||'SIFA owner')+' · '+staffDateLabel(item.created_at),'staff-activity-meta'));
        const subject=el('div',undefined,'staff-activity-subject');
        subject.append(el('strong','Staff member: '+displayName));
        if(targetEmail&&subjectName&&!nameIsEmail)subject.append(el('p','Email: '+targetEmail));
        const position=item.position_title||pretty(item.role)||'';
        if(position)subject.append(el('p','Position / account type: '+position));
        const permissions=(item.permissions||[]).map(key=>permissionLabels[key]||pretty(key));
        let stateDetail=permanentlyDeleted
          ?'The Supabase login was permanently deleted. This historical activity record remains in SIFA. Student and financial records were checked before deletion.'
          :removed
          ?'SIFA staff workspace access was revoked. The login and student records were retained.'
          :invited?'Invitation email sent. No SIFA staff access is available until the recipient accepts and completes setup.'
          :accepted?'The recipient accepted the invitation. Assigned SIFA staff access is active.'
          :inactive?'SIFA staff access is inactive.'
          :'The assigned SIFA staff responsibilities were updated.';
        if(laterStatus?.action==='staff_account_permanently_deleted'){
          stateDetail='This account was later permanently deleted by the SIFA owner. The Supabase login no longer exists; this activity history is retained.';
        }else if(laterStatus?.action==='staff_access_removed'){
          stateDetail='This invitation was followed by a later removal of the same person from SIFA staff. See the later activity record for the final access change.';
        }else if(laterStatus?.action==='staff_invitation_accepted'||laterStatus?.action==='staff_access_reactivated'){
          stateDetail='The recipient later accepted the invitation and staff access was activated. See the later activity record for the exact change.';
        }else if(laterStatus?.action==='staff_access_deactivated'){
          stateDetail='The invitation was followed by activation and a later deactivation of SIFA staff access.';
        }else if(laterStatus?.action==='staff_invited'){
          stateDetail='A newer invitation was sent to this same account later. Check the newest invitation record for its current status.';
        }
        expanded.append(subject,el('p',stateDetail,'staff-activity-details'));
        if(permissions.length)expanded.append(el('p','Responsibilities: '+permissions.join(', ')));
        if(item.reason&&!/^(Staff account removed from the SIFA team by the owner|Staff invitation sent by owner; access remains inactive until acceptance|Staff access changed by owner)$/i.test(item.reason))expanded.append(el('p','Note: '+item.reason));
        card.append(summary,expanded);
        card.addEventListener('toggle',()=>{
          if(!card.open)return;
          host.querySelectorAll('.staff-activity-item[open]').forEach(other=>{if(other!==card)other.open=false;});
        });
        record(card,(permanentlyDeleted||removed)?'removed':pending?'pending':inactive?'inactive':'active',[
          action,item.full_name,item.target_email,item.role,item.position_title,item.actor_name,permissions.join(' '),item.reason
        ].join(' '));
        host.append(card);
      }
      count('activity',items.length);
    }catch(error){
      host.replaceChildren(el('p',error.message||'Unable to load staff access activity.','admin-message error'));
      count('activity',null);
    }
  }

  function renderTeamMember(member){
    const card=el('article',undefined,'staff-member-card'+(member.active?'':' is-inactive')+(member.invitation_pending?' is-pending':''));
    const permissionsList=Array.isArray(member.permissions)?member.permissions:[];
    const permissionSearch=permissionsList.join(' ');
    const teamStatus=member.is_owner?'owner':member.invitation_pending?'pending':member.active?'active':'inactive';
    card.dataset.teamStatus=teamStatus;
    record(card,teamStatus,[member.full_name,member.email,member.position_title,member.role,permissionSearch].join(' '));

    const head=el('div',undefined,'staff-member-head');
    const avatar=el('div',undefined,'staff-member-avatar');
    avatar.textContent=initials(member.full_name);
    if(member.photo_url){
      const img=document.createElement('img');img.src=member.photo_url;img.alt='';img.loading='lazy';
      img.onerror=()=>{avatar.textContent=initials(member.full_name);};
      avatar.replaceChildren(img);
    }
    const identity=el('div',undefined,'staff-member-identity');
    identity.append(
      el('strong',member.full_name||'Name not set'),
      el('span',member.email||''),
      el('small',(member.position_title||pretty(member.role))+' · '+pretty(member.role))
    );
    const status=el('span',member.is_owner?'Owner':member.invitation_pending?'Pending acceptance':member.active?'Active':'Inactive','staff-member-status'+(member.active?' is-active':member.invitation_pending?' is-pending':!member.is_owner?' is-inactive':''));
    head.append(avatar,identity,status);
    card.append(head);

    const permissionChips=el('div',undefined,'staff-member-permissions');
    if(member.is_owner){
      permissionChips.append(el('span','Full institutional access','staff-permission-chip is-owner'));
    }else{
      const permissionLabels=Object.fromEntries(staffPermissionDefinitions.map(item=>[item.key,item.label]));
      const assigned=permissionsList.map(key=>permissionLabels[key]||pretty(key));
      if(assigned.length)for(const label of assigned)permissionChips.append(el('span',label,'staff-permission-chip'));
      else permissionChips.append(el('span','No responsibilities assigned','staff-permission-chip is-empty'));
    }
    card.append(permissionChips);
    if(member.invitation_pending)card.append(el('p','Invitation sent. The account remains inactive until the recipient confirms the invitation and completes setup.','staff-member-pending-note'));
    if(member.is_owner){
      card.append(el('p','Protected owner account. Full access to every institutional workspace; editing, deactivation and removal are disabled.','small-muted'));
      return card;
    }

    const profilePanel=document.createElement('details');
    profilePanel.className='staff-member-edit';
    profilePanel.append(el('summary','Profile details and responsibilities'));
    const facts=el('div',undefined,'staff-member-profile-facts');
    const fact=(label,value)=>{const item=el('div',undefined,'staff-profile-fact');item.append(el('small',label),el('strong',value||'Not provided'));return item;};
    facts.append(
      fact('Email address',member.email),
      fact('Position',member.position_title||pretty(member.role)),
      fact('Account type',pretty(member.role)),
      fact('Account status',member.invitation_pending?'Pending acceptance':member.active?'Active':'Inactive'),
      fact('Added to team',staffDateLabel(member.created_at))
    );
    profilePanel.append(facts);

    const form=document.createElement('form');form.className='staff-member-form';
    const nameInput=document.createElement('input');nameInput.name='full_name';nameInput.value=member.full_name||'';nameInput.required=true;nameInput.maxLength=160;
    const titleInput=document.createElement('input');titleInput.name='position_title';titleInput.value=member.position_title||'';titleInput.maxLength=120;titleInput.placeholder='e.g. Admissions Coordinator';
    const emailInput=document.createElement('input');emailInput.type='email';emailInput.value=member.email||'';emailInput.readOnly=true;
    form.append(
      teamField('Full name',nameInput),
      teamField('Position title',titleInput),
      teamField('Login email',emailInput),
      el('p','The login email is the account identity and cannot be changed from this screen.','staff-member-email-note'),
      teamField('Account type',roleSelect(member.role)),
      permissionPicker(permissionsList)
    );
    const save=el('button','Save profile and responsibilities','btn btn-primary');save.type='submit';
    const saveActions=el('div',undefined,'staff-member-actions');saveActions.append(save);form.append(saveActions);
    profilePanel.append(form);

    const quickActions=el('div',undefined,'staff-member-quick-actions');
    const view=button('View details',()=>{
      profilePanel.open=!profilePanel.open;
      view.textContent=profilePanel.open?'Hide details':'View details';
      if(profilePanel.open)profilePanel.scrollIntoView({block:'nearest',behavior:'smooth'});
    });
    const edit=button('Edit profile',()=>{
      profilePanel.open=true;view.textContent='Hide details';
      profilePanel.scrollIntoView({block:'nearest',behavior:'smooth'});
      nameInput.focus({preventScroll:true});
    },'btn btn-secondary staff-action-edit');
    const toggle=button(member.active?'Deactivate':'Reactivate',()=>{},'btn btn-secondary '+(member.active?'is-danger':'is-positive'));
    const remove=button('Remove from SIFA',()=>{},'btn btn-secondary staff-action-remove');
    const permanentDelete=button('Delete permanently',()=>permanentlyDeleteStaffAccount(member,permanentDelete),'btn btn-secondary staff-action-permanent-delete');
    if(member.invitation_pending){toggle.disabled=true;toggle.textContent='Pending acceptance';toggle.title='The recipient must accept the invitation before staff access can be activated.';}
    quickActions.append(view,edit,toggle,remove,permanentDelete);
    card.append(quickActions,profilePanel);

    form.addEventListener('submit',async event=>{
      event.preventDefault();if(!form.reportValidity())return;
      const permissions=[...form.querySelectorAll('input[name="permissions"]:checked')].map(input=>input.value);
      if(member.active&&!permissions.length){teamMessage('An active staff account must have at least one responsibility. Deactivate the account if you want to remove all access.','error');return;}
      save.disabled=true;save.textContent='Saving changes…';
      try{
        const response=await api('save_staff_member',{
          user_id:member.user_id,email:member.email,full_name:nameInput.value.trim(),
          position_title:titleInput.value.trim(),role:form.elements.role.value,
          permissions,active:member.active
        });
        teamMessage(response.message||'Staff profile and responsibilities updated successfully.','success');
        await Promise.all([loadTeamMembers(),loadStaffActivity()]);
      }catch(error){teamMessage(error.message||'Could not save staff profile.','error');}
      finally{save.disabled=false;save.textContent='Save profile and responsibilities';}
    });

    toggle.addEventListener('click',async()=>{
      const nextActive=!member.active;
      const selectedPermissions=[...form.querySelectorAll('input[name="permissions"]:checked')].map(input=>input.value);
      if(nextActive&&!selectedPermissions.length){teamMessage('Assign at least one responsibility before reactivating this account.','error');return;}
      const memberName=member.full_name||member.email;
      const confirmation=await workflowDialog(
        nextActive?'Reactivate staff account':'Deactivate staff account',
        nextActive?'This will restore the staff member’s SIFA access using the responsibilities currently assigned below.':'This will immediately block the staff member from all assigned SIFA workspaces. Their login and institutional records will remain in place.',
        memberName+'\n'+member.email+'\n\nResponsibilities: '+(selectedPermissions.length?selectedPermissions.map(pretty).join(', '):'None'),
        [],nextActive?'#16834c':'#b42318',nextActive?'Reactivate account':'Deactivate account',
        nextActive?'I confirm that this staff member should regain SIFA access.':'I understand that this staff member will immediately lose SIFA staff access.'
      );
      if(!confirmation)return;
      toggle.disabled=true;toggle.textContent=nextActive?'Reactivating…':'Deactivating…';
      try{
        const response=await api('save_staff_member',{
          user_id:member.user_id,email:member.email,full_name:nameInput.value.trim()||member.full_name,
          position_title:titleInput.value.trim(),role:form.elements.role.value,
          permissions:selectedPermissions,active:nextActive
        });
        teamMessage(response.message||'Staff account status updated successfully.','success');
        await Promise.all([loadTeamMembers(),loadStaffActivity()]);
      }catch(error){teamMessage(error.message||'Could not update staff account status.','error');}
      finally{toggle.disabled=false;toggle.textContent=member.active?'Deactivate':'Reactivate';}
    });

    remove.addEventListener('click',async()=>{
      const confirmed=await workflowDialog(
        'Remove staff member from SIFA',
        'This removes the person from the current team and immediately revokes all SIFA staff workspace access. Their removal record will be retained in the Removed accounts archive.',
        (member.full_name||member.email)+'\n'+member.email+'\n\nTheir Supabase login and any student records will remain unchanged.',
        [],'#b42318','Remove from SIFA',
        'I understand that this person will lose SIFA staff access and will appear in the Removed accounts archive.'
      );
      if(!confirmed)return;
      view.disabled=true;edit.disabled=true;toggle.disabled=true;remove.disabled=true;remove.textContent='Removing…';
      try{
        const response=await api('remove_staff_member',{user_id:member.user_id});
        teamMessage(response.message||'Staff access has been revoked. The account is now in the Removed accounts archive.','success');
        await Promise.all([loadTeamMembers(),loadRemovedStaff(),loadStaffActivity()]);
        const removedPanel=$('staffRemovedPanel');if(removedPanel)removedPanel.open=true;
      }catch(error){teamMessage(error.message||'Could not remove this staff member.','error');}
      finally{view.disabled=false;edit.disabled=false;toggle.disabled=Boolean(member.invitation_pending);remove.disabled=false;remove.textContent='Remove from SIFA';}
    });
    return card;
  }

    const staffInviteForm=$('staffInviteForm');
  if(staffInviteForm)staffInviteForm.addEventListener('submit',async event=>{
    event.preventDefault();if(!isOwner){teamMessage('Only the owner can invite staff.','error');return;}
    if(!staffInviteForm.reportValidity())return;
    const button=staffInviteForm.querySelector('button[type="submit"]');
    const permissions=[...staffInviteForm.querySelectorAll('input[name="permissions"]:checked')].map(input=>input.value);
    if(!permissions.length){teamMessage('Select at least one responsibility before sending the invitation.','error');return;}
    button.disabled=true;button.textContent='Sending invitation…';
    const form=new FormData(staffInviteForm);
    try{
      const result=await api('save_staff_member',{
        full_name:String(form.get('full_name')||'').trim(),
        email:String(form.get('email')||'').trim(),
        position_title:String(form.get('position_title')||'').trim(),
        role:String(form.get('role')||'coordinator'),
        permissions,active:true
      });
      teamMessage(result.message||'Secure staff invitation created. The account remains pending until acceptance.','success');
      staffInviteForm.reset();
      const invitePanel=staffInviteForm.closest('details');if(invitePanel)invitePanel.open=false;
      await Promise.all([loadTeamMembers(),loadRemovedStaff(),loadStaffActivity()]);
      const accountsPanel=$('staffMembersList')?.closest('.staff-directory-section');if(accountsPanel)accountsPanel.scrollIntoView({block:'start',behavior:'smooth'});
    }catch(error){teamMessage(error.message||'Invitation failed. Check the email and try again.','error');}
    finally{button.disabled=false;button.textContent='Send invitation';}
  });
  $('staffPageRefresh')?.addEventListener('click',()=>{
    const refresh=$('staffPageRefresh');
    if(!refresh||refresh.disabled)return;
    resetAllAccordions();
    setRefreshButtonLoading(refresh,'Refreshing console…','↻ Refresh console',true);
    try{history.replaceState(null,'',location.pathname+location.search);}catch{}
    window.setTimeout(()=>window.location.reload(),80);
  });
  $('staffTeamSearch')?.addEventListener('input',filterTeamDirectory);
  $('staffTeamStatus')?.addEventListener('change',filterTeamDirectory);
  $('staffRemovedSearch')?.addEventListener('input',filterRemovedDirectory);
  $('staffTeamActiveStat')?.addEventListener('click',()=>focusCurrentTeam('active'));
  $('staffTeamPendingStat')?.addEventListener('click',()=>focusCurrentTeam('pending'));
  $('staffTeamTotalStat')?.addEventListener('click',()=>focusCurrentTeam('all'));
  $('staffRemovedStat')?.addEventListener('click',focusRemovedAccounts);
  $('staffTeamRefresh')?.addEventListener('click',()=>{
    document.querySelectorAll('.staff-invite-panel,.staff-member-edit,.staff-removed-accounts-panel').forEach(panel=>panel.open=false);
    void Promise.all([loadTeamMembers(true),loadRemovedStaff()]);
  });
  $('staffForgotPassword')?.addEventListener('click',async()=>{
    const button=$('staffForgotPassword');
    const email=String($('loginForm')?.elements?.email?.value||'').trim().toLowerCase();
    if(!email){msg('Enter the invited staff email address above first, then choose Set or reset password.','error');$('loginForm')?.elements?.email?.focus();return;}
    if(button?.disabled)return;
    if(button){button.disabled=true;button.textContent='Sending secure email…';}
    try{
      const redirectTo=new URL('student-portal.html',location.href).href;
      const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo});
      if(error)throw error;
      msg('If a SIFA account exists for this email, password setup instructions have been sent. Open the email link, set your password on the SIFA Student Portal, then return here to sign in.','success');
    }catch(error){msg(error.message||'The password setup email could not be sent. Please try again.','error');}
    finally{if(button){button.disabled=false;button.textContent='Set or reset password';}}
  });
  $('staffActivityNav')?.addEventListener('click',()=>{
    const panel=$('admin-activity');if(panel)panel.open=true;
  });
  $('admin-activity')?.addEventListener('toggle',()=>{
    const panel=$('admin-activity');const label=$('staffActivityToggleLabel');
    if(label&&panel)label.textContent=panel.open?'Hide activity':'View activity';
  });
  $('staffActivityRefresh')?.addEventListener('click',async()=>{
    const refreshButton=$('staffActivityRefresh');
    if(!refreshButton||refreshButton.disabled)return;
    setRefreshButtonLoading(refreshButton,'Refreshing activity…','Reload activity',true);
    try{await loadStaffActivity();}
    finally{setRefreshButtonLoading(refreshButton,'Refreshing activity…','Reload activity',false);}
  });

 const sectionMap={applications:'refreshApps',scholarships:'refreshScholarships',enrollments:'refreshEnrollments',certificates:'refreshCertificates',receipts:'refreshReceipts',activity:'refreshStaffActivity'};
 let activeSection=null;let loadedCounts={};
 const statusOptions={applications:['submitted','under_review','needs_information','accepted','rejected','withdrawn'],scholarships:['pending','approved','rejected'],enrollments:['pending_payment','active','suspended','completed','cancelled'],receipts:['pending_review','approved','rejected'],certificates:[],activity:[]};
 const sectionLabels={applications:'Applications',scholarships:'Scholarships',enrollments:'Enrollments',certificates:'Certificates',receipts:'Receipts',activity:'Staff access activity'};
 function filterRecords(){
   const q=$('staffSearch').value.trim().toLowerCase(),status=$('staffStatus').value,panel=$('admin-'+activeSection);if(!panel)return;
   const records=[...panel.querySelectorAll('[data-search]')];
   for(const c of records)c.hidden=!(c.dataset.search.includes(q)&&(!status||c.dataset.status===status));
   panel.querySelectorAll('[data-program], [data-sifa-receipt-group]').forEach(folder=>{const children=[...folder.querySelectorAll('[data-search]')];folder.hidden=children.length>0&&!children.some(c=>!c.hidden);if((q||status)&&!folder.hidden)folder.open=true;});
   let note=panel.querySelector('[data-sifa-filter-note]');if(!note){note=el('p','','small-muted');note.dataset.sifaFilterNote='';note.setAttribute('role','status');panel.append(note);}
   const visible=records.filter(c=>!c.hidden).length;
   note.textContent=loadedCounts[activeSection]===null?'Records could not be loaded. Use Refresh section to try again.':(q||status)?(visible?`${visible} matching loaded record(s).`:'No matching loaded records.') : '';
   note.hidden=!note.textContent;
 }
 function sectionOptions(){const panel=$('admin-'+activeSection),select=$('staffStatus'),prev=select.value;if(!panel)return;select.replaceChildren(new Option('All statuses',''));if(!sectionMap[activeSection]){select.disabled=true;const note=panel.querySelector('[data-sifa-filter-note]');if(note)note.remove();return;}for(const x of new Set([...(statusOptions[activeSection]||[]),...Array.from(panel.querySelectorAll('[data-status]'),n=>n.dataset.status).filter(Boolean)]))select.add(new Option(pretty(x),x));select.value=[...select.options].some(o=>o.value===prev)?prev:'';select.disabled=select.options.length<2;filterRecords();}
 function selectSection(id,scroll=false){const target=$('admin-'+id);if(!target||target.classList.contains('hidden'))return;activeSection=id;for(const a of document.querySelectorAll('.sifa-shortcuts a[href^="#admin-"]')){const panel=$(a.hash.slice(1));if(panel)panel.style.display=panel===target?'':'none';a.setAttribute('aria-current',String(panel===target));if(panel===target){const group=a.closest('details.staff-nav-group');if(group)group.open=true;}}const hasRecordList=Boolean(sectionMap[id])&&id!=='activity';const toolbar=document.querySelector('.staff-filter');if(toolbar)toolbar.hidden=!hasRecordList;$('staffSearch').value='';$('staffStatus').value='';$('staffRefresh').hidden=!hasRecordList;$('staffRefresh').disabled=!hasRecordList;$('staffSearch').disabled=!hasRecordList;$('staffStatus').disabled=!hasRecordList;$('staffSearch').placeholder=hasRecordList?'Search loaded '+(sectionLabels[id]||id).toLowerCase():'Search is not needed for this workspace';$('staffRefresh').textContent='Reload records';sectionOptions();if(scroll){const header=document.querySelector('header');target.style.scrollMarginTop=(Math.max(0,header?.getBoundingClientRect().height||0)+16)+'px';target.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}}
 function resetWorkspaceSelection(){activeSection=null;const ids=['applications','scholarships','enrollments','certificates','payment-quotes','receipts','team','activity'];for(const id of ids){const panel=$('admin-'+id);if(panel)panel.style.display='none';}for(const a of document.querySelectorAll('.sifa-shortcuts a[href^="#admin-"]'))a.setAttribute('aria-current','false');const toolbar=document.querySelector('.staff-filter');if(toolbar)toolbar.hidden=true;$('staffSearch').value='';$('staffStatus').value='';$('staffSearch').disabled=true;$('staffStatus').disabled=true;$('staffRefresh').disabled=true;$('staffRefresh').hidden=true;$('staffRefresh').textContent='Reload records';resetAllAccordions();}
 function count(id,n){if(!currentRole||!session)return;loadedCounts[id]=n;const host=$('staffKpis');host.replaceChildren();for(const key of Object.keys(sectionMap)){if(!Object.hasOwn(loadedCounts,key))continue;const value=loadedCounts[key],card=el('button',undefined,'staff-kpi');card.type='button';card.style.cssText='text-align:left;cursor:pointer;font:inherit;color:inherit';card.append(el('strong',value===null?'—':value),el('small',sectionLabels[key]+(value===null?' · unavailable':value===0?' · no records':' · loaded')));card.setAttribute('aria-label','View '+sectionLabels[key]+(value===null?', unavailable':value===0?', no records':', '+value+' loaded'));card.addEventListener('click',()=>selectSection(key,true));host.append(card);}if(activeSection===id)sectionOptions();}
 function sectionFailed(id,error){if(!currentRole||!session||error.sifaSessionEnded)return;console.warn('SIFA section load failed:',id,error.message);count(id,null);const host=$(id);host.replaceChildren(el('p','Unable to load '+sectionLabels[id].toLowerCase()+'. Please refresh this section.','staff-empty'));sectionOptions();}
 document.querySelectorAll('.sifa-shortcuts a[href^="#admin-"]').forEach(a=>a.addEventListener('click',e=>{e.preventDefault();const group=a.closest('details.staff-nav-group');if(group)group.open=true;selectSection(a.hash.slice(7),true);}));$('staffSearch').addEventListener('input',filterRecords);$('staffStatus').addEventListener('change',filterRecords);$('staffRefresh').addEventListener('click', async () => {
    const button = $('staffRefresh');
    const loaders = {
        applications: loadApps,
        scholarships: loadScholarships,
        enrollments: loadEnrollments,
        certificates: loadCertificates,
        receipts: loadReceipts
    };
    const sectionBeingRefreshed=activeSection;
    const loader=loaders[sectionBeingRefreshed];
    if(!loader||button.disabled)return;
    setRefreshButtonLoading(button,'Refreshing records…','Reload records',true);
    try{
      await loader();
    }catch(error){
      msg(error.message||'Unable to refresh records.','error');
    }finally{
      setRefreshButtonLoading(button,'Refreshing records…','Reload records',false);
      button.disabled=!sectionMap[activeSection];
    }
});

 const enrollmentContext=en=>`${en.program} · ${en.status.replaceAll('_',' ')}\nEnrollment: ${en.id}\nStudent account: ${en.student_user_id||'Not supplied by server'}`;
 function renderApps(items){const host=$('applications');host.replaceChildren();if(!items?.length){host.append(el('div','No applications found.','staff-empty'));count('applications',0);return;}for(const a of items){const card=document.createElement('article');card.className='admin-item staff-app-grid';record(card,a.status,[a.full_name,a.application_ref,a.email,a.program,a.country].join(' '));const left=el('div'),right=el('div',undefined,'staff-decision');card.append(left,right);const title=el('h3',a.full_name);left.append(title,el('p',a.application_ref,'small-muted'));const info=document.createElement('p');info.textContent=`${a.email} | ${a.phone||'No phone'} | ${a.country||'No country'} | ${a.program}`;left.append(fields({email:a.email,phone:a.phone,country:a.country,program:a.program}));const status=document.createElement('p');const badge=document.createElement('span');badge.className='admin-badge';badge.textContent=a.status;status.append(badge);left.append(status);const date=document.createElement('p');date.className='small-muted';date.textContent=`Submitted: ${new Date(a.submitted_at).toLocaleString()}${a.decided_at?' · Last decision: '+new Date(a.decided_at).toLocaleString():''}`;left.append(date);right.append(el("h3","Application decision"));const reason=document.createElement('textarea');reason.placeholder='Decision note / reason (optional; required for rejection recommended)';reason.value=a.decision_reason||'';reason.setAttribute('aria-label','Decision reason');right.append(reason);const controls=document.createElement('div');controls.className='admin-row';const sel=document.createElement('select');for(const s of [...new Set([a.status,'Under Review','Needs Information','Accepted','Rejected'])]){const op=document.createElement('option');op.value=s;op.textContent=s;op.selected=s===a.status;sel.append(op);}controls.append(sel,button('Save decision',async()=>{try{if(sel.value==='Rejected'&&reason.value.trim().length<5){msg('Please provide a reason before rejecting an application.','error');return;}if(sel.value===a.status){msg('Choose a different application decision.','error');return;}if(!await workflowDialog('Confirm admission decision','This changes the official application status.',a.full_name+' · '+sel.value,[],'#166534','Save decision'))return;const desired=sel.value;const saved=await api('decide_application',{id:a.id,status:desired,expected_status:a.status,reason:reason.value.trim()});if(saved.item?.status!==desired)throw Error('The admission decision could not be verified. Refresh before retrying.');const fresh=await api('list_applications');renderApps(fresh.items);if(!fresh.items?.some(x=>x.id===a.id&&x.status===desired))throw Error('Decision returned but could not be verified in the refreshed list.');msg(`Application ${a.application_ref} decision saved: ${desired}.`, 'success');}catch(e){msg(e.message,'error');}}));right.append(controls);const workflow=document.createElement('div');workflow.className='admin-row';if(!a.linked_user_id)workflow.append(button('Link verified student account by email',async()=>{try{await api('link_application_user',{id:a.id});msg('Student account linked. The application will appear in that account’s Student Portal.','success');await loadApps();await loadEnrollments();}catch(e){msg(e.message,'error');}}));if(a.status==='Accepted'&&a.linked_user_id)workflow.append(button('Create enrollment',async()=>{const choice=await workflowDialog('Create student enrollment','Select the start date. The existing backend determines the enrollment duration.',a.program+' · '+a.full_name,[{key:'start',label:'Enrollment start date',type:'date',value:new Date().toISOString().slice(0,10)}]);if(!choice)return;const start=choice.start;try{await api('create_enrollment',{application_id:a.id,start_date:start});msg('Enrollment created in pending-payment status.','success');await loadEnrollments();}catch(e){msg(e.message,'error');}}));right.append(workflow);const payload=document.createElement('details');const sum=document.createElement('summary');sum.textContent='Submitted application details';payload.append(sum);payload.append(fields(a.payload));left.append(payload);const docsBox=document.createElement('details');const docsTitle=document.createElement('summary');docsTitle.textContent='Private supporting documents';docsBox.append(docsTitle);const docsHost=document.createElement('div');docsHost.className='admin-list';const docsBtn=button('Load document list',async()=>{try{const d=await api('list_application_documents',{application_id:a.id});docsHost.replaceChildren();if(!d.items?.length){docsHost.textContent='No files uploaded.';}for(const doc of d.items||[]){const row=document.createElement('div');row.className='admin-row';const label=document.createElement('span');label.textContent=`${doc.original_filename} · ${(doc.byte_size/1024).toFixed(0)} KB`;row.append(label,button('Open secure link (60 sec)',async()=>{const tab=window.open('about:blank','_blank');try{const link=await api('get_document_url',{id:doc.id});if(tab){tab.opener=null;tab.location.href=link.url;}else{const a=document.createElement('a');a.href=link.url;a.target='_blank';a.rel='noopener noreferrer';a.textContent='Open signed document link';row.append(a);}}catch(e){if(tab)tab.close();msg(e.message,'error');}}));docsHost.append(row);}docsBtn.disabled=true;}catch(e){msg(e.message,'error');}});docsBox.append(docsBtn,docsHost);left.append(docsBox);host.append(card);}count("applications",items.length);}
 function renderReceipts(items) {
   const host = $('receipts');
   host.replaceChildren();
   const rows = items || [];
   const make = (tag, text, cls) => {
     const el = document.createElement(tag);
     if (text !== undefined) el.textContent = text;
     if (cls) el.className = cls;
     return el;
   };
   const groups = [
     ['pending_review', 'Pending review', '#92400e', '#fff4db'],
     ['approved', 'Approved receipts', '#166534', '#e7f5ec'],
     ['rejected', 'Rejected receipts', '#991b1b', '#fdecec']
   ];
   if (rows.some(r => !groups.some(g => g[0] === r.status))) {
     groups.push(['other', 'Other receipt statuses', '#334155', '#eef2f7']);
   }
   const actionButton = (label, handler, color) => {
     const b = button(label, handler, 'btn');
     Object.assign(b.style, {background:color, color:'#fff', border:'1px solid '+color, fontWeight:'700'});
     return b;
   };
   function confirmReview(r, decision, reason) {
     return new Promise(resolve => {
       const approved = decision === 'approved';
       const dialog = make('dialog');
       Object.assign(dialog.style, {width:'min(520px, 90vw)', maxHeight:'85vh', overflow:'auto', border:'1px solid #d6e2ed', borderRadius:'16px', padding:'24px', color:'#102c49', background:'#fff', boxShadow:'0 20px 70px #0005'});
       const heading = make('h2', approved ? 'Confirm payment approval' : 'Confirm receipt rejection');
       heading.id = 'sifa-review-dialog-title';
       dialog.setAttribute('aria-labelledby', heading.id);
       const check = make('input'); check.type='checkbox';
       check.style.cssText='display:inline-block;flex:none;width:18px;height:18px;min-width:18px;padding:0;margin:2px 0 0;vertical-align:middle';
       const label = make('label'); label.append(check, document.createTextNode(approved ? ' I confirm that the payment has been independently verified against SIFA payment records.' : ' I confirm that the rejection reason is accurate.'));
       label.style.cssText='display:flex;align-items:flex-start;gap:9px;margin:14px 0;font-weight:600';
       const proceed = actionButton(approved ? 'Confirm approval' : 'Confirm rejection', () => dialog.close('yes'), approved ? '#166534' : '#b91c1c');
       proceed.disabled = true;
       proceed.style.opacity = '.55';
       check.addEventListener('change', () => {proceed.disabled = !check.checked; proceed.style.opacity = check.checked ? '1' : '.55';});
       const controls = make('div', undefined, 'admin-row'); controls.append(button('Cancel', () => dialog.close('no')), proceed);
       dialog.append(make('p','SIFA GLOBAL INSTITUTE · FINANCIAL ADMINISTRATION','small-muted'), heading,
         make('p', `${r.claimed_amount} ${r.claimed_currency} · ${r.payment_method}`),
         make('p', `Reference: ${r.transaction_reference || 'Not provided'}`),
         make('p', `Invoice: ${r.invoice_id}`),
         make('p', approved ? 'This confirms the invoice as paid. Classroom access is managed separately.' : 'This returns the invoice to unpaid status so corrected evidence can be submitted.'),
         make('p', `Review note: ${reason || 'Not provided'}`), label,
         make('p','This decision is logged and cannot be reversed here.','small-muted'), controls);
       dialog.addEventListener('close', () => {const accepted=dialog.returnValue==='yes';dialog.remove();resolve(accepted);}, {once:true});
       document.body.append(dialog);
       try {dialog.showModal();} catch (e) {dialog.remove();resolve(false);msg('Unable to open confirmation. Please refresh and try again.','error');}
     });
   }
   // Keep the receipt workspace concise; each status group is self-explanatory.
   for (const [key,title,color,bg] of groups) {
     const records = rows.filter(r => key==='other' ? !['pending_review','approved','rejected'].includes(r.status) : r.status===key);
     const folder = make('details'); folder.dataset.sifaReceiptGroup=''; folder.open = false;
     folder.className='sifa-receipt-group sifa-receipt-'+key;
     Object.assign(folder.style,{border:'1px solid #d6e2ed',borderRadius:'12px',margin:'12px 0',overflow:'hidden'});
     const summary = make('summary', `${title} (${records.length})`);
     Object.assign(summary.style,{background:bg,color,padding:'16px',fontWeight:'700',cursor:'pointer'});
     const body = make('div'); body.className='sifa-receipt-group-body'; folder.append(summary,body);host.append(folder);
     if (!records.length) body.append(make('p','No receipts in this section.','small-muted'));
     for (const r of records) {
       const card = make('article',undefined,'admin-item');record(card,r.status,[r.id,r.invoice_id,r.sender_full_name,r.student_user_id,r.transaction_reference,r.claimed_currency].join(' '));
       const status = make('span',key==='other'?String(r.status):key==='pending_review'?'Pending review':key==='approved'?'Approved':'Rejected');
       Object.assign(status.style,{display:'inline-block',background:bg,color,borderRadius:'6px',padding:'4px 10px',fontWeight:'700'});
       card.append(status,make('h3',`Receipt ${r.id}`),make('p',`${r.claimed_amount} ${r.claimed_currency} · ${r.payment_method}`),
         make('p',`Invoice: ${r.invoice_id}`,'small-muted'),make('p',`Transaction reference: ${r.transaction_reference || 'Not provided'}`),
         make('h4','Payment sender information'),make('p',`Sender's full name: ${r.sender_full_name || 'Not provided'}`),
         make('p',`Sender's contact: ${r.sender_contact || 'Not provided'}`),
         make('p',`Relationship to student: ${r.sender_relationship==='self'?'Self (the student)':r.sender_relationship || 'Not provided'}`),
         make('p',`Student account ID: ${r.student_user_id || 'Not available'}`,'small-muted'),
         make('p',`Payment quote: ${r.payment_quote_id || 'No quote associated'}`,'small-muted'));
       if (r.submitted_at) card.append(make('p',`Submitted: ${new Date(r.submitted_at).toLocaleString()}`,'small-muted'));
       card.append(button('Open private receipt (60 sec)',async()=>{
         const tab=window.open('about:blank','_blank');
         if(tab) tab.opener=null;
         try{const link=await api('get_receipt_url',{id:r.id});if(tab)tab.location.href=link.url;else{const a=make('a','Open signed receipt link');a.href=link.url;a.target='_blank';a.rel='noopener noreferrer';card.append(a);}}
         catch(e){if(tab)tab.close();msg(e.message,'error');}
       }));
       if (r.status==='pending_review') {
         const note=make('textarea');note.placeholder='Verification note / required rejection reason';note.maxLength=2000;note.setAttribute('aria-label','Receipt review note');card.append(note);
         const feedback=make('p');feedback.setAttribute('role','status');card.append(feedback);
         let busy=false;
         async function review(decision){
           if(busy)return;
           const reason=note.value.trim();
           if(decision==='rejected'&&reason.length<5){feedback.textContent='Please enter a clear rejection reason (at least five characters).';note.focus();return;}
           busy=true;approve.disabled=reject.disabled=true;
           try{
             if(!await confirmReview(r,decision,reason))return;
             await api('review_receipt',{id:r.id,status:decision,note:reason});
             await loadEnrollments();await loadReceipts();
             msg(decision==='approved'?'Payment approved. Invoice marked paid; separate classroom authorization remains required.':'Receipt rejected. Invoice returned to unpaid status.','success');
           }catch(e){feedback.textContent=e.message;msg(e.message,'error');}
           finally{busy=false;approve.disabled=reject.disabled=false;}
         }
         const approve=actionButton('Approve payment',()=>review('approved'),'#166534');
         const reject=actionButton('Reject receipt',()=>review('rejected'),'#b91c1c');
         const controls=make('div',undefined,'admin-row');controls.append(approve,reject);card.append(controls);
       }else{
         if(r.reviewed_at)card.append(make('p',`Reviewed: ${new Date(r.reviewed_at).toLocaleString()}`,'small-muted'));
         card.append(make('p',r.reviewer_note===undefined?'Review note not included in the current server response.':`Review note: ${r.reviewer_note || 'No note recorded'}`,'small-muted'));
       }
       body.append(card);
     }
   }
 }
 const enrollmentNotices=new Map();
 function renderEnrollments(items){
  const host=$('enrollments');const openIds=new Set([...host.querySelectorAll('details[data-enrollment-id][open]')].map(d=>d.dataset.enrollmentId));const openPrograms=new Set([...host.querySelectorAll('details[data-program][open]')].map(d=>d.dataset.program));host.replaceChildren();if(!items?.length){host.append(el('div','No enrollments found.','staff-empty'));count('enrollments',0);return;}
  const groups=new Map();
  for(const en of items){const key=en.program||'Unspecified program';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(en);}
  for(const [program,records] of [...groups].sort((a,b)=>a[0].localeCompare(b[0]))){
   const folder=document.createElement('details');folder.dataset.program=program;folder.open=openPrograms.has(program);folder.style.cssText='border:1px solid #d6e2ed;border-radius:12px;margin:12px 0;padding:12px';const summary=document.createElement('summary');summary.textContent=program+' ('+records.length+')';summary.style.cssText='font-weight:700;color:#123c62;cursor:pointer;padding:8px';folder.append(summary);host.append(folder);
   for(const en of records){
   const localMessage=(text,type)=>{if(type==='success')enrollmentNotices.set(en.id,{text,time:new Date().toLocaleString()});local.textContent=text;local.style.color=type==='error'?'#b91c1c':'#166534';msg(text,type);};const card=document.createElement('article');card.className='admin-item';const h=document.createElement('h3');h.textContent=en.student_name||'Student account';card.append(h);record(card,en.status,[en.student_name,en.student_email,en.student_user_id,en.id,en.program,en.status].join(' '));
   const p=document.createElement('p');p.textContent=`Enrollment ID: ${en.id} · Status: ${en.status} · ${en.start_date||'No start date'} to ${en.end_date||'No end date'}`;card.append(p,el('p',en.student_email||('Student account ID: '+en.student_user_id),'small-muted'));
   const controls=document.createElement('div');controls.className='admin-row';
   if(en.status==='pending_payment'&&hasPermission('students')) controls.append(button('Activate after verified payment / waiver',async()=>{if(!await workflowDialog('Activate enrollment','Activate only after verifying payment or an authorized fee waiver.',enrollmentContext(en),[],'#166534','Activate enrollment','I have verified the payment or waiver.'))return;try{await api('set_enrollment_status',{id:en.id,status:'active',reason:'Manually activated after verified payment/waiver'});localMessage('Enrollment activated.','success');await loadEnrollments();}catch(e){localMessage(e.message,'error');}}));
   const authorization=document.createElement('p');authorization.textContent=en.classroom_access_authorized?'Classroom authorization: Granted (financial eligibility still required)':'Classroom authorization: Not granted';authorization.style.cssText='font-weight:600;color:'+(en.classroom_access_authorized?'#166534':'#9f2722');card.append(authorization);
   if(en.access_exception_expires_at){const grace=document.createElement('p');const expiry=new Date(en.access_exception_expires_at);grace.textContent='Grace period: '+(expiry>new Date()?'Expires ':'Expired ')+expiry.toLocaleString();card.append(grace);}
   if(hasPermission('students')){
    if(['active','pending_payment'].includes(en.status)&&!en.classroom_access_authorized)controls.append(button('Grant classroom authorization',async()=>{const choice=await workflowDialog('Grant classroom authorization','Authorize this program only. Payment, waiver or a valid grace period is still required.',enrollmentContext(en),[{key:'reason',label:'Reason for authorization',type:'textarea',minLength:8}]);if(!choice)return;try{await api('grant_classroom_access',{id:en.id,reason:choice.reason});localMessage('Classroom authorization granted.','success');await loadEnrollments();}catch(e){localMessage(e.message,'error');}}));
    if(['active','pending_payment'].includes(en.status))controls.append(button('Authorize temporary exception',async()=>{const choice=await workflowDialog('Authorize temporary classroom access','Grant classroom authorization and a time-limited grace period. No invoice is marked paid.',enrollmentContext(en),[{key:'reason',label:'Reason (at least 8 characters)',type:'textarea',minLength:8},{key:'expiry',label:'Expiry date and time (local time)',type:'datetime-local'}],'#925b09','Authorize grace period');if(!choice)return;try{await api('authorize_access_exception',{id:en.id,reason:choice.reason,expires_at:new Date(choice.expiry).toISOString()});localMessage('Temporary classroom access authorized.','success');await loadEnrollments();}catch(e){localMessage(e.message,'error');}}));
    if(en.classroom_access_authorized)controls.append(button('Revoke classroom authorization',async()=>{const choice=await workflowDialog('Revoke classroom authorization','Block classroom access without changing tuition records.',enrollmentContext(en),[{key:'reason',label:'Reason for revocation',type:'textarea',minLength:8}],'#b91c1c','Revoke access');if(!choice)return;try{await api('revoke_classroom_access',{id:en.id,reason:choice.reason});localMessage('Classroom authorization revoked.','success');await loadEnrollments();}catch(e){localMessage(e.message,'error');}}));
   }
   if(en.status==='active'){
    if(hasPermission('students'))controls.append(button('Suspend access',async()=>{const choice=await workflowDialog('Suspend classroom access','Suspend this enrollment’s classroom access. Existing financial records are retained.',enrollmentContext(en),[{key:'reason',label:'Reason for suspension',type:'textarea',minLength:8}],'#b91c1c','Confirm suspension');if(!choice)return;const reason=choice.reason;try{await api('set_enrollment_status',{id:en.id,status:'suspended',reason});localMessage('Enrollment suspended.','success');await loadEnrollments();}catch(e){localMessage(e.message,'error');}}),button('Mark course completed',async()=>{if(!await workflowDialog('Mark course completed','Confirm that the student has met the academic completion requirements. Completion is separate from certificate issuance.',enrollmentContext(en),[],'#166534','Confirm completion','I have verified the academic completion criteria.'))return;try{await api('set_enrollment_status',{id:en.id,status:'completed',reason:'Completion criteria verified by staff'});localMessage('Enrollment marked completed.','success');await loadEnrollments();}catch(e){localMessage(e.message,'error');}}));
   }
   if(en.status==='completed'){
    if(hasPermission('finance'))controls.append(button('Create 5,000 RWF certificate-fee invoice',async()=>{if(!await workflowDialog('Create certificate fee invoice','Create an optional 5,000 RWF certificate invoice. Monthly scholarship discounts do not apply.',enrollmentContext(en),[],'#166534','Create invoice'))return;try{const r=await api('create_certificate_invoice',{enrollment_id:en.id});localMessage(`Certificate fee invoice created: ${r.item.id}. The student must pay it and the receipt must be approved before certificate issuance.`, 'success');await loadEnrollments();}catch(e){localMessage(e.message,'error');}}));
    if(hasPermission('certificates'))controls.append(button('Issue certificate',async()=>{const choice=await workflowDialog('Issue certificate','Verify the student’s name, completion and certificate payment before issuing a credential.',enrollmentContext(en),[{key:'name',label:'Name on certificate'},{key:'code',label:'Unique certificate code'}],'#166534','Issue certificate','I have verified the issuance requirements.');if(!choice)return;const {name,code}=choice;try{const r=await api('issue_certificate',{enrollment_id:en.id,student_display_name:name,program:en.program,certificate_code:code});localMessage(`Certificate issued: ${r.item.certificate_code}. Save this code for public verification.`, 'success');await loadCertificates();await loadEnrollments();}catch(e){localMessage(e.message,'error');}}));
   }
   card.append(controls);for(const b of controls.querySelectorAll('button')){const color=b.textContent==='Suspend access'?'#b91c1c':b.textContent==='Authorize temporary exception'?'#925b09':b.textContent.includes('Activate')||b.textContent.includes('completed')||b.textContent.includes('Issue')?'#166534':null;if(color)Object.assign(b.style,{background:color,color:'#fff',border:'1px solid '+color});} const local=document.createElement('p');local.setAttribute('role','status');local.style.cssText='font-weight:600;color:#166534';const notice=enrollmentNotices.get(en.id);if(notice)local.textContent=notice.text+' · '+notice.time;card.append(local);
   if(hasPermission('finance')&&['active','suspended','pending_payment'].includes(en.status)){
    const invoiceForm=document.createElement('form');invoiceForm.className='admin-row staff-invoice';invoiceForm.style.marginTop='10px';
    const month=document.createElement('input');month.type='month';month.required=true;month.value=new Date().toISOString().slice(0,7);month.setAttribute('aria-label','Invoice month');
    const amount=document.createElement('input');amount.type='number';amount.min='0.01';amount.step='0.01';amount.required=true;amount.placeholder='Base fee';amount.style.maxWidth='150px';amount.setAttribute('aria-label','Monthly base fee');
    const currency=document.createElement('select');currency.setAttribute('aria-label','Invoice currency');for(const cur of ['RWF','TRY','USD']){const o=document.createElement('option');o.value=cur;o.textContent=cur;currency.append(o);}
    const submit=document.createElement('button');submit.type='submit';submit.className='btn btn-primary';submit.textContent='Create monthly invoice';for(const [label,input] of [['Billing month',month],['Base fee',amount],['Currency',currency]]){const l=el('label',label);l.append(input);invoiceForm.append(l);}invoiceForm.append(submit);
    invoiceForm.addEventListener('submit',async ev=>{ev.preventDefault();try{const period=month.value+'-01';if(!await workflowDialog('Create monthly invoice','Verify the billing month, currency and base fee. The server applies eligible scholarship discounts.',enrollmentContext(en)+'\nBilling month: '+month.value+' · '+amount.value+' '+currency.value,[],'#166534','Create invoice'))return;const result=await api('create_monthly_invoice',{enrollment_id:en.id,period_start:period,currency:currency.value,base_amount:Number(amount.value)});localMessage(`Invoice created. Amount due: ${result.item.amount_due} ${result.item.currency}. Any approved monthly scholarship discount was applied.`, 'success');await loadEnrollments();}catch(e){localMessage(e.message,'error');}});card.append(invoiceForm);
   }
   const outer=fold((en.student_name||('Account '+String(en.student_user_id||'').slice(0,8)))+" · "+pretty(en.status)+" · "+(en.classroom_access_authorized?"Authorized":"Not authorized"),card);outer.dataset.enrollmentId=en.id;outer.open=openIds.has(en.id);outer.dataset.search=card.dataset.search;outer.dataset.status=card.dataset.status;delete card.dataset.search;delete card.dataset.status;folder.append(outer);
   const history=el('div');history.style.cssText='margin-top:16px;border-top:1px solid #d6e2ed;padding-top:12px';if(hasPermission('students')||hasPermission('finance'))card.append(history);
   const historyBody=el('div');const refreshHistory=button('Refresh enrollment history',()=>loadHistory());history.append(el('h3','Invoices and administrative activity'),refreshHistory,historyBody);
   let historyLoading=false,historyLoaded=false;
   async function loadHistory(){if(historyLoading)return;historyLoading=true;refreshHistory.disabled=true;historyBody.replaceChildren(el('p','Loading verified records…'));
    try{const r=await api('get_enrollment_history',{id:en.id});if(!historyBody.isConnected)return;historyBody.replaceChildren();
      if(r.invoices!==null){historyBody.append(el('h4','Invoice history'));
      if(!r.invoices?.length)historyBody.append(el('p','No invoices have been issued for this enrollment.','small-muted'));
      for(const i of r.invoices||[]){const row=el('div',undefined,'staff-field');row.append(el('strong',pretty(i.invoice_type)+' · '+pretty(i.status)),fields({period_start:i.period_start,period_end:i.period_end,base_fee:i.base_amount+' '+i.currency,discount:i.discount_amount+' '+i.currency,amount_due:i.amount_due+' '+i.currency,invoice_id:i.id}));historyBody.append(row);}
      if(r.invoices_more)historyBody.append(el('p','Showing the latest 100 invoices.','small-muted'));}
      if(r.activity!==null){historyBody.append(el('h4','Administrative activity'));if(!r.activity?.length)historyBody.append(el('p','No audit entries were returned for this enrollment.','small-muted'));
        const labels={enrollment_created:'Enrollment created',enrollment_status_changed:'Enrollment status changed',classroom_authorization_grant:'Classroom authorization granted',classroom_authorization_revoke:'Classroom authorization revoked',classroom_authorization_grace:'Temporary access authorized',monthly_invoice_created:'Monthly invoice created',certificate_fee_invoice_created:'Certificate fee invoice created'};
        for(const a of r.activity||[]){const row=el('div',undefined,'staff-field');row.append(el('strong',(labels[a.action]||pretty(a.action))+(a.status?' · '+pretty(a.status):'')),el('p',new Date(a.created_at).toLocaleString()+' · '+(a.actor_name||a.actor_user_id||'Actor unavailable'),'small-muted'));if(a.reason)row.append(el('p',a.reason));historyBody.append(row);}
        if(r.activity_more)historyBody.append(el('p','Showing recent audit entries only.','small-muted'));}
      historyLoaded=true;
    }catch(e){historyBody.replaceChildren(el('p',e.message||'Unable to load history.'));}finally{historyLoading=false;refreshHistory.disabled=false;}}
   outer.addEventListener('toggle',()=>{if(outer.open&&!historyLoaded)loadHistory();});if(outer.open)loadHistory();
  }
 }
 count("enrollments",items.length);
 }

function loadEnrollments(){return window.SIFASectionLoading ? window.SIFASectionLoading($('enrollments'),'Loading student enrollments…',loadEnrollmentsRecords) : loadEnrollmentsRecords();}
 async function loadEnrollmentsRecords() {
  try {
    msg("Loading student enrollments…");

    const result = await api("list_enrollments");
    const items = result.items || [];

    renderEnrollments(items);

    msg(
      items.length ? `Loaded ${items.length} student enrollments.` : 'No student enrollments were found.',
      "success"
    );
  } catch (error) {
    sectionFailed("enrollments",error);
  }
}

 function loadApps(){return window.SIFASectionLoading ? window.SIFASectionLoading($('applications'),'Loading applications…',loadAppsRecords) : loadAppsRecords();}
 async function loadAppsRecords(){try{msg('Loading applications…');const b=await api('list_applications');renderApps(b.items);const total=b.items?.length||0;msg(total?`Loaded ${total} applications.`:'No applications have been submitted yet.','success');}catch(e){sectionFailed('applications',e);}}
 function loadReceipts(){return window.SIFASectionLoading ? window.SIFASectionLoading($('receipts'),'Loading payment receipts…',loadReceiptsRecords) : loadReceiptsRecords();}
 async function loadReceiptsRecords(){try{msg('Loading payment receipts…');const b=await api('list_receipts');renderReceipts(b.items);const total=b.items?.length||0;count('receipts',total);msg(total?`Loaded ${total} receipts.`:'No payment receipts have been submitted yet.','success');}catch(e){sectionFailed('receipts',e);}}
 
function loadScholarships(){return window.SIFASectionLoading ? window.SIFASectionLoading($('scholarships'),'Loading scholarship requests…',loadScholarshipsRecords) : loadScholarshipsRecords();}
 async function loadScholarshipsRecords() {
  try {
    msg('Loading scholarship requests…');

    const result = await api('list_scholarships');
    const items = result.items || [];
    const host = $('scholarships');

    host.replaceChildren();

    if (items.length === 0) {
      host.textContent = 'No scholarship requests found.';
    }

    for (const item of items) {
      const card = document.createElement('article');
      card.className = 'admin-item';

      const title = document.createElement('h3');
      title.textContent =
        item.applicant?.full_name ||
        item.applicant?.email ||
        'Scholarship request';

      record(card,item.decision,[title.textContent,item.applicant?.application_ref,item.applicant?.program,item.applicant?.email].join(' '));
      card.append(title,fields({application_ref:item.applicant?.application_ref,program:item.applicant?.program,decision:item.decision,monthly_discount_percent:item.monthly_discount_percent,starts_on:item.starts_on,ends_on:item.ends_on}),fold('Review request and supporting information',fields(item)));
      if(item.decision==='pending' && hasPermission('scholarships')){
        const actions=el('div',undefined,'staff-actions');
        for(const decision of ['approved','rejected'])actions.append(button(decision==='approved'?'Approve scholarship / waiver':'Reject request',async()=>{const f=[{key:'reason',label:'Decision reason',type:'textarea',minLength:8}];if(decision==='approved')f.unshift({key:'percent',label:'Monthly discount (%) — 100 for full waiver',type:'number'},{key:'start',label:'Start date',type:'date'},{key:'end',label:'End date',type:'date'});const c=await workflowDialog('Scholarship decision', 'Discounts apply to monthly tuition, not certificate fees.',title.textContent,f);if(!c)return;const percent=decision==='approved'?Number(c.percent):0;if(decision==='approved'&&(!Number.isFinite(percent)||percent<=0||percent>100||c.end<c.start)){msg('Enter a discount greater than zero up to 100% and valid dates.','error');return;}try{await api('decide_scholarship',{id:item.id,decision,monthly_discount_percent:percent,starts_on:c.start||null,ends_on:c.end||null,reason:c.reason});await loadScholarships();}catch(e){msg(e.message,'error');}}));card.append(actions);
      }
      host.append(card);
    }

    count('scholarships',items.length);msg(items.length?`Loaded ${items.length} scholarship requests.`:'No scholarship requests were found.', 'success');
  } catch (error) {
    sectionFailed('scholarships',error);
  }
}

function loadCertificates(){return window.SIFASectionLoading ? window.SIFASectionLoading($('certificates'),'Loading certificates…',loadCertificatesRecords) : loadCertificatesRecords();}
 async function loadCertificatesRecords() {
  try {
    msg('Loading certificates…');

    const result = await api('list_certificates');
    const items = result.items || [];
    const host = $('certificates');

    host.replaceChildren();

    if (items.length === 0) {
      host.textContent = 'No certificate records found.';
    }

    for (const item of items) {
      const card = document.createElement('article');
      card.className = 'admin-item';

      const title = document.createElement('h3');
      title.textContent =
        item.certificate_code || 'Certificate record';

      record(card,item.status,Object.values(item).join(' '));card.append(title,fields(item));
      if(item.status==='active'&&hasPermission('certificates')){
        let busy=false;
        const revoke=button('Revoke certificate',async()=>{
          if(busy)return;
          const choice=await workflowDialog(
            'Revoke certificate',
            'This marks the credential as revoked in the SIFA certificate registry. The public verification page will show its revoked status.',
            `${item.certificate_code} · ${item.student_display_name} · ${item.program}`,
            [{key:'reason',label:'Reason for revocation',type:'textarea',minLength:5}],
            '#b91c1c','Revoke certificate',
            'I have verified this certificate and authorize its revocation.'
          );
          if(!choice)return;
          busy=true;revoke.disabled=true;revoke.textContent='Revoking…';
          try{
            const result=await api('revoke_certificate',{id:item.id,reason:choice.reason});
            msg(`Certificate ${result.item?.certificate_code||item.certificate_code} has been revoked.`, 'success');
            await loadCertificates();
          }catch(error){msg(error.message||'Certificate revocation failed.','error');}
          finally{busy=false;revoke.disabled=false;revoke.textContent='Revoke certificate';}
        },'btn btn-secondary');
        Object.assign(revoke.style,{background:'#fff2f0',color:'#9b342b',border:'1px solid #f0c9c3',fontWeight:'750'});
        const actions=el('div',undefined,'staff-actions');actions.append(revoke);card.append(actions);
      }
      host.append(card);
    }

    count('certificates',items.length);msg(items.length?`Loaded ${items.length} certificates.`:'No certificate records were found.', 'success');
  } catch (error) {
    sectionFailed('certificates',error);
  }
}


  // Payment quote approval: existing staff authentication and protected admin API.
  // This does not submit or approve a payment receipt.
  const quoteForm = $('quoteApprovalForm');
  const quoteCard = $('admin-payment-quotes');
  const quoteSubmit = $('quoteApproveButton');
  const quoteIds = [
    'quoteInvoiceId', 'quotePaymentCurrency', 'quotePayableAmount',
    'quoteExchangeRate', 'quoteValidUntil', 'quoteApprovalNote'
  ];
  const quoteMethods = {
    RWF: 'Rwanda Mobile Money',
    TRY: 'Ziraat Bank Transfer',
    USD: 'Ziraat USD Bank Transfer'
  };
  function quoteMessage(text, type = '') {
    const el = $('quoteMessage');
    if (!el) return;
    el.textContent = text;
    el.className = 'admin-message' + (type ? ' ' + type : '');
  }
  function setQuoteAccess(enabled) {
    if (!quoteCard || !quoteForm || !quoteSubmit) return;
    quoteCard.classList.toggle('hidden', !enabled);
    for (const id of quoteIds) {
      const el = $(id);
      if (!el) continue;
      el.disabled = !enabled;
      if (id === 'quoteInvoiceId') el.readOnly = !enabled;
    }
    quoteSubmit.disabled = !enabled;
    quoteSubmit.textContent = 'Approve payment quote';
    if (enabled) {
      quoteMessage('Administrator access confirmed. Enter an existing unpaid invoice ID and a staff-approved conversion amount. Approving a quote does not mark the invoice paid.');
    }
  }
  setQuoteAccess(false);
  if (quoteForm) quoteForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!hasPermission('payments') || !session) {
      quoteMessage('Payment approval access is required.', 'error');
      return;
    }
    if (!quoteForm.reportValidity()) return;
    const fd = new FormData(quoteForm);
    const invoiceId = String(fd.get('invoice_id') || '').trim();
    const currency = String(fd.get('payment_currency') || '');
    const amount = Number(fd.get('payable_amount'));
    const rate = Number(fd.get('exchange_rate'));
    const expiry = String(fd.get('valid_until') || '');
    const note = String(fd.get('approval_note') || '').trim();
    const expiryDate = new Date(expiry);
    const now = Date.now();
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidPattern.test(invoiceId) || !quoteMethods[currency] ||
        !Number.isFinite(amount) || amount <= 0 ||
        !Number.isFinite(rate) || rate <= 0 ||
        !Number.isFinite(expiryDate.getTime()) ||
        expiryDate.getTime() <= now || expiryDate.getTime() > now + 7 * 86400000 ||
        note.length < 10 || note.length > 1000) {
      quoteMessage('Check the invoice ID, approved amount, exchange rate, expiry (within 7 days), and approval note.', 'error');
      return;
    }
    // The invoice and matching exchange amount are independently checked by SQL.
    const ok = await workflowDialog('Approve payment quote','Verify the conversion amount and rate. This does not confirm payment.',
      `Approve a payment quote for invoice ${invoiceId}?\n\n` +
      `Method: ${quoteMethods[currency]}\n` +
      `Payable: ${amount} ${currency}\n` +
      `Rate: ${rate} ${currency} per invoice currency unit\n\n` +
      'Confirm this amount and rate have been verified by SIFA. This does NOT confirm payment.', [], '#166534', 'Approve quote', 'I have verified the amount and exchange rate.'
    );
    if (!ok) return;
    quoteSubmit.disabled = true;
    quoteSubmit.textContent = 'Approving securely…';
    try {
      const result = await api('approve_payment_quote', {
        invoice_id: invoiceId,
        payment_method: quoteMethods[currency],
        payment_currency: currency,
        payable_amount: amount,
        exchange_rate: rate,
        valid_until: expiryDate.toISOString(),
        approval_note: note
      });
      quoteForm.reset();
      quoteMessage(`Quote approved. Reference: ${result.quote_id}. No payment has been confirmed.`, 'success');
    } catch (error) {
      quoteMessage(error.message || 'Quote approval failed.', 'error');
    } finally {
      if (hasPermission('payments') && session) {
        quoteSubmit.disabled = false;
        quoteSubmit.textContent = 'Approve payment quote';
      }
    }
  });

 let uiQueue=Promise.resolve();function finishStartup(){const n=$('adminMessage');if(n?.hasAttribute('data-sifa-startup')){n.removeAttribute('data-sifa-startup');window.SIFASetBusy?.(n,false);n.removeAttribute('data-sifa-busy');}}
 function updateUI(){uiQueue=uiQueue.catch(()=>{}).then(async()=>{try{await refreshUI();}catch(e){msg('Unable to open the workspace. Reload to try again.','error');}finally{finishStartup();}});return uiQueue;} async function refreshUI(){window.SIFAClearStaffPhoto?.($('staffAvatar'));enrollmentNotices.clear();const {data}=await sb.auth.getSession();session=data.session;if(!session){msg('');currentRole='';isOwner=false;currentPermissions=[];$('admin-team')?.classList.add('hidden');$('admin-activity')?.classList.add('hidden');$('teamAccessGroup')?.classList.add('hidden');$('teamAccessNav')?.classList.add('hidden');$('staffActivityNav')?.classList.add('hidden');loadedCounts={};$('staffKpis').replaceChildren();$('staffWelcome').textContent='Staff Administration Portal';$('staffHeroEyebrow').textContent='SECURE STAFF WORKSPACE';$('staffHeroDescription').textContent='Secure access to SIFA institutional operations.';for(const id of Object.keys(sectionMap))$(id)?.replaceChildren();setQuoteAccess(false);$('loginCard').classList.remove('hidden');$('console').classList.add('hidden');return;} $('console').classList.add('hidden');currentRole='';isOwner=false;currentPermissions=[];$('admin-team')?.classList.add('hidden');$('admin-activity')?.classList.add('hidden');$('teamAccessGroup')?.classList.add('hidden');$('teamAccessNav')?.classList.add('hidden');$('staffActivityNav')?.classList.add('hidden');loadedCounts={};$('staffKpis').replaceChildren();for(const id of Object.keys(sectionMap))$(id)?.replaceChildren();$('staffWelcome').textContent='Staff Administration Portal';try{
       const me=await api('whoami');
       const signedInEmail=String(session.user.email||'').trim().toLowerCase();
       if(me.access_model_version!==ACCESS_MODEL_VERSION){
         throw new Error('The staff-permissions upgrade is not fully deployed. Please stop here and deploy the matching database migration and Supabase functions before using the console.');
       }
       if(signedInEmail===OWNER_EMAIL && me.is_owner!==true){
         throw new Error('Your SIFA owner account has not been initialized correctly. The console has stopped instead of giving you restricted staff access.');
       }
       if(me.is_owner===true && signedInEmail!==OWNER_EMAIL){
         throw new Error('Owner identity verification failed. Contact the SIFA owner before continuing.');
       }
       currentRole=me.role;
       isOwner=me.is_owner===true && signedInEmail===OWNER_EMAIL;
       currentPermissions=Array.isArray(me.permissions)?me.permissions:[];
       const name=String(me.full_name||session.user.user_metadata?.full_name||session.user.user_metadata?.name||'').trim();
       $('staffIdentity').textContent=name||'Staff member — name not set';
       $('staffWelcome').textContent=name?'Welcome, '+name:'Staff Administration Portal';
       $('staffRole').textContent=isOwner?'SIFA Owner · Full access':(String(me.position_title||'').trim()||pretty(currentRole))+' · Assigned access';
       $('staffEmail').textContent=session.user.email||'';
       $('staffAvatar').textContent=name?name.split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase():'S';
       $('staffHeroEyebrow').textContent=isOwner?'OWNER ACCESS · FULL CONTROL':'ASSIGNED STAFF ACCESS';
       $('staffHeroDescription').textContent=isOwner?'Full institutional access. Manage the SIFA team, responsibilities and all institutional operations.':'Access is limited to the responsibilities assigned by the SIFA owner.';
       if(isOwner)teamMessage('Owner access verified. You have full institutional access.');
       setQuoteAccess(hasPermission('payments'));
       void window.SIFAStaffPhoto?.(sb, session.user.id, $('staffAvatar'));
     }catch(e){setQuoteAccess(false);$('loginCard').classList.remove('hidden');$('console').classList.add('hidden');if(e.sifaSessionEnded)msg('');else msg(e.message,'error');return;}$('loginCard').classList.add('hidden');$('console').classList.remove('hidden');const canApps=hasPermission('admissions'),canFinance=hasPermission('finance'),canScholar=hasPermission('scholarships'),canCert=hasPermission('certificates'),canPayments=hasPermission('payments'),canClassroom=hasPermission('classroom'),canEnroll=hasPermission('students')||canFinance||canCert;const hideCard=(id,hide)=>{$(id).closest('.admin-card').classList.toggle('hidden',hide);};hideCard('applications',!canApps);hideCard('receipts',!canFinance);hideCard('enrollments',!canEnroll);hideCard('scholarships',!canScholar);hideCard('certificates',!canCert);$('admin-enrollments').querySelector('h2').textContent=(!hasPermission('students')&&!canFinance&&canCert)?'Completed students for certificates':'Enrollments and monthly invoices';$('refreshApps').classList.toggle('hidden',!canApps);$('refreshReceipts').classList.toggle('hidden',!canFinance);$('refreshEnrollments').classList.toggle('hidden',!canEnroll);$('refreshScholarships').classList.toggle('hidden',!canScholar);$('refreshCertificates').classList.toggle('hidden',!canCert);$('staffClassroom').classList.toggle('hidden',!canClassroom);$('admin-team').classList.toggle('hidden',!isOwner);$('admin-activity').classList.toggle('hidden',!isOwner);$('teamAccessGroup').classList.toggle('hidden',!isOwner);$('teamAccessNav').classList.toggle('hidden',!isOwner);$('staffActivityNav').classList.toggle('hidden',!isOwner);$('staffNoAccess').classList.toggle('hidden',canApps||canFinance||canEnroll||canScholar||canCert||canPayments||canClassroom||isOwner);for(const a of document.querySelectorAll('.sifa-shortcuts a[href^="#admin-"]'))a.classList.toggle('hidden',$(a.hash.slice(1)).classList.contains('hidden'));for(const group of document.querySelectorAll('.staff-nav-group'))group.classList.toggle('hidden',!group.querySelector('.staff-nav-links a[href^="#admin-"]:not(.hidden)'));const allowed=[...document.querySelectorAll('.sifa-shortcuts a[href^="#admin-"]:not(.hidden)')];resetWorkspaceSelection();$('staffSearch').disabled=true;$('staffStatus').disabled=true;$('staffRefresh').disabled=true;const jobs=[];if(canApps)jobs.push(loadApps());if(canFinance)jobs.push(loadReceipts());if(canEnroll)jobs.push(loadEnrollments());if(canScholar)jobs.push(loadScholarships());if(canCert)jobs.push(loadCertificates());if(isOwner){jobs.push(loadTeamMembers());jobs.push(loadRemovedStaff());jobs.push(loadStaffActivity());}await Promise.all(jobs);if(currentRole&&session){const failed=Object.keys(loadedCounts).filter(k=>loadedCounts[k]===null);if(failed.length)msg('Some sections could not load: '+failed.map(k=>sectionLabels[k]).join(', ')+'. Select the section to retry.');}}
 // SIFA authentication loading feedback (UI only).
  let sifaAuthPending = false;
  function sifaAuthLoading(label, handler, onFailure) {
    return async function (event) {
      event.preventDefault();
      if (sifaAuthPending) return;
      const form = event.currentTarget;
      const button = form.querySelector('button[type="submit"]');
      if (!button) return handler(event);
      sifaAuthPending = true;
      const original = Array.from(button.childNodes);
      const wasDisabled = button.disabled;
      const priorBusy = form.getAttribute('aria-busy');
      const controls = Array.from(form.querySelectorAll('button')).map(b => [b, b.disabled]);
      const status = document.createElement('span');
      status.className = 'sifa-auth-live';
      status.setAttribute('role', 'status');
      status.setAttribute('aria-live', 'polite');
      try {
        if (!document.getElementById('sifa-auth-loading-style')) {
          const style = document.createElement('style');
          style.id = 'sifa-auth-loading-style';
          style.textContent = '.sifa-auth-spinner{display:inline-block;width:1em;height:1em;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;box-sizing:border-box;vertical-align:-.12em;margin-inline-end:.55em;animation:sifa-auth-spin .8s linear infinite}.sifa-auth-live{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}@keyframes sifa-auth-spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.sifa-auth-spinner{animation:none}}';
          document.head.append(style);
        }
        const spinner = document.createElement('span');
        spinner.className = 'sifa-auth-spinner';
        spinner.setAttribute('aria-hidden', 'true');
        form.after(status);
        form.setAttribute('aria-busy', 'true');
        button.replaceChildren(spinner, document.createTextNode(label));
        controls.forEach(([b]) => { b.disabled = true; });
        status.textContent = label + ' Please wait.';
        await handler(event);
      } catch (error) {
        console.error('SIFA authentication request failed:', error);
        onFailure();
      } finally {
        button.replaceChildren(...original);
        controls.forEach(([b, disabled]) => { b.disabled = disabled; });
        button.disabled = wasDisabled;
        if (priorBusy === null) form.removeAttribute('aria-busy');
        else form.setAttribute('aria-busy', priorBusy);
        status.remove();
        sifaAuthPending = false;
      }
    };
  }
  $('loginForm').addEventListener('submit',sifaAuthLoading('Signing in…', async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);try{msg('Signing in…');const {error}=await sb.auth.signInWithPassword({email:String(fd.get('email')).trim(),password:String(fd.get('password'))});if(error)throw error;await updateUI();}catch(err){msg(err.message||'Sign-in failed.','error');}}, () => msg('Unable to sign in right now. Please try again.', 'error')));
 function bindLegacyRefresh(id,loader,label){const button=$(id);if(!button)return;button.addEventListener('click',async()=>{if(button.disabled)return;collapseWorkspaceAccordions();setRefreshButtonLoading(button,'Refreshing…',label,true);try{await loader();}finally{setRefreshButtonLoading(button,'Refreshing…',label,false);}});}
 bindLegacyRefresh('refreshApps',loadApps,'Refresh applications');
 bindLegacyRefresh('refreshReceipts',loadReceipts,'Refresh receipts');
 bindLegacyRefresh('refreshEnrollments',loadEnrollments,'Refresh enrollments');
 bindLegacyRefresh('refreshScholarships',loadScholarships,'Refresh scholarships');
 bindLegacyRefresh('refreshCertificates',loadCertificates,'Refresh certificates');
 bindLegacyRefresh('refreshStaffActivity',loadStaffActivity,'Refresh activity');
 document.querySelectorAll('.staff-nav-group').forEach(group=>group.addEventListener('toggle',()=>{if(!group.open)return;document.querySelectorAll('.staff-nav-group').forEach(other=>{if(other!==group)other.open=false;});}));$('signOut').addEventListener('click',async()=>{const {error}=await sb.auth.signOut({scope:'local'});if(error){msg('Could not sign out. Please try again.','error');return;}await updateUI();msg('');});sb.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'){window.SIFAClearStaffPhoto?.($('staffAvatar'));$('console').classList.add('hidden');}if(event!=='TOKEN_REFRESHED')setTimeout(updateUI,0);});updateUI();
})();

