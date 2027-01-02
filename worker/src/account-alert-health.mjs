// Records how each scheduled alert check ended, and emails the owner when checks keep failing.
// Kept in a Durable Object and sent without the mail budget table, because a blocked D1 is the main failure to report.
import {createGmailSmtpTransport} from './account-gmail-smtp.mjs';
const FAILURES=2,REMIND=86400;
const object=env=>env.ESTIMATES.get(env.ESTIMATES.idFromName('alerts'));
const call=async(env,body)=>{const r=await object(env).fetch('https://estimates/alerts',body?{method:'POST',body:JSON.stringify(body)}:{});if(!r.ok)throw Error('Alert record unavailable');return r.json();};
// Runs inside the Durable Object. emailedAt is set only after Gmail accepts the message, so a failed send is tried again.
export async function alertRecord(storage,request){
 const last=await storage.get('last')??null;if(request.method!=='POST')return Response.json(last);
 const body=await request.json();
 const next=body.emailedAt?{...last,emailedAt:body.emailedAt}
  :{at:body.at,status:body.status,failures:body.status==='ok'?0:(last?.failures??0)+1,lastOkAt:body.status==='ok'?body.at:last?.lastOkAt??null,emailedAt:last?.emailedAt??0};
 await storage.put('last',next);return Response.json(next);
}
const when=seconds=>new Intl.DateTimeFormat('en-NZ',{timeZone:'Pacific/Auckland',dateStyle:'medium',timeStyle:'short'}).format(new Date(seconds*1000));
export async function reportAlertCheck(env,status,{now,connect}={}){
 if(!env.ESTIMATES)return 'unrecorded';
 const record=await call(env,{at:now,status});
 if(record.failures<FAILURES||now-record.emailedAt<REMIND)return 'recorded';
 const transport=createGmailSmtpTransport({enabled:true,connect:connect||(await import('cloudflare:sockets')).connect,username:env.GMAIL_USER,appPassword:env.GMAIL_APP_PASSWORD,purpose:'alert-problem'});
 const sent=await transport.send({from:env.GMAIL_USER,to:env.ALERT_TO_EMAIL||env.GMAIL_USER,subject:'[Stock Watch] Alert checks are failing',
  text:'Stock Watch could not finish its last '+record.failures+' price alert checks, so alerts may be missed.\n\nLatest check: '+when(now)+' (NZ time), result: '+status+'.\nLast successful check: '+(record.lastOkAt?when(record.lastOkAt):'none recorded')+'.\n\nA common cause is the daily Cloudflare database limit, which resets at 00:00 UTC.\nStatus: '+env.APP_ORIGIN+'/api/health\n\nYou will get at most one of these a day while checks keep failing.\n'});
 if(sent.outcome!=='accepted')return 'email-'+sent.outcome;
 await call(env,{emailedAt:now});return 'emailed';
}
export async function readAlertCheck(env){
 if(!env.ESTIMATES)return null;
 const last=await call(env);return last?{at:new Date(last.at*1000).toISOString(),status:last.status,failures:last.failures}:null;
}
