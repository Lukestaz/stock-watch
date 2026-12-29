import {test,expect} from '@playwright/test';
const origin='http://127.0.0.1:4173',highGrowth='simplicity:kiwisaver:high-growth',growth='simplicity:kiwisaver:growth';
const investmentSeries=['high-growth','growth','balanced','conservative','nz-share','nz-bond','nz-cash','hedged-global-share','unhedged-global-share','hedged-global-bond'].map(slug=>'simplicity:investment:'+slug);
function fund(seriesId=highGrowth,base=1){const history=[{asOfDate:'2025-01-01',price:base-.1},...Array.from({length:40},(_,i)=>({asOfDate:new Date(Date.UTC(2026,8,26+i)).toISOString().slice(0,10),price:Number((base+i/100).toFixed(4))}))];return{snapshot:{seriesId,currency:'NZD',...history.at(-1),fetchedAt:'2026-11-07T11:30:00Z',freshness:'unchecked',identityVerified:false,alertEligible:false},history,cache:{state:'fresh'}};}
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const loaded=async page=>{await expect(page.locator('#result')).toBeVisible();await expect(page.locator('#result')).toHaveAttribute('aria-busy','false');};
test.beforeEach(async({page,context})=>{
  page.fundRequests=[];page.marketRequests=[];page.marketHandler=()=>null;page.blockedRequests=[];page.scriptErrors=[];page.feedHandler=url=>({status:200,body:fund(url.searchParams.get('series'))});
  page.on('pageerror',error=>page.scriptErrors.push(error.message));
  await context.route('**/*',async route=>{const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/api/v1/estimates'){page.marketRequests.push(url.searchParams.get('series'));const r=page.marketHandler(url);return route.fulfill({status:r?200:503,contentType:'application/json',body:JSON.stringify(r||{})});}
    if(url.origin!==origin||request.method()!=='GET'){page.blockedRequests.push(request.method()+' '+url.origin+url.pathname);return route.abort('blockedbyclient');}
    if(url.pathname==='/api/v1/fund'){page.fundRequests.push(url.searchParams.get('series'));const r=await page.feedHandler(url);return r.abort?route.abort('failed'):route.fulfill({status:r.status,contentType:'application/json',body:typeof r.body==='string'?r.body:JSON.stringify(r.body)});}
    if(url.pathname==='/favicon.ico')return route.fulfill({status:204,body:''});
    if(['/simplicity.html','/simplicity.js','/simplicity-view.mjs'].includes(url.pathname))return route.continue();page.blockedRequests.push(url.pathname);return route.abort('blockedbyclient');
  });
});
test.afterEach(async({page})=>{expect(page.blockedRequests).toEqual([]);expect(page.scriptErrors).toEqual([]);});
test('price, date, change, chart, recent table and compact provenance',async({page})=>{
  await page.goto('/simplicity.html');await loaded(page);await expect(page.locator('#fund option')).toHaveCount(6);
  await expect(page.locator('#name')).toHaveText('KiwiSaver · High Growth');await expect(page.locator('#price')).toHaveText('$1.3900');
  await expect(page.locator('#price-date')).toHaveAttribute('datetime','2026-11-04');await expect(page.locator('#change')).toHaveText('+$0.0100 (+0.72%)');
  await expect(page.locator('#status')).toBeHidden();await expect(page.getByText('Source unverified',{exact:true})).toBeVisible();
  await expect(page.getByRole('img',{name:'Published fund unit-price history'})).toBeVisible();await expect(page.locator('#history tr')).toHaveCount(7);
  await expect(page.locator('#data-details')).not.toHaveAttribute('open','');await page.getByText('Data details',{exact:true}).click();
  for(const text of ['Observation date: 2026-11-04','Publication freshness: unchecked','Identity: unverified; alerts: disabled'])await expect(page.locator('#metadata')).toContainText(text);
});
test('scheme, fund and range persist',async({page})=>{
  await page.goto('/simplicity.html');await loaded(page);await page.getByLabel('Scheme',{exact:true}).selectOption('investment');
  await expect(page.locator('#name')).toHaveText('Investment · High Growth');await expect(page.locator('#fund option')).toHaveCount(10);
  await page.getByLabel('Fund',{exact:true}).selectOption('simplicity:investment:growth');await expect(page.locator('#name')).toHaveText('Investment · Growth');
  await button(page,'3M').click();await page.reload();await loaded(page);
  await expect(page.getByLabel('Scheme',{exact:true})).toHaveValue('investment');await expect(page.getByLabel('Fund',{exact:true})).toHaveValue('simplicity:investment:growth');await expect(button(page,'3M')).toHaveAttribute('aria-pressed','true');
});
test('all ten Investment series are listed with exact identities and request their own ID',async({page})=>{
  await page.goto('/simplicity.html');await loaded(page);await page.getByLabel('Scheme',{exact:true}).selectOption('investment');await loaded(page);
  expect(await page.locator('#fund option').evaluateAll(options=>options.map(o=>o.value))).toEqual(investmentSeries);
  await expect(page.locator('#fund option[value$="homes-and-income"]')).toHaveCount(0);
  await page.getByLabel('Fund',{exact:true}).selectOption('simplicity:investment:nz-cash');await expect(page.locator('#name')).toHaveText('Investment · NZ Cash');await loaded(page);
  expect(page.fundRequests.at(-1)).toBe('simplicity:investment:nz-cash');
  await page.getByLabel('Fund',{exact:true}).selectOption('simplicity:investment:unhedged-global-share');await expect(page.locator('#name')).toHaveText('Investment · Unhedged Global Share');await loaded(page);
  expect(page.fundRequests.at(-1)).toBe('simplicity:investment:unhedged-global-share');
});
test('ranges redraw locally and table expands with preceding-observation changes',async({page})=>{
  await page.goto('/simplicity.html');await loaded(page);
  for(const [label,count] of [['All',41],['1M',31],['6M',40]]){await button(page,label).click();expect((await page.locator('#line').getAttribute('points')).split(' ')).toHaveLength(count);}
  expect(page.fundRequests).toEqual([highGrowth]);await expect(page.locator('#history tr').first()).toContainText('+0.72%');
  await button(page,'View all (41)').click();await expect(page.locator('#history tr')).toHaveCount(41);await expect(page.locator('#history tr').last()).toContainText('—');
  await button(page,'Show recent').click();await expect(page.locator('#history tr')).toHaveCount(7);
});
test('keyboard and pointer chart inspection',async({page})=>{
  await page.goto('/simplicity.html');await loaded(page);const chart=page.locator('#chart');await chart.focus();
  for(const [key,price] of [['Home','$1.0000'],['ArrowRight','$1.0100'],['End','$1.3900']]){await chart.press(key);await expect(page.locator('#chart-readout')).toContainText(price);}
  await chart.click({position:{x:3,y:80}});await expect(page.locator('#chart-readout')).toContainText('$1.0000');
});
for(const code of [200,503])test('stale response HTTP '+code,async({page})=>{
  page.feedHandler=()=>({status:code,body:code===503?{cache:{state:'stale'},lastSuccessful:fund()}:{...fund(),cache:{state:'stale'}}});
  await page.goto('/simplicity.html');await loaded(page);await expect(page.locator('#status')).toContainText('showing stale data');await expect(page.locator('#stale-badge')).toBeVisible();await expect(page.locator('#metadata')).toContainText('D1 cache: stale');
});
test('failed refresh hides previous prices',async({page})=>{
  await page.goto('/simplicity.html');await loaded(page);page.feedHandler=()=>({status:503,body:{error:'synthetic'}});await button(page,'Refresh').click();
  await expect(page.locator('#status')).toContainText('Fund prices unavailable');await expect(page.locator('#result')).toBeHidden();await expect(page.locator('#price')).toBeHidden();await expect(button(page,'Refresh')).toBeEnabled();
});
test('disabled deployment',async({page})=>{
  page.feedHandler=()=>({status:404,body:{error:'disabled'}});await page.goto('/simplicity.html');await expect(page.locator('#status')).toHaveText('Fund preview is not enabled on this deployment.');await expect(page.locator('#result')).toBeHidden();
});
for(const kind of ['wrong series','snapshot mismatch','invalid JSON','duplicate date','empty history','invalid price'])test('rejects '+kind,async({page})=>{
  page.feedHandler=()=>{const body=fund();if(kind==='wrong series')body.snapshot.seriesId=growth;if(kind==='snapshot mismatch')body.snapshot.price=999;if(kind==='duplicate date')body.history.push(body.history[0]);if(kind==='empty history')body.history=[];if(kind==='invalid price')body.snapshot.price=-1;return{status:200,body:kind==='invalid JSON'?'{invalid':body};};
  await page.goto('/simplicity.html');await expect(page.locator('#status')).toContainText('could not be loaded or validated');await expect(page.locator('#result')).toBeHidden();await expect(button(page,'Refresh')).toBeEnabled();
});
test('network failure permits retry',async({page})=>{
  page.feedHandler=()=>({abort:true});await page.goto('/simplicity.html');await expect(page.locator('#status')).toContainText('could not be loaded or validated');await expect(page.locator('#result')).toBeHidden();page.feedHandler=()=>({status:200,body:fund()});await button(page,'Refresh').click();await loaded(page);
});
test('late response cannot replace the selected fund even if abort is ignored',async({page})=>{
  await page.addInitScript(({first,highGrowth})=>{const original=window.fetch.bind(window);let intercepted=false;window.fetch=(input,options)=>{const url=new URL(String(input),location.origin);if(!intercepted&&url.pathname==='/api/v1/fund'&&url.searchParams.get('series')===highGrowth){intercepted=true;return new Promise(resolve=>{window.releaseFirstFund=()=>resolve(new Response(JSON.stringify(first),{status:200,headers:{'Content-Type':'application/json'}}));});}return original(input,options);};},{first:fund(),highGrowth});
  page.feedHandler=url=>({status:200,body:fund(url.searchParams.get('series'),2)});await page.goto('/simplicity.html');await page.waitForFunction(()=>typeof window.releaseFirstFund==='function');await expect(button(page,'Refresh')).toBeDisabled();
  await page.getByLabel('Fund',{exact:true}).selectOption(growth);await loaded(page);await expect(page.locator('#price')).toHaveText('$2.3900');
  await page.evaluate(async()=>{window.releaseFirstFund();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
  await expect(page.locator('#name')).toHaveText('KiwiSaver · Growth');await expect(page.locator('#price')).toHaveText('$2.3900');await expect(button(page,'Refresh')).toBeEnabled();
});
test('keyboard controls and mobile viewport',async({page})=>{
  await page.goto('/simplicity.html');await loaded(page);await page.getByRole('link',{name:'Stocks'}).focus();
  for(const control of [page.getByLabel('Scheme',{exact:true}),page.getByLabel('Fund',{exact:true}),button(page,'Refresh')]){await page.keyboard.press('Tab');await expect(control).toBeFocused();}
  await page.keyboard.press('Enter');await expect.poll(()=>page.fundRequests.length).toBe(2);await loaded(page);await page.keyboard.press('Tab');await expect(button(page,'1M')).toBeFocused();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  for(const selector of ['#scheme','#fund','#reload','[data-range="30"]','#history-toggle'])expect((await page.locator(selector).boundingBox()).height).toBeGreaterThanOrEqual(44);
});
for(const single of [false,true])test(single?'single observation':'flat series',async({page})=>{
  page.feedHandler=()=>{const body=fund();body.history=body.history.slice(single?-1:-4).map(r=>({...r,price:1}));Object.assign(body.snapshot,body.history.at(-1));return{status:200,body};};
  await page.goto('/simplicity.html');await loaded(page);const points=(await page.locator('#line').getAttribute('points')).split(' ').map(p=>p.split(',').map(Number));expect(points.every(([x,y])=>Number.isFinite(x)&&Math.abs(y-120)<.01)).toBe(true);
  if(single){expect(points).toEqual([[400,120]]);await expect(page.locator('#change')).toHaveText('—');await expect(page.locator('#history-toggle')).toBeHidden();}else await expect(page.locator('#change')).toHaveText('$0.0000 (0.00%)');
});
test('invalid saved preferences use supported defaults',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('stock-watch:simplicity-ui:v1',JSON.stringify({scheme:'unsupported',fund:'not-a-series',range:'bad'})));await page.goto('/simplicity.html');await loaded(page);await expect(page.getByLabel('Scheme',{exact:true})).toHaveValue('kiwisaver');await expect(page.getByLabel('Fund',{exact:true})).toHaveValue(highGrowth);await expect(button(page,'6M')).toHaveAttribute('aria-pressed','true');
});

