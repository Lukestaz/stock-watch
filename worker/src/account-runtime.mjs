import {createAccountApp} from './account-composition.mjs';
import {createSimplicityRoute} from './simplicity-route.mjs';
import {createSimplicityBulkRoute} from './simplicity-bulk.mjs';
import {createEstimatesRoute} from './simplicity-estimates.mjs';
import {readAlertCheck, reportAlertCheck, watchAlertChecks} from './account-alert-health.mjs';
import {ESTIMATES_CRON, runEstimates, lastEstimatesRun} from './simplicity-estimates-run.mjs';
export {EstimatesRunner} from './simplicity-estimates-run.mjs';

// Configuration comes only from deployment bindings, never request input.
export function createAccountWorker({compose = createAccountApp,
  friendsLoader = () => import('./account-friends-runtime.mjs'),
  fetcher = (input, init) => globalThis.fetch(input, init), clock,
  fund = createSimplicityRoute({reuseSeconds: 300}), publicFund = createSimplicityRoute({open: true, reuseSeconds: 300}),
  bulkFund = createSimplicityBulkRoute({reuseSeconds: 300}), estimates = createEstimatesRoute({lastRun: lastEstimatesRun}), estimate = runEstimates,
  reportCheck = reportAlertCheck, readCheck = readAlertCheck, watch = watchAlertChecks} = {}) {
  const apps = new WeakMap(), friends = new WeakMap(), seconds = () => clock ? clock() : Math.floor(Date.now() / 1000);
  const getFriends = async env => {
    if (env.ACCOUNTS_ENABLED !== 'true' || env.FRIENDS_ALERTS_ENABLED !== 'true') return null;
    if (!friends.has(env)) friends.set(env, Promise.resolve().then(async () => {
      const module = await friendsLoader();
      return module.createFriendsRuntime({env, fetcher, ...(clock ? {clock} : {})});
    }).catch(() => null));
    const service = await friends.get(env);
    // A database outage at start-up must not leave alerts off for the life of this Worker instance.
    if (!service?.ready) friends.delete(env);
    return service;
  };
  return {
    async fetch(request, env, ctx) {
      const path = new URL(request.url).pathname;
      if (path === '/api/v1/fund') return fund(request, env);
      if (path === '/api/v1/estimates' || path === '/api/v1/estimates/last-run') return estimates(request, env);
      if (path === '/api/public/v1/fund') return publicFund(request, env);
      if (path === '/api/public/v1/funds') return bulkFund(request, env);
      if (['/api/v1/alert-destination/email','/api/v1/alert-destination/email/verify','/api/v1/alert-consent/email'].includes(path)) {
        const service = await getFriends(env);
        return service?.ready ? service.fetch(request) : Response.json({error:'Friends alerts unavailable'}, {status:503, headers:{'Cache-Control':'no-store'}});
      }
      let app = apps.get(env);
      if (!app) {
        const enabled = env.ACCOUNTS_ENABLED === 'true' &&
          typeof env.DB?.prepare === 'function' && typeof env.DB?.batch === 'function' &&
          typeof env.GOOGLE_CLIENT_ID === 'string' && env.GOOGLE_CLIENT_ID.trim().length > 0 &&
          typeof env.ACCOUNT_LIMIT?.limit === 'function';
        app = compose({enabled, ...(clock ? {clock} : {}), allowedOrigin: env.APP_ORIGIN, db: env.DB,
          clientId: env.GOOGLE_CLIENT_ID,
          keyFetcher: (input, init) => globalThis.fetch(input, init),
          limit: async (r, path) => {
            const ip = r.headers.get('CF-Connecting-IP');
            if (!ip || typeof env.ACCOUNT_LIMIT?.limit !== 'function') return false;
            const result = await env.ACCOUNT_LIMIT.limit({key: 'accounts:' + path + ':' + ip});
            return result?.success === true;
          }
        });
        apps.set(env, app);
      }
      const response = await app.fetch(request, env, ctx);
      if (path !== '/api/health' || env.FRIENDS_ALERTS_ENABLED !== 'true' || !response.ok) return response;
      try {
        const [service, data, checks] = await Promise.all([getFriends(env), response.clone().json(), readCheck(env, seconds()).catch(() => ({}))]);
        const headers = new Headers(response.headers); headers.delete('Content-Length'); headers.set('Cache-Control','no-store');
        return new Response(JSON.stringify({...data, friendsAlerts:{verificationReady:service?.ready===true,enrollmentAvailable:service?.enrollmentEnabled===true,scheduledConfigured:service?.scheduledConfigured===true,...checks}}), {status:response.status,headers});
      } catch { return response; }
    },
    async scheduled(event, env, ctx) {
      if (event?.cron === ESTIMATES_CRON) {
        // This timer also notices when the alert timer has stopped. Neither job may hold up the other.
        const [job, watched] = await Promise.allSettled([estimate(env), watch(env, {now: seconds()})]);
        console.log(JSON.stringify({event: 'alert-watch', result: watched.value || 'watch-failed'}));
        if (job.status === 'rejected') throw job.reason;
        return job.value;
      }
      if (env.FRIENDS_SCHEDULE_ENABLED !== 'true') return {status:'disabled'};
      const service = await getFriends(env);
      const work = (async () => {
        const result = service?.ready ? await service.scheduled() : {status:'unavailable'};
        // Reporting must never change the outcome of the check itself.
        const report = await reportCheck(env, result?.status || 'unavailable', {now: seconds()}).catch(() => 'report-failed');
        return {result, report};
      })();
      if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(work);
      const {result, report} = await work;
      const summary = {event:'friends-schedule',status:result?.status,report};
      for (const key of ['symbols','observations','eventsCreated','accepted','deferred','failed','uncertain','errors']) if (Number.isFinite(result?.[key])) summary[key] = result[key];
      console.log(JSON.stringify(summary));
      return result;
    }
  };
}

export default createAccountWorker();
