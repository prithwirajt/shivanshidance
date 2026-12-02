(() => {
'use strict';
const m=location.hash.slice(1).match(/^([a-f0-9-]{36}\.\d{13}\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43})\/(approve|hide)$/i);
if(!m) return;
history.replaceState(null,'',location.pathname);
const url=SITE_CONFIG.rsvpAppsScriptUrl;
if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)) return;
const btn=document.getElementById('confirm'), out=document.getElementById('result'), approve=m[2]==='approve';
document.getElementById('title').textContent=approve?'Publish this blessing?':'Keep this blessing off the wall?';
document.getElementById('explanation').textContent=approve?'This publishes the guest’s name and the blessing shown in your email.':'The blessing shown in your email will stay off the public wall.';
btn.hidden=false; btn.textContent=approve?'Confirm publication':'Confirm: keep off the wall';
btn.onclick=async () => {
 if(btn.disabled) return;
 btn.disabled=true; out.textContent='Saving your decision…';
 try {
   const r=await fetch(url,{method:'POST',mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({api:'sia-rsvp-v1',action:'email-review',token:m[1],decision:m[2]})});
   const j=await r.json();
   if(j.api!=='sia-rsvp-v1') throw Error();
   if(j.ok && j.status===(approve?'approved':'hidden')) out.textContent=approve?'Approved. The blessing will appear when the website finishes updating.':'Done. This blessing will stay off the wall.';
   else if(j.code==='ALREADY_REVIEWED') out.textContent='This blessing was already reviewed. No decision was changed.';
   else if(j.code==='INVALID_LINK') out.textContent='This link has expired or no longer applies. Use the organizer review in Apps Script.';
   else throw Error();
   btn.hidden=true;
 } catch {out.textContent='Could not confirm the result. You can safely retry the same decision.'; btn.disabled=false;}
};
})();