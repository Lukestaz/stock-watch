import test from 'node:test';
import assert from 'node:assert/strict';
import {ESTIMATES_CRON,EstimatesRunner} from '../src/simplicity-estimates-run.mjs';
import {checksOverdue,readAlertCheck,reportAlertCheck,watchAlertChecks} from '../src/account-alert-health.mjs';
import {createAccountWorker} from '../src/account-runtime.mjs';
const origin='https://app.example.invalid';
function fixture({reject=false}={}){
 const objects=new Map(),messages=[],recipients=[],state={reject};
 const ESTIMATES={idFromName:name=>name,get:name=>{
  if(!objects.has(name)){const kept=new Map();objects.set(name,new EstimatesRunner({storage:{get:async k=>kept.get(k),put:async(k,v)=>{kept.set(k,structuredClone(v));}}},{}));}
  return {fetch:(url,init)=>objects.get(name).fetch(new Request(url,init))};
 }};
 const connect=()=>{
  let c;const respond=text=>c.enqueue(new TextEncoder().encode(text+'\r\n'));
  const readable=new ReadableStream({start(x){c=x;respond('220 ready');}});
  const writable=new WritableStream({write(bytes){const text=new TextDecoder().decode(bytes);
   if(text.startsWith('EHLO'))respond('250 AUTH PLAIN');else if(text.startsWith('AUTH'))respond('235 ok');
   else if(text.startsWith('RCPT')){recipients.push(text.trim());respond('250 ok');}else if(text.startsWith('MAIL'))respond('250 ok');
   else if(text==='DATA\r\n')respond('354 go');else{messages.push(Buffer.from(text.split('\r\n\r\n')[1].split('\r\n.\r\n')[0].replaceAll('\r\n',''),'base64').toString());respond(state.reject?'550 no':'250 ok');}
  }});
  return {readable,writable,opened:Promise.resolve(),closed:Promise.resolve(),close(){}};
 };
 const env={ESTIMATES,APP_ORIGIN:origin,GMAIL_USER:'sender@example.invalid',GMAIL_APP_PASSWORD:'abcdefghijklmnop',ALERT_TO_EMAIL:'owner@example.invalid'};
 return {env,messages,recipients,state,report:(status,now)=>reportAlertCheck(env,status,{now,connect}),watch:now=>watchAlertChecks({...env,FRIENDS_SCHEDULE_ENABLED:'true'},{now,connect})};
}
test('the owner is emailed after two failed checks, at most once a day, and never while checks pass',async()=>{
 const f=fixture(),t=1800000000;
 assert.equal(await f.report('ok',t),'recorded');assert.equal(await f.report('partial',t+900),'recorded');assert.equal(f.messages.length,0);
 assert.equal(await f.report('unavailable',t+1800),'emailed');assert.equal(await f.report('partial',t+2700),'recorded');assert.equal(f.messages.length,1);
 assert.deepEqual(f.recipients,['RCPT TO:<owner@example.invalid>']);assert.match(f.messages[0],/last 2 price alert checks/);
 assert.deepEqual(await readAlertCheck(f.env,t+2700),{checksWorking:false,lastCheck:{at:new Date((t+2700)*1000).toISOString(),status:'partial',failures:3}});
 assert.equal(await f.report('partial',t+1800+86400),'emailed');assert.equal(await f.report('ok',t+90000),'recorded');assert.equal((await readAlertCheck(f.env,t+90000)).lastCheck.failures,0);
});
test('an email Gmail refuses is tried again at the next check',async()=>{
 const f=fixture({reject:true});await f.report('partial',1800000000);assert.equal(await f.report('partial',1800000900),'email-failed');f.state.reject=false;assert.equal(await f.report('partial',1800001800),'emailed');
});
test('health shows failing checks, and a database outage at start-up is reported and recovers',async()=>{
 const f=fixture(),env={...f.env,ACCOUNTS_ENABLED:'true',FRIENDS_ALERTS_ENABLED:'true',FRIENDS_SCHEDULE_ENABLED:'true'};let up=false;
 const worker=createAccountWorker({clock:()=>1800000000,compose:()=>({fetch:async()=>Response.json({ok:true})}),
  friendsLoader:async()=>({createFriendsRuntime:async()=>({ready:up,enrollmentEnabled:up,scheduledConfigured:up,scheduled:async()=>({status:'ok'})})})});
 const health=async()=>(await (await worker.fetch(new Request(origin+'/api/health'),env)).json()).friendsAlerts;
 assert.equal('checksWorking' in await health(),false);
 assert.equal((await worker.scheduled({},env,{})).status,'unavailable');assert.equal((await health()).checksWorking,false);
 up=true;assert.equal((await worker.scheduled({},env,{})).status,'ok');const after=await health();assert.equal(after.checksWorking,true);assert.equal(after.verificationReady,true);assert.equal(JSON.stringify(after).includes('@'),false);
});
test('a failing record never changes the check result',async()=>{
 const worker=createAccountWorker({reportCheck:async()=>{throw Error('down');},friendsLoader:async()=>({createFriendsRuntime:async()=>({ready:true,scheduled:async()=>({status:'ok'})})})});
 assert.equal((await worker.scheduled({},{ACCOUNTS_ENABLED:'true',FRIENDS_ALERTS_ENABLED:'true',FRIENDS_SCHEDULE_ENABLED:'true'},{})).status,'ok');
});

