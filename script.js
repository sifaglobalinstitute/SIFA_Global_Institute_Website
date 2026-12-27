

// SIFA mobile navigation menu — shared by all pages
function initializeSifaMenu() {
  const header = document.querySelector("header");
  const menu = header?.querySelector(".menu");
  const nav = header?.querySelector("nav");
  const list = nav?.querySelector("ul");
  if (!header || !menu || !nav || !list || menu.dataset.sifaMenuReady === "true") return;
  menu.dataset.sifaMenuReady = "true";
  menu.type = "button";
  menu.setAttribute("aria-controls", "sifa-main-navigation");
  list.id = list.id || "sifa-main-navigation";

  function setMenuOpen(isOpen) {
    list.classList.toggle("open", isOpen);
    menu.setAttribute("aria-expanded", String(isOpen));
    menu.setAttribute("aria-label", isOpen ? "Close menu" : "Open menu");
    menu.textContent = isOpen ? "✕" : "☰";
  }

  setMenuOpen(false);
  window.matchMedia("(max-width: 1350px)").addEventListener("change", () => setMenuOpen(false));
  menu.addEventListener("click", function (event) {
    event.preventDefault();
    event.stopPropagation();
    setMenuOpen(!list.classList.contains("open"));
  });

  list.addEventListener("click", function (event) {
    if (event.target.closest("a")) setMenuOpen(false);
  });

  document.addEventListener("keydown", function(event) {
    if (event.key === "Escape") setMenuOpen(false);
  });

  document.addEventListener("click", function(event) {
    if (!header.contains(event.target)) setMenuOpen(false);
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeSifaMenu);
} else {
  initializeSifaMenu();
}

document.querySelectorAll('a[href^="#"]').forEach(a=>{
  a.addEventListener('click',e=>{
    const id=a.getAttribute('href');
    if(id.length>1){
      const el=document.querySelector(id);
      if (el) {
  e.preventDefault();
  el.scrollIntoView({ behavior: 'smooth' });

  const nav = document.querySelector('header nav ul');
  const menu = document.querySelector('header .menu');

  nav?.classList.remove('open');

  if (menu) {
    menu.setAttribute('aria-expanded', 'false');
    menu.setAttribute('aria-label', 'Open menu');
    menu.textContent = '☰';
  }
}
    }
  })
});

const year=document.querySelector('[data-year]');
if(year) year.textContent=new Date().getFullYear();

const apply=document.querySelector('#applicationForm');


// SIFA floating AI — shared pages; no account data or persistent chat storage.
(function () {
  'use strict';
  // Available on every page that loads this shared script.
  // The dedicated AI page already has its own chat interface.
  if (/\/ai-support(?:\.html)?\/?$/i.test(location.pathname)) return;
  function init() {
    if (document.getElementById('sifa-floating-ai')) return;
    const host = document.createElement('div');
    host.id = 'sifa-floating-ai';
    document.body.append(host);
    const root = host.attachShadow({mode:'open'});
    root.innerHTML = `<style>
      :host{all:initial;position:fixed;right:max(20px,env(safe-area-inset-right));bottom:calc(18px + env(safe-area-inset-bottom,0px));z-index:9000;width:max-content;max-width:calc(100vw - 24px);font:14px/1.5 system-ui,sans-serif;color:#102e52;display:block}
      *{box-sizing:border-box}button,textarea,a{font:inherit}button{cursor:pointer}button:focus-visible,a:focus-visible,textarea:focus-visible{outline:3px solid #1888c6;outline-offset:3px}button:disabled{opacity:.55;cursor:wait}[hidden]{display:none!important}
      .launcher{margin-left:auto;display:flex;align-items:center;gap:9px;border:1px solid #fff5;background:linear-gradient(125deg,#0b2849,#116b41);color:white;border-radius:28px;padding:0 16px;height:50px;font-weight:700;box-shadow:0 5px 18px #092b5040}svg{width:22px;height:22px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
      .launcher:hover{filter:brightness(1.12)}.launcher:active{transform:translateY(1px)}.panel{width:min(380px,calc(100vw - 28px));height:min(520px,calc(100dvh - 100px));max-height:calc(100vh - 100px);margin-bottom:10px;border:1px solid #d6e3eb;border-radius:16px;overflow:hidden;background:white;box-shadow:0 12px 40px #062a5238;display:flex;flex-direction:column}
      .head{display:flex;align-items:center;gap:10px;padding:13px 14px;background:#092b50;color:white;border-bottom:3px solid #54c62f}.head img{width:34px;height:34px;object-fit:contain;background:transparent;border-radius:50%}.head strong{font-size:16px;display:block}.head small{font-size:11px;color:#d8e8f2}.heading{flex:1}.icon{background:transparent;border:1px solid #ffffff50;color:white;border-radius:8px;width:34px;height:34px;display:grid;place-items:center}.icon svg{width:18px;height:18px}
      .tools{display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-bottom:1px solid #e1e9ef;gap:8px}.tools a,.tools button{font-size:12px;font-weight:650;color:#0b6240;background:none;border:0;text-decoration:none;padding:5px}.tools button:hover,.tools a:hover{text-decoration:underline}
      .log{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:14px;display:flex;flex-direction:column;gap:10px}.bubble{max-width:94%;padding:10px 12px;background:#edf4f7;border-radius:12px 12px 12px 3px;white-space:pre-wrap;overflow-wrap:anywhere;align-self:flex-start}.bubble.user{align-self:flex-end;background:#092b50;color:white;border-radius:12px 12px 3px 12px}.bubble a{color:#075b9c;text-decoration:underline}.bubble.user a{color:white}.suggestions{display:flex;flex-wrap:wrap;gap:6px}.suggestions button{background:white;color:#0b6240;border:1px solid #c6dfd3;border-radius:9px;padding:7px 9px;font-size:12px;text-align:left}.suggestions button:hover{background:#edf7f0}
      form{padding:10px 12px 8px;border-top:1px solid #dbe5ee}.composer{display:flex;align-items:flex-end;gap:8px;border:1px solid #b9cbd8;border-radius:13px;padding:6px}.composer:focus-within{border-color:#16834c}textarea{display:block;flex:1;min-width:0;resize:none;border:0;background:white;color:#102e52;padding:7px;min-height:40px;max-height:100px;outline:none!important;font-size:16px}.send{background:#116b41;color:white;border:0;border-radius:9px;width:40px;height:40px;display:grid;place-items:center;flex:none}.notice{color:#52677f;font-size:10.5px;margin:6px 0 0;text-align:center;line-height:1.4}.notice a{color:#116b41}.status{font-size:12px;color:#52677f;margin:4px 0 0}.confirm{padding:10px 12px;background:#f1f6fa;border-bottom:1px solid #dbe5ee;font-size:12px}.confirm button{padding:6px 10px;border:1px solid #b8cad8;background:white;color:#102e52;border-radius:7px;margin:5px 6px 0 0}.confirm .danger{background:#a52c24;color:white;border-color:#a52c24}
      .bubble.assistant{white-space:normal;max-width:96%;line-height:1.55}.bubble.assistant p{margin:5px 0}.bubble.assistant ul{margin:5px 0;padding-inline-start:18px}.bubble.assistant li{margin:3px 0}.bubble.assistant strong{color:#102e52}.bubble.assistant blockquote{margin:5px 0;padding-inline-start:9px;border-inline-start:2px solid #16834c}.status:empty{display:none}.dots{display:flex;gap:5px;align-items:center}.dots span{width:7px;height:7px;background:#116b41;border-radius:50%;animation:pulse 1s infinite alternate}.dots span:nth-child(2){animation-delay:.15s}.dots span:nth-child(3){animation-delay:.3s}@keyframes pulse{to{opacity:.3;transform:translateY(-3px)}}@media(prefers-reduced-motion:reduce){.dots span{animation:none}}
      @media(max-width:480px){:host{right:max(12px,env(safe-area-inset-right));bottom:calc(12px + env(safe-area-inset-bottom,0px))}.launcher{height:48px;padding:0 14px}.panel{width:calc(100vw - 24px);height:min(520px,calc(100dvh - 80px));max-height:calc(100vh - 80px)}}
    </style>
    <section class="panel" id="panel" aria-label="SIFA AI conversation" hidden>
      <div class="head"><img src="assets/sifa-logo.webp" alt=""><div class="heading"><strong>SIFA AI</strong><small>Learning &amp; institutional support</small></div><button class="icon" id="minimize" type="button" aria-label="Minimize chat"><svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg></button></div>
      <div class="tools"><button type="button" id="new">＋ New chat</button><a href="https://wa.me/250782817643" target="_blank" rel="noopener noreferrer">Founder</a><a href="ai-support.html">Full chat ↗</a></div>
      <div class="confirm" id="confirm" hidden>Clear this conversation?<br><button class="danger" id="yes" type="button">Clear</button><button id="no" type="button">Cancel</button></div>
      <div class="log" id="log" role="log" aria-live="polite" aria-relevant="additions"></div>
      <form id="form"><div class="composer"><textarea id="question" rows="1" maxlength="4000" placeholder="Ask SIFA AI…" aria-label="Your question" required></textarea><button class="send" id="send" type="submit" aria-label="Send message"><svg viewBox="0 0 24 24"><path d="M12 19V5m-7 7 7-7 7 7"/></svg></button></div><div class="status" id="status" role="status"></div><p class="notice">AI may make mistakes. External AI processing; no private data. <a href="privacy.html">Privacy</a></p></form>
    </section><button class="launcher" id="launcher" type="button" aria-controls="panel" aria-expanded="false"><svg viewBox="0 0 24 24"><path d="M20 11.5a8 8 0 0 1-8 8H5l1.8-4A8 8 0 1 1 20 11.5Z"/><path d="M9 11h.01M12 11h.01M15 11h.01" stroke-width="2.8"/></svg><span>Ask SIFA AI</span></button>`;
    const $ = id => root.getElementById(id);
    const panel=$('panel'), log=$('log'), input=$('question'), send=$('send'), status=$('status'), launcher=$('launcher');
    let history=[], active=null, generation=0, idle=null, configPromise=null;
function appendMessageWithLinks(container, text) {
  const value = String(text || "").replace(/https?:\/\/sifaglobalinstitutewebsite\.vercel\.app\/?/gi,"https://sifaglobalinstitute.pages.dev/").replace(/https?:\/\/sifaglobalinstitute\.github\.io\/SIFA_Global_Institute_Website\/?/gi,"https://sifaglobalinstitute.pages.dev/").replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g,"$1 — $2");
  const lines = value.split(/\r?\n/);
  let list = null;

  function appendInline(parent, content) {
    const pattern = /(https?:\/\/[^\s]+|mailto:[^\s]+|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|\*\*[^*]+\*\*|\*[^*\n]+\*)/gi;
    let last = 0;
    let match;

    while ((match = pattern.exec(content)) !== null) {
      if (match.index > last) {
        parent.appendChild(
          document.createTextNode(content.slice(last, match.index))
        );
      }

      const raw = match[0];

      if (/^https?:\/\/|^mailto:/i.test(raw)) {
        let url = raw;
        let trailing = "";

        while (/[.,!?;:)\]]$/.test(url)) {
          trailing = url.slice(-1) + trailing;
          url = url.slice(0, -1);
        }

        const a = document.createElement("a");
        a.href = url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = url;
        parent.appendChild(a);

        if (trailing) {
          parent.appendChild(document.createTextNode(trailing));
        }
      } else if (/^[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}$/i.test(raw)) {
        const a = document.createElement("a");
        a.href = "mailto:" + raw;
        a.textContent = raw;
        parent.appendChild(a);
      } else if (raw.startsWith("**")) {
        const strong = document.createElement("strong");
        appendInline(strong, raw.slice(2, -2));
        parent.appendChild(strong);
      } else {
        const em = document.createElement("em");
        appendInline(em, raw.slice(1, -1));
        parent.appendChild(em);
      }

      last = match.index + raw.length;
    }

    if (last < content.length) {
      parent.appendChild(
        document.createTextNode(content.slice(last))
      );
    }
  }

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) {
      list = null;
      continue;
    }

    if (/^[-*_]{3,}$/.test(trimmed)) { list = null; continue; }
    if (trimmed.startsWith("> ")) { list = null; const quote = document.createElement("blockquote"); appendInline(quote, trimmed.slice(2)); container.appendChild(quote); continue; }
    const item = trimmed.match(/^[-*+]\s+(.+)$/);

    if (item) {
      if (!list) {
        list = document.createElement("ul");
        container.appendChild(list);
      }

      const li = document.createElement("li");
      appendInline(li, item[1]);
      list.appendChild(li);
      continue;
    }

    list = null;

    const heading = trimmed.match(/^#{1,6}\s+(.+)$/);
    const paragraph = document.createElement("p");

    appendInline(paragraph, heading ? heading[1] : trimmed);

    if (heading) {
      const strong = document.createElement("strong");
      while (paragraph.firstChild) {
        strong.appendChild(paragraph.firstChild);
      }
      paragraph.appendChild(strong);
    }

    container.appendChild(paragraph);
  }
}
    function bubble(role,text) { const el=document.createElement("div"); el.className="bubble "+role; if(role==="assistant") appendMessageWithLinks(el,text); else el.textContent=String(text); log.append(el); log.scrollTop=log.scrollHeight; return el; }
    function welcome(){log.replaceChildren();bubble('assistant','Hello! How can I help you today?');const choices=document.createElement('div');choices.className='suggestions';['What courses does SIFA offer?','How can I apply?','What are the tuition fees?','Explain debits and credits.'].forEach(q=>{const b=document.createElement('button');b.type='button';b.textContent=q;b.onclick=()=>{if(!active){input.value=q;input.focus();resize();}};choices.append(b);});log.append(choices);}
    function resize(){input.style.height='auto';input.style.height=Math.min(100,input.scrollHeight)+'px';}
    function touch(){clearTimeout(idle);if(history.length||active)idle=setTimeout(reset,5*60*1000);}
    function reset(){generation++;if(active)active.abort();active=null;history=[];clearTimeout(idle);send.disabled=false;input.value='';resize();status.textContent='';$('confirm').hidden=true;welcome();}
    function toggle(open){panel.hidden=!open;launcher.setAttribute('aria-expanded',String(open));launcher.querySelector('span').textContent=open?'Close chat':'Ask SIFA AI';if(open){touch();input.focus();}else launcher.focus();}
    function config(){if(window.SIFA_SUPABASE_CONFIG?.url&&window.SIFA_SUPABASE_CONFIG?.anonKey)return Promise.resolve(window.SIFA_SUPABASE_CONFIG);if(!configPromise)configPromise=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='supabase-config.js';s.onload=()=>{const c=window.SIFA_SUPABASE_CONFIG;if(c?.url&&c?.anonKey)resolve(c);else reject(new Error('Missing configuration'));};s.onerror=()=>reject(new Error('Configuration unavailable'));document.head.append(s);}).catch(e=>{configPromise=null;throw e;});return configPromise;}
    $('form').addEventListener('submit',async e=>{e.preventDefault();const q=input.value.trim();if(!q||active)return;const token=++generation;const controller=new AbortController();active=controller;send.disabled=true;const prior=history.slice(-12).map(m=>({role:m.role==='assistant'?'model':'user',text:m.text}));history.push({role:'user',text:q});log.querySelector('.suggestions')?.remove();bubble('user',q);input.value='';resize();status.textContent='';const dots=document.createElement('div');dots.className='bubble dots';dots.setAttribute('aria-label','Preparing answer');dots.innerHTML='<span></span><span></span><span></span>';log.append(dots);log.scrollTop=log.scrollHeight;touch();const timeout=setTimeout(()=>controller.abort(),60000);try{const c=await config();if(controller.signal.aborted)throw new Error('Request cancelled');const res=await fetch(c.url.replace(/\/$/,'')+'/functions/v1/sifa-ai-chat',{method:'POST',headers:{'Content-Type':'application/json',apikey:c.anonKey},body:JSON.stringify({question:q,history:prior}),signal:controller.signal});const data=await res.json();if(!res.ok||typeof data.answer!=='string'||!data.answer.trim())throw new Error('No answer');if(token!==generation)return;const text=data.answer+(data.incomplete?'\n\nThis response may be incomplete. Ask a narrower follow-up.':'');history.push({role:'assistant',text});history=history.slice(-24);dots.remove();bubble('assistant',text);status.textContent='';}catch(e){if(token!==generation)return;dots.remove();history.pop();bubble('assistant','The online assistant is temporarily unavailable. Please try again, or open the full SIFA AI page for available guidance.');if(!input.value)input.value=q;resize();status.textContent='';}finally{clearTimeout(timeout);if(token===generation){active=null;send.disabled=false;touch();}}});
    launcher.onclick=()=>toggle(panel.hidden);$('minimize').onclick=()=>toggle(false);$('new').onclick=()=>{$('confirm').hidden=false;$('no').focus();};$('no').onclick=()=>{$('confirm').hidden=true;$('new').focus();};$('yes').onclick=()=>{reset();input.focus();};input.addEventListener('input',()=>{resize();touch();});input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();if(!e.repeat&&!active)$('form').requestSubmit();}});root.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){e.stopPropagation();toggle(false);}touch();});root.addEventListener('click',touch);window.addEventListener('pagehide',reset);document.addEventListener('visibilitychange',()=>{if(document.hidden)reset();});welcome();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();

