import './navigation.js';
import {accountSession} from './account-session.mjs';
import {mountFriendsEmailSettings} from './account-friends-email.mjs';
const CLIENT_ID='19866673111-hg5958bvoiqoa5crrt0jmalvh1mssfvk.apps.googleusercontent.com';
const APP_ORIGIN='https://stock-watch-app.lukestaz.workers.dev';
if(location.origin===APP_ORIGIN)mount();else accountSession.set('guest');
function mount(){
 const header=document.querySelector('header'),menu=document.querySelector('.dashboard-nav'),pop=document.querySelector('.nav-popover');if(!header||!menu||!pop)return;
 const button=text=>{const b=document.createElement('button');b.type='button';b.textContent=text;return b;};
 const controls=document.createElement('section');controls.className='account-menu-controls';controls.setAttribute('aria-label','Account controls');controls.style.cssText='display:grid;gap:4px;border-bottom:1px solid #52647c;padding-bottom:6px;margin-bottom:4px';
 const accountState=document.createElement('p');accountState.id='account-menu-status';accountState.setAttribute('role','status');accountState.setAttribute('aria-live','polite');accountState.style.cssText='font-size:.8rem;margin:4px 8px;color:#b5c4da';
 const toggle=button('Sign in with Google'),retry=button('Start Google sign-in'),logout=button('Sign out'),recheck=button('Check session'),close=button('Close'),alerts=button('Email alerts');
 toggle.id='account-menu-entry';logout.id='account-menu-logout';toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls','account-panel');alerts.hidden=true;controls.append(accountState,toggle,alerts,logout);pop.prepend(controls);
 const panel=document.createElement('section');panel.id='account-panel';panel.hidden=true;panel.tabIndex=-1;panel.setAttribute('aria-label','Account sign-in');
 const style=document.createElement('style');style.textContent=`#account-panel{margin:12px 0;padding:16px;background:#1d2a3d;border:1px solid #30425a;border-radius:14px}#account-panel [hidden]{display:none}#account-panel h2{font-size:1.1rem;margin:0}#account-panel p{margin:8px 0;line-height:1.5;max-width:68ch}.account-top{display:flex;align-items:center;justify-content:space-between;gap:12px}.account-actions{display:flex;flex-wrap:wrap;gap:8px}.account-google{max-width:100%;overflow:auto}.account-google:not(:empty){min-height:44px;margin:8px 0}.email-alerts{border-top:1px solid #30425a;margin-top:14px;padding-top:14px}.alert-status:empty{display:none}.alert-status{color:#ffcf7b}.alert-setup{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:12px 20px;margin:12px 0}.alert-step{display:flex;flex-wrap:wrap;align-items:end;gap:8px}#account-panel button{padding:7px 12px}.alert-step label{flex:1 1 180px;min-width:0;font-size:.85rem;color:#b5c4da}.alert-step input{display:block;width:100%;min-height:44px;margin-top:4px;font-size:1rem}.alert-step button{white-space:nowrap}.alert-row{display:grid;grid-template-columns:minmax(4rem,8rem) 1fr auto;align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid #30425a}.alert-row button{min-width:92px}.alert-state{color:#b5c4da;font-size:.9rem}.alert-state-on{color:#8ae9cc}.alert-state-paused{color:#ffcf7b}.email-alerts>button{margin-top:8px}`;document.head.append(style);
 const top=document.createElement('div'),heading=document.createElement('h2'),actions=document.createElement('div');top.className='account-top';heading.textContent='Account';actions.className='account-actions';
 const status=document.createElement('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const googleButton=document.createElement('div');googleButton.className='account-google';
 const note=document.createElement('p');note.className='muted';note.textContent='Your account list and this device’s guest list are kept separate.';
 retry.hidden=logout.hidden=true;top.append(heading,close);actions.append(retry,recheck);panel.append(top,status,googleButton,actions,note);header.after(panel);
 let available=false,signedIn=false,busy=false,sdkPromise,generation=0,channel,alertsUi;try{channel=new BroadcastChannel('stock-watch-session');}catch{}
 const message=text=>{status.textContent=text;};
 const clearGoogle=()=>{generation++;googleButton.replaceChildren();};
 function renderSession(value){
  if(value==='signed-in')signedIn=true;else if(value==='guest')signedIn=false;
  accountState.textContent=value==='signed-in'?'Signed in':value==='guest'?'Guest · this device':value==='checking'?'Checking account…':'Session unavailable';
  toggle.textContent=signedIn?'Account':'Sign in with Google';logout.hidden=!signedIn;retry.hidden=value!=='guest'||!available;recheck.hidden=available&&(value==='guest'||value==='signed-in');note.hidden=signedIn;
 }
 accountSession.subscribe(renderSession);
 function session(value){renderSession(value?'signed-in':'guest');accountSession.set(value?'signed-in':'guest');}
 function openPanel(){menu.open=false;panel.hidden=false;toggle.setAttribute('aria-expanded','true');panel.focus();}
 function openAlerts(){void toggle.onclick();panel.scrollIntoView({block:'start'});}
 alerts.onclick=openAlerts;window.addEventListener('stockwatch:open-alerts',openAlerts);window.addEventListener('stockwatch:watchlist-revision',e=>alertsUi?.watchlistRevision(e.detail));
 function closePanel(){panel.hidden=true;toggle.setAttribute('aria-expanded','false');menu.querySelector(':scope > summary')?.focus();}
 close.onclick=closePanel;panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closePanel();}});
 const api=(path,body)=>fetch('/api/v1/'+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:body===undefined?{Accept:'application/json'}:{'Content-Type':'application/json',Accept:'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});
 function loadGoogle(){
  if(window.google?.accounts?.id)return Promise.resolve(window.google.accounts.id);if(sdkPromise)return sdkPromise;
  sdkPromise=new Promise((resolve,reject)=>{const script=document.createElement('script'),timer=setTimeout(fail,15000);function fail(){clearTimeout(timer);script.remove();reject(Error('Google unavailable'));}script.src='https://accounts.google.com/gsi/client';script.async=true;script.referrerPolicy='strict-origin-when-cross-origin';script.onerror=fail;script.onload=()=>{clearTimeout(timer);if(window.google?.accounts?.id)resolve(window.google.accounts.id);else fail();};document.head.append(script);}).catch(error=>{sdkPromise=undefined;throw error;});return sdkPromise;
 }
 function hideAlerts(){alertsUi?.destroy();alertsUi=null;alerts.hidden=true;delete document.body.dataset.emailAlerts;}
 async function checkSession(){
  if(busy)return;busy=true;
  try{
   const health=await fetch('/api/health',{cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(15000)});if(!health.ok)throw Error();const h=await health.json();
   if(h.friendsAlerts?.verificationReady===true){
    if(!alertsUi)alertsUi=mountFriendsEmailSettings({root:panel,session:accountSession,enrollmentAvailable:h.friendsAlerts.enrollmentAvailable===true,saved:()=>window.dispatchEvent(new Event('stockwatch:alerts-changed'))});
    else alertsUi.setEnrollmentAvailable(h.friendsAlerts.enrollmentAvailable===true);
   alerts.hidden=false;document.body.dataset.emailAlerts='true';
   }else hideAlerts();
   available=h.ok===true&&h.mode==='account-preview'&&h.database?.bound===true&&h.database?.ready===true;
   if(!available){if(accountSession.hasUnsaved()){message('Account service unavailable. Unsaved edits kept in this tab.');return;}session(false);message('Accounts are disabled. Guest changes stay on this device.');return;}
   const r=await api('watchlist');
   if(r.ok){session(true);message('Signed in. Your watchlist saves to your account.');}
   else if(r.status===401){
    if(accountSession.hasUnsaved()){message('Session expired. Copy or discard unsaved edits before changing session.');return;}
    clearGoogle();session(false);message('Sign in with Google. Your guest list will not be uploaded.');
   }else throw Error();
  }catch{hideAlerts();available=false;retry.hidden=true;recheck.hidden=false;if(!accountSession.hasUnsaved())accountSession.set('unavailable');message('Session check failed. Unsaved edits, if any, remain in this tab. Retry Check session.');}
  finally{busy=false;}
 }
 async function begin(){
  if(!available||signedIn||busy)return;busy=true;retry.disabled=true;clearGoogle();const attempt=generation;message('Preparing Google sign-in…');
  try{const r=await api('auth/start',{});if(!r.ok)throw Error();const data=await r.json();if(typeof data.nonce!=='string'||!/^[a-f0-9]{64}$/.test(data.nonce))throw Error();const id=await loadGoogle();if(attempt!==generation)return;
   id.initialize({client_id:CLIENT_ID,nonce:data.nonce,auto_select:false,ux_mode:'popup',context:'signin',callback:async result=>{
    if(attempt!==generation||busy||signedIn)return;if(typeof result?.credential!=='string'||!result.credential){clearGoogle();message('Google sign-in did not complete. Start again.');return;}if(!accountSession.canChange())return;
    busy=true;retry.disabled=true;clearGoogle();accountSession.set('checking');message('Completing sign-in…');
    try{const completed=await api('auth/complete',{idToken:result.credential});if(!completed.ok||(await completed.json()).ok!==true)throw Error();session(true);message('Signed in. Loading your account watchlist.');channel?.postMessage('changed');}
    catch{accountSession.set('unavailable');message('Could not confirm sign-in. Retry Check session. Guest saved data is unchanged.');}
    finally{busy=false;retry.disabled=false;}
   }});id.renderButton(googleButton,{type:'standard',theme:'outline',size:'large',text:'signin_with',width:240});message('Use the Google button below.');retry.textContent='Restart Google sign-in';
  }catch{clearGoogle();message('Sign-in unavailable. Try again later.');}finally{busy=false;retry.disabled=false;}
 }
 toggle.onclick=async()=>{openPanel();if(!available)await checkSession();if(available&&!signedIn&&!googleButton.childElementCount)void begin();};
 retry.onclick=()=>void begin();recheck.onclick=()=>void checkSession();
 logout.onclick=async()=>{if(busy||!accountSession.canChange())return;openPanel();busy=true;logout.disabled=true;accountSession.set('checking');
  try{const r=await api('auth/logout',{});if(!r.ok||(await r.json()).ok!==true)throw Error();clearGoogle();session(false);window.google?.accounts?.id?.disableAutoSelect();message('Signed out. Showing this device’s guest list.');channel?.postMessage('changed');}
  catch{accountSession.set('unavailable');message('Could not confirm sign-out. Check session or retry sign-out.');}finally{busy=false;logout.disabled=false;}
 };
 if(channel)channel.onmessage=e=>{if(e.data!=='changed'||busy)return;if(accountSession.hasUnsaved()){message('Session changed in another tab. Unsaved edits kept here; copy them before reloading or changing session.');return;}accountSession.set('checking');void checkSession();};
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void checkSession();});message('Checking account availability…');void checkSession();
}