const utc=(day,hour,minute=0)=>Date.UTC(2027,0,day,hour,minute)/1000; // 4 January 2027 is a Monday
test('a check is overdue only during alert hours on weekdays',()=>{
 const friday=utc(1,21,45);
 for(const now of [utc(2,15,40),utc(3,15,40),utc(4,11,40),utc(4,13,0),utc(4,13,39),utc(4,23,40)])assert.equal(checksOverdue(friday,now),false);
 for(const now of [utc(4,13,40),utc(4,21,40)])assert.equal(checksOverdue(friday,now),true);
 assert.equal(checksOverdue(utc(4,13,0),utc(4,13,40)),false);assert.equal(checksOverdue(utc(4,14,30),utc(4,15,40)),true);assert.equal(checksOverdue(undefined,utc(4,13,40)),true);
});
test('the owner is emailed once a day when checks stop, and health shows it',async()=>{
 const f=fixture(),day=utc(4,13,0);await f.report('ok',day);assert.equal((await readAlertCheck(f.env,day+60)).checksWorking,true);
 assert.equal(await f.watch(utc(4,15,40)),'emailed');assert.equal(await f.watch(utc(4,17,40)),'overdue');assert.equal(f.messages.length,1);
 assert.match(f.messages[0],/has not started a price alert check/);assert.deepEqual(f.recipients,['RCPT TO:<owner@example.invalid>']);
 assert.equal((await readAlertCheck(f.env,utc(4,15,40))).checksWorking,false);assert.equal(await f.watch(utc(5,15,40)),'emailed');
});
test('the test email is sent once, retried only if refused, and survives later checks',async()=>{
 const f=fixture({reject:true}),t=utc(2,11,40);
 assert.equal(await f.watch(t),'test-failed');f.state.reject=false;assert.equal(await f.watch(t+7200),'test-accepted');
 assert.match(f.messages.at(-1),/This is a test/);await f.report('ok',utc(4,13,0));assert.equal(await f.watch(utc(4,13,40)),'on-time');assert.equal(f.messages.length,2);
 const health=await readAlertCheck(f.env,utc(4,13,40));assert.equal(health.warningEmailTest.outcome,'accepted');assert.equal(health.checksWorking,true);assert.equal(JSON.stringify(health).includes('@'),false);
});
test('a test email with an unclear result is never repeated',async()=>{
 const f=fixture(),env={...f.env,FRIENDS_SCHEDULE_ENABLED:'true'},t=utc(2,11,40);
 await f.env.ESTIMATES.get('alerts').fetch('https://estimates/alerts',{method:'POST',body:JSON.stringify({test:{id:'2027-01',at:t,outcome:'outcome_unknown'}})});
 assert.equal(await watchAlertChecks(env,{now:t+7200,connect:()=>{throw Error('no send expected');}}),'on-time');
 assert.equal(await watchAlertChecks({...env,FRIENDS_SCHEDULE_ENABLED:'false'},{now:utc(4,15,40)}),'disabled');
});
test('the estimates timer watches the alert timer, and neither failure affects the other',async()=>{
 let watched=0;const env={FRIENDS_SCHEDULE_ENABLED:'true'};
 const ok=createAccountWorker({estimate:async()=>({status:'ok'}),watch:async()=>{watched++;throw Error('down');}});
 assert.equal((await ok.scheduled({cron:ESTIMATES_CRON},env)).status,'ok');
 const bad=createAccountWorker({estimate:async()=>{throw Error('estimates down');},watch:async()=>{await new Promise(r=>setTimeout(r,5));watched++;return 'on-time';}});
 await assert.rejects(bad.scheduled({cron:ESTIMATES_CRON},env),/estimates down/);assert.equal(watched,2);
});