// SIFA — Universal password visibility control
(function () {
  "use strict";

  const eye = `<svg viewBox="0 0 24 24" width="20" height="20"
    fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true">
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/>
    <circle cx="12" cy="12" r="3"/>
  </svg>`;

  const eyeOff = `<svg viewBox="0 0 24 24" width="20" height="20"
    fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true">
    <path d="M3 3l18 18"/>
    <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/>
    <path d="M9.9 5.2A11 11 0 0 1 12 5c6.4 0 10 7 10 7a16 16 0 0 1-3 3.9"/>
    <path d="M6.2 6.2C3.5 8.4 2 12 2 12s3.6 7 10 7a11 11 0 0 0 5.8-1.8"/>
  </svg>`;

  function initializePasswordControls() {
    document.querySelectorAll('input[type="password"]').forEach(input => {
      if (input.dataset.sifaPasswordReady === "true") return;

      input.dataset.sifaPasswordReady = "true";

      const wrapper = document.createElement("span");
      wrapper.className = "sifa-password-wrapper";

      input.parentNode.insertBefore(wrapper, input);
      wrapper.appendChild(input);

      const button = document.createElement("button");
      button.type = "button";
      button.className = "sifa-password-toggle";
      button.innerHTML = eye;

      function setVisibility(visible) {
        input.type = visible ? "text" : "password";
        button.innerHTML = visible ? eyeOff : eye;
        button.setAttribute(
          "aria-label",
          visible ? "Hide password" : "Show password"
        );
        button.title = visible ? "Hide password" : "Show password";
      }

      setVisibility(false);

      button.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        setVisibility(input.type === "password");
      });

      input.form?.addEventListener("submit", function () {
        setVisibility(false);
      }, true);

      input.form?.addEventListener("reset", function () {
        setVisibility(false);
      });

      document.addEventListener("visibilitychange", function () {
        if (document.hidden) setVisibility(false);
      });

      wrapper.appendChild(button);
    });
  }

  function startPasswordControls() {
    initializePasswordControls();

    const observer = new MutationObserver(initializePasswordControls);

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startPasswordControls);
  } else {
    startPasswordControls();
  }
})();

