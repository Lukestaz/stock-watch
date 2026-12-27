import {createVerificationClient} from './account-alert-settings.mjs';
const path='/api/v1/alert-consent/email';
const rev=v=>Number.isSafeInteger(v)&&v>=0;
const pausedOthers=(state,symbol)=>state?.destination?.enabled!==true&&state?.stocks.some(x=>x.emailEnabled&&x.symbol!==symbol);
export function createEmailConsentClient({fetcher=globalThis.fetch}={}){
 let state=null,generation=0,active=null;
 const reset=()=>{generation++;active?.abort();active=null;state=null;};
 const view=()=>state?{revision:state.revision,destination:state.destination?{...state.destination}:null,stocks:state.stocks.map(x=>({...x}))}:null;
 async function run(method,body){
  active?.abort();const version=++generation,controller=new AbortController();active=controller;
  const timer=setTimeout(()=>controller.abort(),15000);
  try{
   const response=await fetcher(path,{method,credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal,headers:{Accept:'application/json',...(method==='PUT'?{'Content-Type':'application/json','X-Watchlist-Account':state.account}:{})},...(body?{body:JSON.stringify(body)}:{})});
   if(!response.ok){
    const failure=response.status===409?await response.json().catch(()=>null):null;
    if(version!==generation)return {kind:'stale'};
    if(method==='PUT'&&failure?.code==='capacity-full')return {kind:'capacity-full'};
    if([401,409].includes(response.status))state=null;return {kind:response.status===401?'signed-out':response.status===409?'conflict':response.status===429?'rate-limited':'unavailable'};}
   const data=await response.json();if(version!==generation)return {kind:'stale'};
   if(method==='GET'){
    const account=response.headers.get('X-Watchlist-Account');
    if(!account||account.length>256||!rev(data.revision)||!Array.isArray(data.stocks)||data.stocks.length>100||data.stocks.some(x=>typeof x.symbol!=='string'||!/^[A-Z0-9][A-Z0-9.\-]{0,14}$/.test(x.symbol)||!rev(x.targetRevision)||typeof x.emailEnabled!=='boolean')||(data.destination!==null&&(!data.destination||!rev(data.destination.revision)||typeof data.destination.verified!=='boolean'||typeof data.destination.enabled!=='boolean')))throw Error();
    state={...data,account};return {kind:'loaded'};
   }
   if(!state||data.revision!==state.revision+1||data.enabled!==body.enabled)throw Error();
   const stocks=state.stocks.map(x=>x.symbol===body.symbol?{...x,emailEnabled:body.enabled}:x);
   state={...state,revision:data.revision,stocks,destination:state.destination?{...state.destination,enabled:body.enabled?true:stocks.some(x=>x.emailEnabled)?state.destination.enabled:false}:null};
   return {kind:'saved'};
  }catch{return {kind:version!==generation?'stale':'unavailable'};}
  finally{clearTimeout(timer);if(version===generation)active=null;}
 }
 return {view,reset,load:()=>{state=null;return run('GET');},save:(symbol,enabled)=>{
  const stock=state?.stocks.find(x=>x.symbol===symbol);
  if(!stock||typeof enabled!=='boolean'||(enabled&&state.destination?.verified!==true))return Promise.resolve({kind:'unavailable'});
  if(enabled&&pausedOthers(state,symbol))return Promise.resolve({kind:'paused-selection'});
  return run('PUT',{symbol,enabled,expectedWatchlistRevision:state.revision,expectedTargetRevision:stock.targetRevision,expectedDestinationRevision:state.destination?.revision??null});
 }};
}
export function mountFriendsEmailSettings({root,session,enrollmentAvailable=false,fetcher=globalThis.fetch,saved=()=>{}}={}){
 const doc=root.ownerDocument,consent=createEmailConsentClient({fetcher}),verification=createVerificationClient({fetcher});
 const make=(tag,text)=>{const n=doc.createElement(tag);if(text)n.textContent=text;return n;};
 const panel=make('section');panel.setAttribute('aria-label','Email stock alerts');
 const title=make('h2','Email stock alerts'),note=make('p','Get an email when a stock reaches its target. Prices are delayed by at least 15 minutes.');
 const email=make('input');email.type='email';email.maxLength=254;email.autocomplete='email';
 const emailLabel=make('label','Email address ');emailLabel.append(email);
 const token=make('input');token.type='text';token.maxLength=64;token.autocomplete='one-time-code';
 const tokenLabel=make('label','Verification code ');tokenLabel.append(token);
 const button=text=>{const b=make('button',text);b.type='button';return b;};
 const send=button('Send verification code'),verify=button('Verify email'),refresh=button('Refresh alert settings'),status=make('p'),list=make('div');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const setup=make('div'),emailStep=make('div'),codeStep=make('div'),change=button('Use a different email');panel.className='email-alerts';setup.className='alert-setup';emailStep.className=codeStep.className='alert-step';status.className='alert-status';
 emailStep.append(emailLabel,send);codeStep.append(tokenLabel,verify);setup.append(emailStep,codeStep);panel.append(title,note,setup,status,list,change,refresh);root.append(panel);let changing=false;
 email.onkeydown=e=>{if(e.key==='Enter'&&!send.disabled){e.preventDefault();send.onclick();}};token.onkeydown=e=>{if(e.key==='Enter'&&!verify.disabled){e.preventDefault();verify.onclick();}};
 change.onclick=()=>{changing=!changing;render();if(changing)email.focus?.();};
 let signedIn=false,busy=false,version=0,canEnroll=enrollmentAvailable===true;
 const messages={loaded:'',saved:'Saved. A new alert starts from the next price update.',sent:'Check your inbox for the latest verification code.',verified:'Email verified. Now turn on the stocks you want.',conflict:'Your list or settings changed. Refresh alert settings and try again.','account-changed':'Account changed. Check account sign-in before continuing.','paused-selection':'Turn off the other paused stock selections before enabling or resuming this stock.','capacity-full':'Email alerts are at capacity right now, so this stock was not turned on. Your settings are unchanged; try again later.','signed-out':'Session expired. Check account sign-in.','rate-limited':'Too many requests. Wait before trying again.',invalid:'Check your email address or verification code.',unavailable:'That did not go through. If you asked for a code, check your inbox before asking again.','load-failed':'Could not load your alert settings. Nothing was changed. Try again shortly.'};
 const unsaved=()=>typeof session.hasUnsaved==='function'&&session.hasUnsaved();
 function render(){
  for(const n of [email,token,send,verify,refresh,change])n.disabled=!signedIn||busy;
  const state=signedIn?consent.view():null;setup.hidden=!state||(state.destination?.verified===true&&!changing);change.hidden=state?.destination?.verified!==true;change.textContent=changing?'Keep current email':'Use a different email';refresh.hidden=!signedIn||!!state;
  list.replaceChildren();if(!state)return;
  const verified=state.destination?.verified===true;if(changing)list.append(make('p','Sending a code to a new email pauses your alerts until you verify it and turn them back on.'));if(!verified)list.append(make('p','Verify your email first, then turn on the stocks you want.'));if(!state.stocks.length)list.append(make('p','Add a stock to your watchlist to set up an alert.'));
  if(!canEnroll)list.append(make('p','New alert enrolment is paused. Existing alerts can still be turned off.'));
  const selected=state.stocks.filter(x=>x.emailEnabled);
  if(state.destination?.enabled!==true&&selected.length>1)list.append(make('p','Multiple stock selections are paused. Turn off the paused selections, then explicitly turn on each stock you want.'));
  if(verified&&state.destination.enabled!==true&&selected.length===1){
   const resume=button('Resume selected alerts');resume.disabled=busy||unsaved()||!canEnroll;
   resume.onclick=()=>{if(unsaved()){status.textContent='Save or discard pending watchlist edits first.';return;}void act(()=>consent.save(selected[0].symbol,true));};list.append(resume);
  }
  for(const stock of state.stocks){
   const label=stock.emailEnabled?(verified&&state.destination?.enabled===true?'On':'Paused'):'Off',row=make('div'),mark=make('span',label),toggle=button(stock.emailEnabled?'Turn off':'Turn on');row.className='alert-row';mark.className='alert-state alert-state-'+label.toLowerCase();toggle.setAttribute('aria-label',toggle.textContent+' email alert for '+stock.symbol);row.append(make('strong',stock.symbol),mark);
   toggle.disabled=busy||(!stock.emailEnabled&&(!verified||!canEnroll||pausedOthers(state,stock.symbol)));
   toggle.onclick=()=>{if(unsaved()){status.textContent='Save or discard pending watchlist edits first.';return;}void act(()=>consent.save(stock.symbol,!stock.emailEnabled));};row.append(toggle);list.append(row);
  }
  if(selected.length)list.append(make('p','Targets are locked while any alert is on.'));
 }
 async function act(action){
  if(!signedIn||busy)return;busy=true;const attempt=version;render();status.textContent='Working…';
  const result=await action(attempt);if(attempt!==version||result.kind==='stale')return;
  busy=false;status.textContent=messages[result.kind]??messages.unavailable;
  if(result.kind==='signed-out'||result.kind==='account-changed'){version++;signedIn=false;consent.reset();verification.reset();email.value=token.value='';}
  if(result.kind==='verified')changing=false;
  render();if(result.kind==='saved')saved();
 }
 send.onclick=()=>void act(async attempt=>{const r=await verification.register(email.value);if(attempt!==version)return {kind:'stale'};if(r.kind==='signed-out'||r.kind==='account-changed')return r;const loaded=await consent.load();return loaded.kind==='loaded'?r:loaded;});
 verify.onclick=()=>void act(async attempt=>{const r=await verification.verify(token.value);if(attempt!==version)return {kind:'stale'};if(r.kind!=='verified')return r;token.value='';const loaded=await consent.load();return loaded.kind==='loaded'?{kind:'verified'}:loaded;});
 const load=async()=>{const r=await consent.load();return r.kind==='unavailable'?{kind:'load-failed'}:r;};
 refresh.onclick=()=>void act(load);
 const unsubscribe=session.subscribe(value=>{version++;consent.reset();verification.reset();email.value=token.value='';busy=changing=false;signedIn=value==='signed-in';status.textContent=signedIn?'Loading alert settings…':'Sign in to manage email alerts.';render();if(signedIn)void act(load);});
 return {watchlistRevision(value){const known=consent.view();if(known&&known.revision!==value)void act(()=>consent.load());},setEnrollmentAvailable(value){canEnroll=value===true;render();},destroy(){version++;consent.reset();verification.reset();unsubscribe();panel.remove();}};
}
