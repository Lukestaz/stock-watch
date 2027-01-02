// Records how each scheduled alert check ended, and emails the owner when checks keep failing or stop running.
// Kept in a Durable Object and sent without the mail budget table, because a blocked D1 is the main failure to report.
import {createGmailSmtpTransport} from './account-gmail-smtp.mjs';
const FAILURES=2,REMIND=86400,LATE=2700;
// A new value here sends one more test email after the next deployment.
export const TEST_EMAIL='2027-01';
const object=env=>env.ESTIMATES.get(env.ESTIMATES.idFromName('alerts'));
const call=async(env,body)=>{const r=await object(env).fetch('https://estimates/alerts',body?{method:'POST',body:JSON.stringify(body)}:{});if(!r.ok)throw Error('Alert record unavailable');return r.json();};
// Runs inside the Durable Object. emailedAt is set only after Gmail accepts the message, so a failed send is tried again.
// The body is read first: both timers can fire in the same minute, and nothing may come between reading and saving.
export async function alertRecord(storage,request){
 const body=request.method==='POST'?await request.json():null,last=await storage.get('last')??null;if(!body)return Response.json(last);
 const next={...last,...body};
 if(body.status){next.failures=body.status==='ok'?0:(last?.failures??0)+1;if(body.status==='ok')next.lastOkAt=body.at;}
 await storage.put('last',next);return Response.json(next);
}
// Alert checks run every 15 minutes from 13:00 to 21:45 UTC, Monday to Friday. Three missed in a row is overdue.
export function checksOverdue(lastAt,now){
 const day=new Date(now*1000).getUTCDay(),into=now%86400-13*3600;
 return day>=1&&day<=5&&into>=2400&&into<9*3600&&now-(lastAt??0)>LATE;
}
const when=seconds=>seconds?new Intl.DateTimeFormat('en-NZ',{timeZone:'Pacific/Auckland',dateStyle:'medium',timeStyle:'short'}).format(new Date(seconds*1000))+' (NZ time)':'none recorded';
async function email(env,purpose,subject,text,connect){
 const transport=createGmailSmtpTransport({enabled:true,connect:connect||(await import('cloudflare:sockets')).connect,username:env.GMAIL_USER,appPassword:env.GMAIL_APP_PASSWORD,purpose});
 return (await transport.send({from:env.GMAIL_USER,to:env.ALERT_TO_EMAIL||env.GMAIL_USER,subject:'[Stock Watch] '+subject,text:text+'\n\nStatus: '+env.APP_ORIGIN+'/api/health\n'})).outcome;
}
async function warn(env,now,...message){
 const outcome=await email(env,...message);if(outcome!=='accepted')return 'email-'+outcome;
 await call(env,{emailedAt:now});return 'emailed';
}
const DAILY='You will get at most one warning a day while this continues.';
export async function reportAlertCheck(env,status,{now,connect}={}){
 if(!env.ESTIMATES)return 'unrecorded';
 const record=await call(env,{at:now,status});
 if(record.failures<FAILURES||now-(record.emailedAt??0)<REMIND)return 'recorded';
 return warn(env,now,'alert-problem','Alert checks are failing','Stock Watch could not finish its last '+record.failures+' price alert checks, so alerts may be missed.\n\nLatest check: '+when(now)+', result: '+status+'.\nLast successful check: '+when(record.lastOkAt)+'.\n\nA common cause is the daily Cloudflare database limit, which resets at 00:00 UTC.\n\n'+DAILY,connect);
}
// Called by the fund estimates timer, because a timer that has stopped cannot report itself.
export async function watchAlertChecks(env,{now,connect}={}){
 if(!env.ESTIMATES||env.FRIENDS_SCHEDULE_ENABLED!=='true')return 'disabled';
 const record=await call(env);
 if(checksOverdue(record?.at,now))return now-(record?.emailedAt??0)<REMIND?'overdue':warn(env,now,'alert-stopped','Alert checks have stopped','Stock Watch has not started a price alert check when one was due, so alerts may be missed.\n\nLast check: '+when(record?.at)+'.\nChecks are due every 15 minutes from 13:00 to 21:45 UTC, Monday to Friday.\n\n'+DAILY,connect);
 const test=record?.test;
 // Retried only when Gmail certainly did not take it, so an unclear result never sends a second copy.
 if(test?.id===TEST_EMAIL&&!['not_sent','failed'].includes(test.outcome))return 'on-time';
 await call(env,{test:{id:TEST_EMAIL,at:now,outcome:'started'}});
 const outcome=await email(env,'alert-test','Test of the alert warning email','This is a test. Nothing is wrong and you do not need to do anything.\n\nStock Watch will email this address if its price alert checks keep failing or stop running.',connect);
 await call(env,{test:{id:TEST_EMAIL,at:now,outcome}});return 'test-'+outcome;
}
// For /api/health. Holds no address.
export async function readAlertCheck(env,now){
 if(!env.ESTIMATES)return {};
 const last=await call(env),iso=seconds=>new Date(seconds*1000).toISOString();
 return {...(last?.at?{checksWorking:last.status==='ok'&&!checksOverdue(last.at,now),lastCheck:{at:iso(last.at),status:last.status,failures:last.failures}}:{}),
  ...(last?.test?{warningEmailTest:{at:iso(last.test.at),outcome:last.test.outcome}}:{})};
}