/* SIFA shared loading feedback: presentation only. */
window.SIFASetBusy = function (element, busy) {
  if (!element) return;
  if (busy) element.setAttribute('data-sifa-busy', 'true');
  else element.removeAttribute('data-sifa-busy');
};
window.SIFASectionLoading = async function (host, label, task) {
  if (!host) return task();
  const indicator = document.createElement('p');
  indicator.className = 'sifa-operation-status';
  indicator.setAttribute('role', 'status');
  indicator.textContent = label;
  window.SIFASetBusy(indicator, true);
  host.before(indicator);
  try { return await task(); }
  finally { indicator.remove(); }
};

// SIFA private staff avatar: no public URL and no student application photo.
window.SIFAClearStaffPhoto = function(host) {
  if (!host) return;
  host.dataset.staffPhotoSeq = String(Number(host.dataset.staffPhotoSeq || 0) + 1);
  const old = host.querySelector('img[data-staff-photo]');
  if (old) { URL.revokeObjectURL(old.src); old.remove(); }
};
window.SIFAStaffPhoto = async function (client, userId, host) {
  if (!host || !userId) return false;
  window.SIFAClearStaffPhoto(host);
  const seq = host.dataset.staffPhotoSeq;
  try {
    const bucket = client.storage.from('sifa-staff-photos');
    // A successful empty list is normal for staff who have not uploaded a photo.
    const {data: files, error: listError} = await bucket.list(userId, {limit:10, search:'avatar.jpg'});
    if (listError || !files?.some(f => f.name === 'avatar.jpg') || host.dataset.staffPhotoSeq !== seq) return false;
    const {data, error} = await bucket.download(userId + '/avatar.jpg');
    if (error || !data || data.size > 2097152 || !/^image\/jpeg(?:$|;)/i.test(data.type)) return false;
    const {data: current} = await client.auth.getSession();
    if (current.session?.user.id !== userId || host.dataset.staffPhotoSeq !== seq) return false;
    const img = document.createElement('img'); img.alt = ''; img.dataset.staffPhoto = 'true';
    const url = URL.createObjectURL(data); img.src = url;
    img.addEventListener('load', () => URL.revokeObjectURL(url), {once:true});
    img.addEventListener('error', () => { URL.revokeObjectURL(url); img.remove(); }, {once:true});
    host.append(img); return true;
  } catch (_) { return false; }
};

