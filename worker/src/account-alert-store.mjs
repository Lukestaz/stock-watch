// Private consent/event producer; makes no provider calls. Loaded by the production runtime; inert unless the friends flags are on.
const user=value=>typeof value==='string'&&value.length>0&&value.length<=256;
const revision=value=>Number.isSafeInteger(value)&&value>=0&&value<Number.MAX_SAFE_INTEGER;
const timestamp=value=>Number.isSafeInteger(value)&&value>0;
const symbol=value=>typeof value==='string'&&/^[A-Z0-9][A-Z0-9.\-]{0,14}$/.test(value);
export const ACCOUNT_EMAIL_SYMBOL_LIMIT=20;
export function createD1AccountAlertStore(db,{enrollmentEnabled=false,evaluationEnabled=false}={}){
 if(typeof db?.prepare!=='function'||typeof db?.batch!=='function')throw Error('Account alert storage required');
 const stmt=(sql,args)=>db.prepare(sql).bind(...args);
 const batch=async statements=>{const r=await db.batch(statements);if(!Array.isArray(r)||r.length!==statements.length||r.some(x=>x.success!==true||!Array.isArray(x.results)))throw Error('Account alert storage unavailable');return r;};
 const invalidate=now=>stmt(`UPDATE account_alert_deliveries AS q SET status=CASE WHEN observed_at<? THEN 'expired' ELSE 'superseded' END,updated_at=?
  WHERE channel='email' AND status='pending' AND (observed_at<? OR NOT EXISTS (
   SELECT 1 FROM watchlist_entries e JOIN account_alert_monitors m ON m.user_id=e.user_id AND m.symbol=e.symbol
    JOIN alert_destinations d ON d.user_id=e.user_id AND d.channel='email'
    JOIN account_alert_events v ON v.user_id=q.user_id AND v.symbol=q.symbol AND v.target_revision=q.target_revision AND v.kind=q.kind AND v.observed_at=q.observed_at
   WHERE e.user_id=q.user_id AND e.symbol=q.symbol AND e.target_revision=q.target_revision AND e.target_usd=v.target_usd
    AND e.alerts_enabled=1 AND e.email_enabled=1 AND m.target_revision=e.target_revision AND m.consent_revision=q.consent_revision
    AND d.enabled=1 AND d.verified_at IS NOT NULL AND d.revision=q.destination_revision))
  RETURNING user_id`,[now-7200,now,now-7200]);
 return {
  async read(userId){
   if(!user(userId))throw Error('Invalid principal');
   const r=await batch([
    stmt('SELECT revision FROM watchlists WHERE user_id=?',[userId]),
    stmt("SELECT revision,verified_at IS NOT NULL AS verified,enabled FROM alert_destinations WHERE user_id=? AND channel='email'",[userId]),
    stmt('SELECT symbol,target_revision AS targetRevision,email_enabled AS emailEnabled,alerts_enabled AS alertsEnabled FROM watchlist_entries WHERE user_id=? ORDER BY position,symbol',[userId])
   ]);
   if(!r[0].results.length)return null;
   const d=r[1].results[0];return {revision:r[0].results[0].revision,destination:d?{revision:d.revision,verified:d.verified===1,enabled:d.enabled===1}:null,stocks:r[2].results.map(x=>({...x,emailEnabled:x.emailEnabled===1,alertsEnabled:x.alertsEnabled===1}))};
  },
  async setEmailConsent({userId,symbol:stock,expectedWatchlistRevision,expectedTargetRevision,expectedDestinationRevision,enabled,now}={}){
   if(!user(userId)||!symbol(stock)||!revision(expectedWatchlistRevision)||!revision(expectedTargetRevision)||typeof enabled!=='boolean'||!timestamp(now)||(enabled&&(!revision(expectedDestinationRevision)||expectedDestinationRevision<1)))throw Error('Invalid consent input');
   if(enabled&&enrollmentEnabled!==true)throw Error('Alert enrollment unavailable');
   const token=crypto.randomUUID(),value=enabled?1:0;
   const owner='EXISTS (SELECT 1 FROM watchlists w WHERE w.user_id=? AND w.write_token=?)';
   const r=await batch([
    stmt(`UPDATE watchlists SET revision=revision+1,write_token=?,updated_at=? WHERE user_id=? AND revision=?
     AND EXISTS (SELECT 1 FROM watchlist_entries WHERE user_id=? AND symbol=? AND target_revision=?)
     AND (?=0 OR EXISTS (SELECT 1 FROM alert_destinations d WHERE d.user_id=? AND d.channel='email' AND d.revision=? AND d.verified_at IS NOT NULL
      AND (d.enabled=1 OR NOT EXISTS (SELECT 1 FROM watchlist_entries e WHERE e.user_id=d.user_id AND e.symbol<>? AND e.email_enabled=1))))
     AND (?=0 OR EXISTS (SELECT 1 FROM watchlist_entries WHERE symbol=? AND email_enabled=1)
      OR (SELECT count(DISTINCT symbol) FROM watchlist_entries WHERE email_enabled=1)<?)
     RETURNING revision`,[token,now,userId,expectedWatchlistRevision,userId,stock,expectedTargetRevision,value,userId,expectedDestinationRevision??0,stock,value,stock,ACCOUNT_EMAIL_SYMBOL_LIMIT]),
    stmt(`UPDATE watchlist_entries SET email_enabled=?,alerts_enabled=CASE WHEN ?=1 OR whatsapp_enabled=1 THEN 1 ELSE 0 END,updated_at=?
     WHERE user_id=? AND symbol=? AND `+owner,[value,value,now,userId,stock,userId,token]),
    stmt(`UPDATE alert_destinations SET enabled=CASE WHEN ?=1 THEN 1 WHEN NOT EXISTS
     (SELECT 1 FROM watchlist_entries e WHERE e.user_id=? AND e.alerts_enabled=1 AND e.email_enabled=1) THEN 0 ELSE enabled END
     WHERE user_id=? AND channel='email' AND `+owner,[value,userId,userId,userId,token]),
    stmt(`INSERT INTO account_alert_monitors(user_id,symbol,target_revision,consent_revision,enabled_at,last_observed_at)
     SELECT user_id,symbol,target_revision,1,?,? FROM watchlist_entries WHERE user_id=? AND symbol=? AND `+owner+`
     ON CONFLICT(user_id,symbol) DO UPDATE SET target_revision=excluded.target_revision,consent_revision=account_alert_monitors.consent_revision+1,
      enabled_at=excluded.enabled_at,last_observed_at=excluded.last_observed_at,armed_near=1,armed_target=1,evaluation_token=NULL`,[now,now,userId,stock,userId,token]),
    stmt(`UPDATE account_alert_deliveries SET status='cancelled',updated_at=? WHERE user_id=? AND symbol=? AND channel='email' AND status='pending' AND `+owner,[now,userId,stock,userId,token])
   ]);
   return r[0].results.length?{revision:r[0].results[0].revision,enabled}:null;
  },
  async emailConsentRefusal({userId,symbol:stock,expectedWatchlistRevision,expectedTargetRevision,expectedDestinationRevision,enabled}={}){
   if(enabled!==true||!user(userId)||!symbol(stock)||!revision(expectedWatchlistRevision)||!revision(expectedTargetRevision)||!revision(expectedDestinationRevision)||expectedDestinationRevision<1)return 'stale';
   const row=(await batch([stmt(`SELECT
    (SELECT count(*) FROM watchlists WHERE user_id=? AND revision=?) AS watchlist,
    (SELECT count(*) FROM watchlist_entries WHERE user_id=? AND symbol=? AND target_revision=?) AS target,
    (SELECT count(*) FROM alert_destinations d WHERE d.user_id=? AND d.channel='email' AND d.revision=? AND d.verified_at IS NOT NULL
      AND (d.enabled=1 OR NOT EXISTS (SELECT 1 FROM watchlist_entries e WHERE e.user_id=d.user_id AND e.symbol<>? AND e.email_enabled=1))) AS destination,
    (SELECT count(*) FROM watchlist_entries WHERE symbol=? AND email_enabled=1) AS held,
    (SELECT count(DISTINCT symbol) FROM watchlist_entries WHERE email_enabled=1) AS used`,
    [userId,expectedWatchlistRevision,userId,stock,expectedTargetRevision,userId,expectedDestinationRevision,stock,stock])]))[0].results[0];
   return row&&row.watchlist===1&&row.target===1&&row.destination===1&&row.held===0&&row.used>=ACCOUNT_EMAIL_SYMBOL_LIMIT?'capacity':'stale';
  },
  async invalidatePending(now){
   if(evaluationEnabled!==true)return 0;if(!timestamp(now))throw Error('Invalid evaluation time');
   return (await batch([invalidate(now)]))[0].results.length;
  },
  evaluate({symbol,low,close,observedAt,now}={}){return this.evaluateBars({symbol,bars:[{low,close,observedAt}],now});},
  // Replays a run's one-minute bars in memory, oldest first, then saves each monitor once.
  // Writing per bar used about 10,000 of D1's 100,000 free daily row writes for ten stocks.
  async evaluateBars({symbol:stock,bars,now}={}){
   const zero={processed:0,eventsCreated:0,deliveriesCreated:0};if(evaluationEnabled!==true)return zero;
   if(!symbol(stock)||!timestamp(now)||!Array.isArray(bars)||bars.length>1000||bars.some(({low,close,observedAt})=>typeof low!=='number'||typeof close!=='number'||!Number.isFinite(low)||!Number.isFinite(close)||low<=0||close<=0||low>close||close>1e9||!timestamp(observedAt)))throw Error('Invalid market observation');
   const eligible=bars.filter(b=>now-b.observedAt>=900&&now-b.observedAt<=3600).sort((a,b)=>a.observedAt-b.observedAt);
   if(!eligible.length)return zero;
   const monitors=(await batch([stmt(`SELECT m.user_id,m.target_revision,m.consent_revision,m.enabled_at,m.last_observed_at,m.armed_near,m.armed_target,e.target_usd
    FROM watchlist_entries e JOIN account_alert_monitors m ON m.user_id=e.user_id AND m.symbol=e.symbol AND m.target_revision=e.target_revision
    JOIN alert_destinations d ON d.user_id=e.user_id AND d.channel='email'
    WHERE e.symbol=? AND e.alerts_enabled=1 AND e.email_enabled=1 AND d.enabled=1 AND d.verified_at IS NOT NULL`,[stock])]))[0].results;
   const states=[],events=[];
   for(const m of monitors){
    const target=m.target_usd;let near=m.armed_near,hit=m.armed_target,seen=m.last_observed_at;
    for(const {low,close,observedAt} of eligible){
     if(observedAt<=seen||observedAt<=m.enabled_at)continue;
     seen=observedAt;if(close>target*1.07)near=1;if(close>target*1.02)hit=1;
     const kind=low<=target?(hit?'target':null):low<=target*1.05&&near?'near':null;
     if(kind){events.push({user:m.user_id,kind,at:observedAt,low});near=0;if(kind==='target')hit=0;}
    }
    if(seen>m.last_observed_at)states.push({user:m.user_id,target:m.target_revision,consent:m.consent_revision,was:m.last_observed_at,seen,near,hit});
   }
   if(!states.length)return zero;
   // The save applies only if nothing changed since the read: another run, a new target or a new consent wins.
   const token=crypto.randomUUID(),found=JSON.stringify(events);
   const r=await batch([
    invalidate(now),
    stmt(`UPDATE account_alert_monitors AS m SET last_observed_at=json_extract(j.value,'$.seen'),evaluation_token=?,
     armed_near=json_extract(j.value,'$.near'),armed_target=json_extract(j.value,'$.hit')
     FROM json_each(?) j,watchlist_entries e,alert_destinations d WHERE m.user_id=json_extract(j.value,'$.user') AND m.symbol=?
      AND m.target_revision=json_extract(j.value,'$.target') AND m.consent_revision=json_extract(j.value,'$.consent') AND m.last_observed_at=json_extract(j.value,'$.was')
      AND e.user_id=m.user_id AND e.symbol=m.symbol AND e.target_revision=m.target_revision AND e.alerts_enabled=1 AND e.email_enabled=1
      AND d.user_id=m.user_id AND d.channel='email' AND d.enabled=1 AND d.verified_at IS NOT NULL RETURNING user_id`,[token,JSON.stringify(states),stock]),
    ...(events.length?[
     stmt(`INSERT OR IGNORE INTO account_alert_events(user_id,symbol,target_revision,kind,observed_at,target_usd,low_usd,created_at)
      SELECT m.user_id,m.symbol,m.target_revision,json_extract(j.value,'$.kind'),json_extract(j.value,'$.at'),e.target_usd,json_extract(j.value,'$.low'),?
      FROM json_each(?) j JOIN account_alert_monitors m ON m.user_id=json_extract(j.value,'$.user') AND m.symbol=? AND m.evaluation_token=?
       JOIN watchlist_entries e ON e.user_id=m.user_id AND e.symbol=m.symbol WHERE true RETURNING user_id`,[now,found,stock,token]),
     stmt(`INSERT OR IGNORE INTO account_alert_deliveries(user_id,symbol,target_revision,kind,observed_at,channel,destination_revision,consent_revision,updated_at)
      SELECT v.user_id,v.symbol,v.target_revision,v.kind,v.observed_at,'email',d.revision,m.consent_revision,?
      FROM json_each(?) j JOIN account_alert_monitors m ON m.user_id=json_extract(j.value,'$.user') AND m.symbol=? AND m.evaluation_token=?
       JOIN account_alert_events v ON v.user_id=m.user_id AND v.symbol=m.symbol AND v.target_revision=m.target_revision AND v.kind=json_extract(j.value,'$.kind') AND v.observed_at=json_extract(j.value,'$.at')
       JOIN alert_destinations d ON d.user_id=v.user_id AND d.channel='email' WHERE true RETURNING user_id`,[now,found,stock,token])
    ]:[])
   ]);
   return {processed:r[1].results.length,eventsCreated:r[2]?.results.length??0,deliveriesCreated:r[3]?.results.length??0};
  }
 };
}