// Official prices end on Wed 4 Nov 2026 at $1.3900.
const day=(date,price,beforeClose=false)=>({date,price,low:price-.02,high:price+.02,beforeClose,basedOn:'2026-11-04',marketUntil:'2026-11-05',madeAt:'2026-11-05T21:45:00Z',tests:180,averageError:.002,noChangeError:.007});
const none={afterClose:{count:0},beforeClose:{count:0},recent:[]};
const estimated=(days=[day('2026-11-05',1.4),day('2026-11-06',1.41,true)],track=none)=>url=>({series:url.searchParams.get('series'),notice:{official:false},estimates:days,track});
test('estimates sit apart from official prices and only cover tested funds',async({page})=>{
  page.marketHandler=estimated();
  await page.goto('/simplicity.html');await loaded(page);const box=page.locator('#estimate');
  await expect(page.locator('#estimate-line')).toHaveText('Estimate for Thu, 5 Nov 2026: $1.4000 (+0.72%)');await expect(box).toContainText('Not an official or switch price.');
  await expect(page.locator('#estimate-today')).toHaveText('Fri, 6 Nov 2026: $1.4100 ($1.3900 to $1.4300). Much less certain until the US market closes.');
  await expect(page.locator('#price-date')).toHaveAttribute('datetime','2026-11-04');await expect(page.locator('#history')).not.toContainText('5 Nov');await expect(page.locator('#chart-readout')).toContainText('4 Nov');
  // On the chart: separate paths in their own strip, with the official line and figures unchanged.
  const count=async id=>((await page.locator(id).getAttribute('points'))||'').split(' ').filter(Boolean).length;
  for(const label of ['All','1M','6M']){await button(page,label).click();const xs=(await page.locator('#line').getAttribute('points')).split(' ').map(p=>Number(p.split(',')[0]));expect(Math.max(...xs)).toBeLessThanOrEqual(688);for(const id of ['#estimate-path','#early-path'])expect(await count(id)).toBe(2);for(const id of ['#band','#band-early'])expect(await count(id)).toBe(4);}
  await expect(page.locator('#chart-key')).toContainText('not official prices');await expect(page.locator('#early-key')).toBeVisible();await expect(page.locator('#date-end')).toHaveText('Wed, 4 Nov 2026');
  const chart=page.locator('#chart');await chart.focus();await expect(page.locator('#point')).not.toHaveClass(/estimated/);
  await chart.press('End');await expect(page.locator('#chart-readout')).toHaveText('Fri, 6 Nov 2026 · $1.4100 estimate');await expect(page.locator('#point')).toHaveClass(/estimated/);
  await chart.press('ArrowLeft');await chart.press('ArrowLeft');await expect(page.locator('#chart-readout')).toHaveText('Wed, 4 Nov 2026 · $1.3900 NZD');
  await page.getByText('Track record and method').click();await expect(page.locator('#estimate-days li')).toHaveCount(2);await expect(page.locator('#estimate-accuracy')).toContainText('average miss');
  await expect(page.locator('#track-summary')).toHaveText('No tracked estimate has an official price to compare with yet.');await expect(page.locator('#track')).toBeHidden();
  await page.getByLabel('Fund',{exact:true}).selectOption(growth);await expect(page.locator('#name')).toHaveText('KiwiSaver · Growth');await expect(box).toContainText('Estimate for');
  await page.getByLabel('Fund',{exact:true}).selectOption('simplicity:kiwisaver:defensive');await expect(page.locator('#name')).toHaveText('KiwiSaver · Defensive');await loaded(page);await expect(box).toBeHidden();
  for(const id of ['#estimate-path','#early-path','#band','#band-early'])expect(await count(id)).toBe(0);await expect(page.locator('#chart-key')).toBeHidden();await expect(page.locator('#zone-label')).toBeHidden();
  expect(page.marketRequests).toEqual([highGrowth,growth]);
});
test('scrolling the chart under a resting mouse keeps the keyboard position',async({page})=>{
  await page.goto('/simplicity.html');await loaded(page);const chart=page.locator('#chart'),out=page.locator('#chart-readout');await chart.scrollIntoViewIfNeeded();
  const box=await chart.boundingBox(),x=Math.round(box.x+box.width/3),y=Math.round(box.y+box.height/2);await page.mouse.move(x,y);await expect(out).not.toContainText('4 Nov');
  await chart.focus();await chart.press('End');await expect(out).toContainText('4 Nov');
  const move=dx=>chart.evaluate((e,[clientX,clientY])=>e.dispatchEvent(new PointerEvent('pointermove',{clientX,clientY,pointerType:'mouse',bubbles:true})),[x+dx,y]);
  await move(0);await expect(out).toContainText('4 Nov');await move(20);await expect(out).not.toContainText('4 Nov');
});
test('tracked estimates are compared with official prices',async({page})=>{
  page.marketHandler=estimated([day('2026-11-04',1.38),day('2026-11-05',1.4,true)],{afterClose:{count:4,inside:3,averageMiss:.0021,noChangeMiss:.0064},beforeClose:{count:2,inside:2,averageMiss:.005,noChangeMiss:.0064},recent:[{date:'2026-11-04',estimate:1.38,low:1.36,high:1.4,official:1.39,beforeClose:false}]});
  await page.goto('/simplicity.html');await loaded(page);
  // A day that has since been published is not offered as an estimate, and a day before the US close says so.
  await expect(page.locator('#estimate-line')).toContainText('Thu, 5 Nov 2026');await expect(page.locator('#estimate-range')).toContainText('Much less certain');await expect(page.locator('#estimate-today')).toBeHidden();
  await page.getByText('Track record and method').click();await expect(page.locator('#track-summary')).toContainText('3 of 4 estimates made after the US close fell inside the 95% range, missing by 0.21% on average.');await expect(page.locator('#track-summary')).toContainText('2 of 2 made before it');
  await expect(page.locator('#track-rows td')).toHaveText(['4 Nov','$1.3800','$1.3900','−0.72%']);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('an estimate failure leaves official prices alone',async({page})=>{
  await page.goto('/simplicity.html');await loaded(page);await expect(page.locator('#estimate')).toContainText('Estimate unavailable right now.');
  await expect(page.locator('#price')).toHaveText('$1.3900');await expect(page.locator('#status')).toBeHidden();
});
test('estimates for another fund or with bad numbers are refused',async({page})=>{
  page.marketHandler=()=>({...estimated()(new URL('http://x/?series='+growth))});await page.goto('/simplicity.html');await loaded(page);await expect(page.locator('#estimate-line')).toHaveText('Estimate unavailable right now.');
  page.marketHandler=estimated([{...day('2026-11-05',1.4),low:null}]);await button(page,'Refresh').click();await loaded(page);await expect(page.locator('#estimate-line')).toHaveText('Estimate unavailable right now.');await expect(page.locator('#chart-key')).toBeHidden();
});
test('stale official prices are never extended',async({page})=>{
  page.marketHandler=estimated();page.feedHandler=url=>({status:200,body:{...fund(url.searchParams.get('series')),cache:{state:'stale'}}});
  await page.goto('/simplicity.html');await loaded(page);await expect(page.locator('#estimate')).toBeHidden();expect(page.marketRequests).toEqual([]);
});
