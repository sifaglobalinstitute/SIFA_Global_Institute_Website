(()=>{
 const cfg=window.SIFA_SUPABASE_CONFIG||{},$=id=>document.getElementById(id),msg=(t,type="")=>{if(t==='Please sign in to continue.' && !$("cmLogin").hidden){t="";type="";}$("cmMessage").textContent=t;$("cmMessage").className="cm-msg"+(type?" "+type:"")};
 if(!window.supabase||!cfg.url||!cfg.anonKey){finishStartup();msg("Supabase is not configured.","error");return}
 
const sb = window.supabase.createClient(
  cfg.url,
  cfg.anonKey,
  window.SIFA_AUTH_OPTIONS
);

 // Session recovery: only retry the read-only identity check, never a write.
 let recoveryInFlight=null;
 const sessionReturnMessage='Please sign in to continue.';
 function sessionFailure(){const e=new Error(sessionReturnMessage);e.sifaSessionEnded=true;return e;}
 function showSignedOut(){window.SIFAClearStaffPhoto?.($('cmStaffAvatar'));$('cmWorkspace').hidden=true;$('cmLogin').hidden=false;$('cmMaterials').replaceChildren();openFolders.clear();libraryProgram='';form.reset();syncType(); msg('');}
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
   const request=token=>fetch(`${cfg.url}/functions/v1/sifa-classroom-api`,{method:'POST',headers:{'Content-Type':'application/json',apikey:cfg.anonKey,Authorization:`Bearer ${token}`},body:JSON.stringify({action,...payload}),signal:AbortSignal.timeout(20000)});
   let r=await request(initial.access_token);
   if(r.status===401 && action==='list-staff'){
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

 function btn(label,fn,primary=false){const b=document.createElement("button");b.type="button";b.className=primary?"btn btn-primary":"btn btn-secondary";b.textContent=label;b.addEventListener("click",fn);return b}
 const form=$('cmUploadForm');
 const formats={"pdf": "application/pdf", "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "csv": "text/csv", "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation", "mp4": "video/mp4", "webm": "video/webm", "mp3": "audio/mpeg", "m4a": "audio/mp4", "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp", "zip": "application/zip"},categories={"book": ["pdf", "docx"], "lesson": ["pdf", "docx"], "assignment": ["pdf", "docx", "xlsx", "csv"], "announcement": ["pdf"], "video": ["mp4", "webm"], "audio": ["mp3", "m4a"], "spreadsheet": ["xlsx", "csv"], "presentation": ["pptx"], "image": ["jpg", "jpeg", "png", "webp"], "practice_package": ["zip"]};
 const linkTypes=['live','link','video_link','software_link'];
 function syncType(){const type=form.elements.material_type.value;const link=linkTypes.includes(type),notice=type==='admission_notice';$('cmFileField').hidden=link||notice;form.elements.file.required=!link&&!notice;$('cmUrlField').hidden=!link;form.elements.resource_url.required=link;form.elements.description.required=notice;form.elements.file.accept=(categories[type]||[]).map(x=>'.'+x).join(',');$('cmFileHint').textContent=(categories[type]||[]).map(x=>x.toUpperCase()).join(', ')+' · Maximum '+(type==='video'?50:type==='image'?10:20)+' MB'+(type==='video'?' · For larger videos select Recorded video (external link).':'');$('cmUrlHint').textContent=type==='video_link'?'Use a restricted provider link for private lessons. Anyone with an unlisted link may share it.':type==='software_link'?'Use an official vendor HTTPS link.':'Use an authorized HTTPS resource.';}
 form.elements.material_type.addEventListener('change',syncType);syncType();
 async function loadPrograms(){const b=await api('list-programs');const select=form.elements.program,old=select.value;select.replaceChildren(new Option('Select program',''));for(const name of b.programs||[])select.add(new Option(name,name));if([...select.options].some(o=>o.value===old))select.value=old;}
 const typeLabel={"book": "Books and documents", "lesson": "Lessons and notes", "assignment": "Assignments", "announcement": "Announcements", "video": "Recorded video (upload)", "audio": "Audio lessons", "spreadsheet": "Excel and CSV practice", "presentation": "Presentations", "image": "Educational images", "practice_package": "Practice packages"};

 const resourceLabels={live:'Live classroom meetings',link:'External videos, software and learning links',admission_notice:'Private admission notices'};
 const openFolders=new Set();
 function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
 function folder(key,title,count){const d=el('details',undefined,'cm-folder');const summary=el('summary');summary.append(el('span',title),el('span',String(count),'cm-count'));d.append(summary);d.open=openFolders.has(key);d.addEventListener('toggle',()=>{if(d.open)openFolders.add(key);else openFolders.delete(key)});return d;}
 function safeUrl(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u:null}catch{return null}}
 function preview(item,isFile,card){const panel=el('div',undefined,'cm-preview');panel.hidden=true;const button=btn('View / Preview',async()=>{if(!panel.hidden){panel.hidden=true;panel.replaceChildren();button.textContent='View / Preview';return}button.disabled=true;try{const data=await api(isFile?'staff-material-preview':'staff-resource-preview',{id:item.id});if(!card.isConnected)return;panel.replaceChildren();panel.append(el('strong',item.title),el('p',item.description||'No description provided.'));if(data.url){const u=safeUrl(data.url);if(!u)throw Error('Invalid resource link.');if(isFile){const origin=new URL(cfg.url).origin;if(u.origin!==origin)throw Error('Unexpected storage address.');const mime=data.content_type||'';if(['video/mp4','video/webm','audio/mpeg','audio/mp4','audio/x-m4a'].includes(mime)){const player=el(mime.startsWith('video/')?'video':'audio');player.controls=true;player.preload='metadata';player.src=u.href;panel.append(player);}else if(['image/jpeg','image/png','image/webp'].includes(mime)){const image=el('img');image.src=u.href;image.alt=item.title;panel.append(image);}const a=el('a',mime==='application/pdf'?'Open PDF':'Open / download file','btn btn-secondary');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';panel.append(a);panel.append(el('p','Temporary private link. Do not share it. Office documents and ZIP files open or download using your device.','cm-small'));}else{const a=el('a','Open external resource','btn btn-secondary');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';panel.append(a,el('p','External provider permissions apply.','cm-small'));}}panel.hidden=false;button.textContent='Close preview';}catch(e){msg(e.message,'error')}finally{button.disabled=false}});return [button,panel];}
 function confirmResourceDelete(item,isFile){
   return new Promise(resolve=>{
     const dialog=document.createElement('dialog');
     dialog.className='sifa-delete-dialog';
     dialog.setAttribute('aria-labelledby','sifa-delete-title');
     dialog.setAttribute('aria-describedby','sifa-delete-description');
     const header=el('div',undefined,'sifa-delete-header');
     header.append(el('span','SIFA GLOBAL INSTITUTE · DIGITAL CAMPUS','sifa-delete-brand'));
     const heading=el('h2','Delete learning resource?');heading.id='sifa-delete-title';header.append(heading);
     const body=el('div',undefined,'sifa-delete-body');
     body.append(el('p',item.title,'sifa-delete-name'),el('p',item.program,'sifa-delete-program'));
     const description=el('p',isFile?'This will permanently remove the resource and its uploaded file from SIFA.':'This will permanently remove the resource link or notice from SIFA. Any externally hosted file or video will remain unchanged.');
     description.id='sifa-delete-description';body.append(description,el('p','This action cannot be undone.','sifa-delete-warning'));
     if(item.published)body.append(el('p','Students will no longer be able to access this resource through the classroom.'));
     const footer=el('div',undefined,'sifa-delete-footer');
     const cancel=btn('Cancel',()=>dialog.close('cancel'));cancel.className='sifa-delete-cancel';cancel.autofocus=true;
     const remove=btn('Delete permanently',()=>dialog.close('delete'));remove.className='sifa-delete-confirm';
     footer.append(cancel,remove);dialog.append(header,body,footer);
     dialog.addEventListener('cancel',ev=>{ev.preventDefault();dialog.close('cancel');});
     dialog.addEventListener('close',()=>{const approved=dialog.returnValue==='delete';dialog.remove();resolve(approved);},{once:true});
     document.body.append(dialog);try{dialog.showModal();cancel.focus();}catch(e){dialog.remove();resolve(false);msg('Unable to open confirmation. Please refresh and try again.','error');}
   });
 }
 function resourceCard(item,isFile){const card=el('article',undefined,'cm-item');card.append(el('h3',item.title),el('p',item.program+(isFile?' · '+Math.max(1,Math.round(item.byte_size/1024))+' KB':'')));if(item.description)card.append(el('p',item.description));card.append(el('p',item.published?'Published to eligible students':'Draft — not visible to students',item.published?'cm-state cm-state-live':'cm-state'));const actions=el('div',undefined,'cm-actions');const [view,panel]=preview(item,isFile,card);view.classList.add('cm-view');actions.append(view,btn(item.published?'Unpublish':'Publish',async()=>{try{await api(isFile?'set-published':'set-resource-published',{id:item.id,published:!item.published});await load();msg('Resource updated.','success')}catch(e){msg(e.message,'error')}},true),btn(isFile?'Delete permanently':'Delete resource',async()=>{if(!await confirmResourceDelete(item,isFile))return;try{await api(isFile?'delete':'delete-resource',{id:item.id});await load();msg('Resource deleted.','success')}catch(e){msg(e.message,'error')}}));actions.children[1].classList.add('cm-publish');actions.children[2].classList.add('cm-delete');card.append(actions,panel);return card;}
 function renderLibrary(files,links){
 const host=$('cmMaterials');host.replaceChildren();const all=[...files,...links];let mode='all';
 const stats=el('div',undefined,'cm-library-stats'),tiles=[];host.append(stats);
 const filter=el('select');filter.setAttribute('aria-label','Filter library by program');filter.add(new Option('All programs',''));for(const name of [...new Set(all.map(x=>x.program))].sort())filter.add(new Option(name,name));filter.value=[...filter.options].some(o=>o.value===libraryProgram)?libraryProgram:'';
 const label=el('label','Filter by course / program','cm-library-filter');label.append(filter);host.append(label);
 const modeBar=el('div',undefined,'cm-library-mode'),modeText=el('span','Showing all resources');const reset=btn('Show all resources',()=>{mode='all';draw()});modeBar.append(modeText,reset);host.append(modeBar);
 const groups=el('div',undefined,'cm-library-results');host.append(groups);
 const modes=[['files','Uploaded files'],['links','Links & notices'],['drafts','Drafts'],['published','Published']];
 for(const [key,title] of modes){const tile=el('button');tile.type='button';const count=el('strong','0');tile.append(count,el('span',title));tile.addEventListener('click',()=>{mode=mode===key?'all':key;draw();groups.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'})});tiles.push({key,tile,count});stats.append(tile)}
 function draw(){groups.replaceChildren();const program=filter.value;const byProgram=x=>!program||x.program===program;const f=files.filter(byProgram),l=links.filter(byProgram),both=[...f,...l];const counts={files:f.length,links:l.length,drafts:both.filter(x=>!x.published).length,published:both.filter(x=>x.published).length};for(const {key,tile,count} of tiles){count.textContent=String(counts[key]);tile.setAttribute('aria-pressed',String(mode===key))}modeText.textContent=mode==='all'?'Showing all resources':'Showing '+modes.find(x=>x[0]===mode)[1].toLowerCase();reset.hidden=mode==='all';
 for(const [heading,items,key,labels,isFile] of [['Uploaded materials',f,'files',typeLabel,true],['Links and notices',l,'links',resourceLabels,false]]){if((mode==='files'||mode==='links')&&mode!==key)continue;const section=el('section',undefined,'cm-library-section');section.append(el('h3',heading));const filtered=items.filter(x=>mode==='drafts'?!x.published:mode==='published'?!!x.published:true);const types=[...new Set([...Object.keys(labels),...filtered.map(x=>isFile?x.material_type:x.resource_type)])];for(const type of types){const subset=filtered.filter(x=>(isFile?x.material_type:x.resource_type)===type);const cat=folder(key+'/'+type,labels[type]||type,subset.length);for(const published of [false,true]){if(mode==='drafts'&&published||mode==='published'&&!published)continue;const entries=subset.filter(x=>!!x.published===published);const sub=folder(key+'/'+type+'/'+published,published?'Published':'Drafts',entries.length);if(!entries.length)sub.append(el('p','No resources here yet.','cm-small'));for(const item of entries)sub.append(resourceCard(item,isFile));cat.append(sub)}section.append(cat)}groups.append(section)}}
 filter.addEventListener('change',()=>{libraryProgram=filter.value;draw()});draw();}
 let libraryProgram='';
 function renderResources(items){return window.SIFASectionLoading ? window.SIFASectionLoading($('cmMaterials'),'Loading classroom materials…',()=>renderResourcesData(items)) : renderResourcesData(items);}
 async function renderResourcesData(items){const b=await api('list-resources');renderLibrary(items||[],b.items||[]);}
 async function load(){try{const b=await api('list-staff');await renderResources(b.items);}catch(e){msg(e.message,'error');$('cmMaterials').textContent='Resources could not be loaded.';}}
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
  $("cmLoginForm").addEventListener("submit",sifaAuthLoading("Signing in…", async ev=>{ev.preventDefault();const f=new FormData(ev.currentTarget);try{msg("Signing in…");const {error}=await sb.auth.signInWithPassword({email:String(f.get("email")).trim(),password:String(f.get("password"))});if(error)throw error;await update()}catch(e){msg(e.message||"Sign in failed.","error")}}, () => msg('Unable to sign in right now. Please try again.', 'error')));
 let uiQueue=Promise.resolve();function finishStartup(){const n=$('cmMessage');if(n?.hasAttribute('data-sifa-startup')){n.removeAttribute('data-sifa-startup');window.SIFASetBusy?.(n,false);n.removeAttribute('data-sifa-busy');}}
 function update(){uiQueue=uiQueue.catch(()=>{}).then(async()=>{try{await refreshUI();}catch(e){msg('Unable to open the workspace. Reload to try again.','error');}finally{finishStartup();}});return uiQueue;} async function refreshUI(){window.SIFAClearStaffPhoto?.($('cmStaffAvatar'));const {data}=await sb.auth.getSession();if(!data.session){showSignedOut();return}try{const b=await api("list-staff");const user=data.session.user;const name=String(user.user_metadata?.full_name||user.user_metadata?.name||"").trim();$("cmIdentity").textContent=name||"Staff member — name not set";$("cmStaffEmail").textContent=user.email||"";$("cmStaffRole").textContent=String(b.role||"Staff").replaceAll("_"," ").replace(/^./,c=>c.toUpperCase());$("cmStaffAvatar").textContent=name?name.split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase():"S";void window.SIFAStaffPhoto?.(sb,user.id,$("cmStaffAvatar"));$("cmLogin").hidden=true;$("cmWorkspace").hidden=false;msg(`Staff access verified. Role: ${b.role}.`,"success");await loadPrograms();await renderResources(b.items)}catch(e){$("cmLogin").hidden=false;$("cmWorkspace").hidden=true;if(e.sifaSessionEnded)msg("");else msg(e.message,"error")}}
 $("cmUploadForm").addEventListener("submit",async ev=>{ev.preventDefault();const f=new FormData(ev.currentTarget),file=f.get("file");const type=String(f.get('material_type'));if(linkTypes.includes(type)||type==='admission_notice'){const button=$('cmUploadButton');button.disabled=true;try{await api('create-resource',{title:String(f.get('title')),program:String(f.get('program')),resource_type:['video_link','software_link'].includes(type)?'link':type,resource_url:String(f.get('resource_url')||''),description:String(f.get('description')||''),published:f.get('published')==='on'});msg('Resource saved successfully.','success');form.reset();syncType();await load();}catch(e){msg(e.message,'error')}finally{button.disabled=false;}return;}if(!(file instanceof File)||!file.size){msg('Choose a learning file first.','error');return}const ext=file.name.split('.').pop().toLowerCase(),mime=formats[ext],limit=(type==='video'?50:type==='image'?10:20)*1024*1024;if(!categories[type]?.includes(ext)||!mime){msg('Choose an approved file format for this section.','error');return}if(file.size>limit){msg(type==='video'?'Video exceeds 50 MB. Select Recorded video (external link).':'File exceeds the allowed size.','error');return}
 const button=$("cmUploadButton");button.disabled=true;button.textContent="Uploading…";
 try{const meta={title:String(f.get("title")).trim(),program:String(f.get("program")).trim(),material_type:String(f.get("material_type")),filename:file.name,byte_size:file.size,content_type:mime,description:String(f.get("description")||"").trim()};
 const {data:before}=await sb.auth.getSession();const upload=await api("create-upload",meta);const {data:sessionData}=await sb.auth.getSession();if(!before.session||sessionData.session?.user.id!==before.session.user.id)throw sessionFailure();const {error:upError}=await sb.storage.from("sifa-learning-materials").uploadToSignedUrl(upload.path,upload.token,file,{contentType:mime,upsert:false});if(upError)throw upError;
 const {data:after}=await sb.auth.getSession();if(after.session?.user.id!==before.session.user.id)throw sessionFailure();
 await api("publish",{...meta,path:upload.path,published:f.get("published")==="on",sort_order:0});msg("File uploaded successfully. "+(f.get("published")==="on"?"It is published for eligible students.":"It is saved as a draft until you publish it."),"success");
$("cmUploadForm").reset();

syncType();
await load();
 }catch(e){msg(e.message||"Upload failed. Check that the classroom schema and Edge Function are deployed.","error")}finally{button.disabled=false;button.textContent="Save resource"}});
 
$("cmRefresh").addEventListener("click", async () => {
  msg("Refreshing classroom materials…");
  window.SIFASetBusy?.($("cmMessage"),true);

  try {
    const result = await api("list-staff");
    await renderResources(result.items || []);
    msg(
      `Loaded ${(result.items || []).length} classroom materials.`,
      "success"
    );
  } catch (error) {
    msg(error.message || "Failed to refresh materials.", "error");
  } finally {window.SIFASetBusy?.($("cmMessage"),false);}
});
$("cmSignOut").addEventListener("click",async()=>{const {error}=await sb.auth.signOut({scope:"local"});if(error){msg("Could not sign out. Please try again.","error");return;}await update();msg("")});sb.auth.onAuthStateChange(event=>{if(event==="SIGNED_OUT"){window.SIFAClearStaffPhoto?.($("cmStaffAvatar"));$("cmWorkspace").hidden=true;}if(event!=="TOKEN_REFRESHED")setTimeout(update,0)});update();
})();