// Show a SIFA contact dialog before handing ordinary phone numbers to the device.
(function initializeSifaPhoneDialog() {
  const phonePattern = /^\+?[0-9][0-9().\s-]*$/;
  let dialog;

  function getPhoneLink(target) {
    const anchor = target instanceof Element ? target.closest('a[href]') : null;
    if (!anchor) return null;
    const href = anchor.getAttribute('href') || '';
    if (!/^tel:/i.test(href)) return null;

    let number;
    try { number = decodeURIComponent(href.slice(4)).trim(); }
    catch (_) { return null; }
    if (!phonePattern.test(number)) return null;

    const digits = number.replace(/\D/g, '');
    const digitsPattern = digits.split('').join('[\\s().-]*');
    const visibleNumber = anchor.textContent.trim().match(new RegExp('\\+?\\s*' + digitsPattern));
    const formattedNumber = {
      '905372746944': '+90 537 274 6944',
      '250782817643': '+250 782 817 643',
      '250796965639': '+250 796 965 639'
    }[digits];
    return {href, number:visibleNumber?.[0]?.trim() || formattedNumber || number};
  }

  function createDialog() {
    const element = document.createElement('dialog');
    element.className = 'sifa-phone-dialog';
    element.setAttribute('aria-labelledby', 'sifaPhoneTitle');
    element.innerHTML = `
      <div class="sifa-phone-dialog-content">
        <div class="sifa-phone-dialog-heading">
          <div><span class="sifa-phone-dialog-kicker">SIFA Global Institute</span><h2 id="sifaPhoneTitle">Contact SIFA</h2></div>
          <button type="button" class="sifa-phone-dialog-close" aria-label="Close contact dialog">&times;</button>
        </div>
        <p class="sifa-phone-dialog-hint">Choose how to use this number.</p>
        <p class="sifa-phone-dialog-number" dir="ltr"></p>
        <div class="sifa-phone-dialog-actions">
          <button type="button" class="sifa-phone-copy">Copy number</button>
          <button type="button" class="sifa-phone-call">Call</button>
        </div>
        <p class="sifa-phone-dialog-status" role="status" aria-live="polite"></p>
      </div>`;
    document.body.append(element);

    const number = element.querySelector('.sifa-phone-dialog-number');
    const status = element.querySelector('.sifa-phone-dialog-status');
    element.querySelector('.sifa-phone-dialog-close').addEventListener('click', () => element.close());
    element.querySelector('.sifa-phone-copy').addEventListener('click', async () => {
      let copied = false;
      if (navigator.clipboard && window.isSecureContext) {
        try {
          await navigator.clipboard.writeText(number.textContent);
          copied = true;
        } catch (_) {}
      }
      if (!copied) {
        const field = document.createElement('textarea');
        field.value = number.textContent;
        field.setAttribute('readonly', '');
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.append(field);
        field.select();
        try { copied = document.execCommand('copy'); }
        catch (_) { copied = false; }
        finally { field.remove(); }
      }
      status.textContent = copied ? 'Number copied.' : 'Copy unavailable. Select the number to copy it.';
    });
    element.querySelector('.sifa-phone-call').addEventListener('click', () => {
      const href = element.dataset.phoneHref;
      element.close();
      window.location.href = href;
    });
    return element;
  }

  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const phone = getPhoneLink(event.target);
    if (!phone) return;

    event.preventDefault();
    if (!dialog) dialog = createDialog();
    dialog.querySelector('.sifa-phone-dialog-number').textContent = phone.number;
    dialog.querySelector('.sifa-phone-dialog-status').textContent = '';
    dialog.dataset.phoneHref = phone.href;
    if (!dialog.open) dialog.showModal();
  });
})();
