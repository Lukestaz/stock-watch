import {test,expect} from '@playwright/test';
const KEY='space-stock-watch:v1:watchlist';
const initial={version:1,stocks:[{ticker:'LUNR',target:10},{ticker:'FLY',target:15}]};
const names={LUNR:'Example Lunar Listing Class A',FLY:'Example Flight Listing Common Stock'};
const saved=page=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
const row=(page,symbol)=>page.locator('.watchlist-row').filter({has:page.locator('strong').filter({hasText:new RegExp('^'+symbol+'$')})});
async function ready(page){await expect(page.locator('#cards article')).toHaveCount(2);await expect(page.locator('#price-refresh-status')).toContainText('Checked');}
async function refresh(page){const button=page.locator('header #refresh');await expect(button).toHaveText('Refresh');await button.click();}
async function editor(page){const panel=page.locator('.watchlist-tools');if(!await panel.evaluate(n=>n.open))await panel.locator(':scope > summary').click();}
const testState=new WeakMap();
test.beforeEach(async({page,context})=>{
 const state={now:Date.now(),failPrices:false,blocked:[],errors:[]};testState.set(page,state);
 page.on('pageerror',e=>state.errors.push(e.message));
 await context.addInitScript(({key,value})=>{if(location.origin==='http://127.0.0.1:4173'&&!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(value));},{key:KEY,value:initial});
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  const now=state.now,time=new Date(now-17*60000).toISOString(),cutoff=new Date(now-16*60000).toISOString();
  const history=Array.from({length:8},(_,i)=>({t:new Date(Date.UTC(2020,0,i+2)).toISOString(),c:20-i,l:19-i}));
  const json=body=>route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(body)});
  if(url.origin==='http://127.0.0.1:4173'){
   if(url.pathname==='/data.json')return json({updated:new Date(now).toISOString(),status:'Synthetic test feed',email:'test-only',whatsapp:'test-only',stocks:initial.stocks.map(s=>({symbol:s.ticker,target:s.target,price:s.ticker==='LUNR'?11:17,time,history,status:'Synthetic fixture'}))});
   if(url.pathname==='/catalog.json')return json({assets:Object.entries(names).map(([symbol,name])=>({symbol,name,exchange:'TEST'}))});
   return route.continue();
  }
  if(url.origin==='https://stock-watch-prices.lukestaz.workers.dev'&&url.pathname==='/v1/stock'){
   if(state.failPrices)return route.abort('failed');
   state.priceRequests=(state.priceRequests||0)+1;const symbol=url.searchParams.get('symbol');
   if(state.cachedFor){const at=now-state.cachedFor;return json({symbol,fetchedAt:new Date(at).toISOString(),dataCutoff:new Date(at-16*60000).toISOString(),time:new Date(at-17*60000).toISOString(),price:11,history,alertsActive:false});}
   return json({symbol,fetchedAt:new Date(now).toISOString(),dataCutoff:cutoff,time,price:symbol==='LUNR'?state.price||11:17,history,alertsActive:false});
  }
  state.blocked.push(url.origin+url.pathname);return route.abort('blockedbyclient');
 });
});
test.afterEach(async({page})=>{const state=testState.get(page);expect(state.blocked,'Unexpected external requests were blocked').toEqual([]);expect(state.errors,'Uncaught browser errors').toEqual([]);});
test('saved target and stock order survive reload',async({page})=>{
 await page.goto('/');await ready(page);await editor(page);
 await row(page,'LUNR').locator('input').fill('12.5');await row(page,'LUNR').getByRole('button',{name:'Save LUNR target',exact:true}).click();
 await expect.poll(async()=>(await saved(page)).stocks[0].target).toBe(12.5);
 await row(page,'LUNR').getByRole('button',{name:'LUNR move down',exact:true}).click();
 await expect.poll(async()=>(await saved(page)).stocks.map(s=>s.ticker)).toEqual(['FLY','LUNR']);
 await page.reload();await ready(page);
 await expect(page.locator('.watchlist-row strong')).toHaveText(['FLY','LUNR']);
 await expect(row(page,'LUNR').locator('input')).toHaveValue('12.5');
});
test('unsaved target draft survives data refresh without being saved',async({page})=>{
 await page.goto('/');await ready(page);await editor(page);
 await row(page,'LUNR').locator('input').fill('12.25');
 await refresh(page);await expect(page.locator('#price-refresh-status')).toContainText('Checked');
 await expect(row(page,'LUNR').locator('input')).toHaveValue('12.25');
 await expect(row(page,'LUNR').getByRole('button',{name:'Save LUNR target',exact:true})).toBeEnabled();
 expect(await saved(page)).toEqual(initial);
});
for(const mode of ['Replace','Merge','Cancel'])test('import '+mode+' handles duplicates and preserves expected targets',async({page})=>{
 const incoming={version:1,stocks:[{ticker:'LUNR',target:9}]};
 await page.goto('/#watch='+encodeURIComponent(JSON.stringify(incoming)));await ready(page);
 await page.locator('.watchlist-import').getByRole('button',{name:mode,exact:true}).click();
 const expected=mode==='Replace'?incoming:mode==='Merge'?{version:1,stocks:[{ticker:'LUNR',target:9},{ticker:'FLY',target:15}]}:initial;
 await expect.poll(()=>saved(page)).toEqual(expected);
 await expect(page.locator('.watchlist-import')).toHaveCount(0);
 await expect.poll(()=>new URL(page.url()).hash).toBe('');
 await page.reload();await expect.poll(()=>saved(page)).toEqual(expected);
});
for(const [label,ticker,target] of [['invalid ticker','BAD!',5],['negative target','NEW',-1]])test(label+' cannot overwrite saved watchlist',async({page})=>{
 await page.goto('/');await ready(page);await editor(page);
 await page.locator('.editor-add > summary').click();
 const form=page.locator('.watchlist-tools form');
 await form.locator('input:not([type=number])').fill(ticker);await form.locator('input[type=number]').fill(String(target));
 await form.evaluate(n=>n.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
 await expect(page.locator('.watchlist-message')).toContainText('Invalid');expect(await saved(page)).toEqual(initial);
});
test('failed price refresh retains previously validated quote',async({page})=>{
 await page.goto('/');await ready(page);
 const card=page.locator('#cards article').filter({has:page.getByRole('heading',{name:'LUNR',exact:true})});
 await expect(card.locator('.stock-value')).toHaveText('$11.00');
 testState.get(page).failPrices=true;await refresh(page);
 await expect(page.locator('#price-refresh-status')).toContainText('failed');
 await expect(card.locator('.stock-value')).toHaveText('$11.00');
 await expect(card.locator('.market-data-warning')).toContainText('Retaining older snapshot');
 expect(await saved(page)).toEqual(initial);
});
test('company names appear under ticker headings without the share type',async({page})=>{
 await page.goto('/');await ready(page);
 await expect(page.locator('.stock-listing-name')).toHaveText(['Example Lunar Listing Class A','Example Flight Listing']);
 await expect(page.locator('.stock-listing-name').nth(1)).toHaveAttribute('title',names.FLY);
});
const range=(page,name)=>page.getByRole('group',{name:'Range for all charts'}).getByRole('button',{name,exact:true});
test('one range control applies to every chart and is remembered',async({page})=>{
 await page.goto('/');await ready(page);const labels=page.locator('#cards .range-change'),count=await page.locator('#cards article').count();expect(count).toBeGreaterThan(1);
 await range(page,'1M').click();for(let i=0;i<count;i++)await expect(labels.nth(i)).toContainText('1M ');
 await page.reload();await ready(page);await expect(range(page,'1M')).toHaveAttribute('aria-pressed','true');await expect(labels.first()).toContainText('1M ');
});
test('Save appears only for a changed target; Enter saves and Escape restores',async({page})=>{
 await page.goto('/');await ready(page);await page.locator('.watchlist-tools').evaluate(n=>{n.open=true;});
 const input=()=>row(page,'LUNR').locator('input'),save=()=>row(page,'LUNR').getByRole('button',{name:'Save LUNR target',exact:true}),remove=()=>row(page,'LUNR').getByRole('button',{name:'Remove LUNR',exact:true});
 await expect(save()).toBeHidden();await expect(remove()).toBeVisible();const before=await input().inputValue();
 await input().fill('12.5');await expect(save()).toBeVisible();await expect(remove()).toBeHidden();await input().press('Escape');await expect(input()).toHaveValue(before);await expect(save()).toBeHidden();
 await input().fill('12.5');await input().press('Enter');await expect.poll(async()=>(await saved(page)).stocks.find(s=>s.ticker==='LUNR').target).toBe(12.5);await expect(save()).toBeHidden();
});
test('chart range, inspected day and enlarged card survive a refresh with new prices',async({page})=>{
 await page.goto('/');await ready(page);const card=page.locator('#cards article').first();
 await range(page,'1Y').click();await card.locator('.card-toggle').click();
 await card.locator('svg.chart').focus();await card.locator('svg.chart').press('ArrowLeft');await expect(card.locator('.readout')).toContainText('8 Jan 2020');
 await card.evaluate(n=>{n.dataset.old='true';});testState.get(page).price=10.5;await refresh(page);
 await expect(card.locator('.stock-value')).toHaveText('$10.50');await expect(card).not.toHaveAttribute('data-old','true');
 await expect(range(page,'1Y')).toHaveAttribute('aria-pressed','true');
 await expect(card.locator('.readout')).toContainText('8 Jan 2020');await expect(card.locator('.card-toggle')).toHaveAttribute('aria-expanded','true');await expect(card.locator('.chart-options')).toBeVisible();
});
const open=page=>page.locator('#cards article.expanded');
test('one card at a time enlarges to the full row and Escape shrinks it',async({page})=>{
 await page.setViewportSize({width:1000,height:800});await page.goto('/');await ready(page);const lunr=page.locator('#cards article').nth(0),fly=page.locator('#cards article').nth(1),box=n=>n.evaluate(e=>{const r=e.getBoundingClientRect();return {y:r.y+scrollY,width:r.width};});
 const before=await box(fly);expect((await box(lunr)).y).toBe(before.y);await expect(fly.locator('.chart-options')).toBeHidden();
 await fly.locator('.stock-proximity').click();await expect(fly).toHaveClass(/expanded/);await expect(fly.locator('.chart-options')).toBeVisible();
 // It takes its own row's place, so its neighbour moves below and leaves no gap above.
 await expect.poll(async()=>(await box(fly)).width).toBeGreaterThan(before.width*1.9);expect((await box(fly)).y).toBe(before.y);expect((await box(lunr)).y).toBeGreaterThan(before.y+300);
 await lunr.getByRole('button',{name:'LUNR',exact:true}).click();await expect(open(page)).toHaveCount(1);await expect(lunr).toHaveClass(/expanded/);
 await page.keyboard.press('Escape');await expect(open(page)).toHaveCount(0);await expect(lunr.getByRole('button',{name:'LUNR',exact:true})).toBeFocused();
});
test('enlarging a card never takes focus back from the chart',async({page})=>{
 await page.goto('/');await ready(page);const card=page.locator('#cards article').first();
 await card.evaluate(n=>{n.querySelector('.card-toggle').click();n.querySelector('svg.chart').focus();});await expect(card).toHaveClass(/expanded/);await expect(card.locator('svg.chart')).toBeFocused();
});
test('editing a target or using the chart tools does not resize the card',async({page})=>{
 await page.goto('/');await ready(page);const card=page.locator('#cards article').first();
 await card.getByRole('button',{name:'Edit LUNR target',exact:true}).click();await expect(open(page)).toHaveCount(0);await card.getByRole('button',{name:'Cancel',exact:true}).click();
 await card.locator('.card-toggle').click();await card.getByRole('button',{name:'Target line',exact:true}).click();await expect(card.locator('.chart-target-label')).toHaveCount(0);
 await card.locator('svg.chart').click();await expect(open(page)).toHaveCount(1);
 // Only keyboard focus draws an outline.
 const outline=()=>card.locator('svg.chart').evaluate(n=>getComputedStyle(n).outlineStyle);expect(await outline()).toBe('none');await page.keyboard.press('ArrowLeft');await expect.poll(outline).toBe('solid');
 await card.locator('.stock-value').click();await expect(open(page)).toHaveCount(0);
});
test('the crosshair shows only while a day is being inspected',async({page})=>{
 await page.goto('/');await ready(page);const card=page.locator('#cards article').first(),lines=card.locator('svg.chart line[stroke-dasharray="2 3"]');
 const shown=value=>expect.poll(()=>lines.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('visibility')).join())).toBe(value+','+value);
 await shown('hidden');await card.locator('svg.chart').press('ArrowLeft');await shown('visible');await card.locator('svg.chart').press('End');await shown('hidden');
 // A mouse leaving the chart clears the day it was pointing at, but not one chosen with the keyboard.
 await page.setViewportSize({width:1280,height:900});let area=null;await expect.poll(async()=>{const last=area;area=await card.locator('.chart-hit-area').boundingBox();return !!area&&area.width>400&&area.width===last?.width&&area.y===last.y;}).toBe(true);const y=area.y+area.height/2,away=()=>page.mouse.move(area.x+area.width/2,5);
 await page.mouse.move(area.x+area.width*.3,y);await page.mouse.move(area.x+area.width*.4,y);await shown('visible');await away();await shown('hidden');
 await page.mouse.move(area.x+area.width*.4,y);await shown('visible');await card.locator('svg.chart').press('End');await card.locator('svg.chart').press('ArrowLeft');await away();await expect(card.locator('.readout')).toContainText('8 Jan 2020');await shown('visible');
});
test('refresh without new data keeps the same cards and keyboard focus',async({page})=>{
 await page.goto('/');await ready(page);const toggle=page.getByRole('button',{name:'Edit LUNR target',exact:true});
 await page.locator('#cards article').first().evaluate(n=>{n.dataset.kept='true';});await toggle.focus();
 await page.evaluate(()=>document.querySelector('#refresh').click());await expect(page.locator('#price-refresh-status')).toContainText('no new prices');
 await expect(page.locator('#cards article').first()).toHaveAttribute('data-kept','true');await expect(toggle).toBeFocused();
});
test('a plain scroll over the chart does not zoom it',async({page,browserName})=>{
 test.skip(browserName==='webkit','Mouse wheel is not available in mobile WebKit');
 await page.setViewportSize({width:900,height:500});await page.goto('/');await ready(page);
 const area=page.locator('.chart-hit-area').first(),dates=()=>page.locator('.chart-options').first().locator('input[type=date]').evaluateAll(nodes=>nodes.map(n=>n.value).join());const before=await dates();
 await area.hover();await page.mouse.wheel(0,150);await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(0);expect(await dates()).toBe(before);
 await area.hover();await page.keyboard.down('Control');await page.mouse.wheel(0,-300);await page.keyboard.up('Control');await expect.poll(dates).not.toBe(before);
});
test('removed stock can be restored in place',async({page})=>{
 await page.goto('/');await ready(page);await editor(page);
 await page.getByRole('button',{name:'Remove LUNR',exact:true}).click();await expect.poll(async()=>(await saved(page)).stocks.map(s=>s.ticker)).toEqual(['FLY']);
 await page.getByRole('button',{name:'Undo remove LUNR',exact:true}).click();await expect.poll(()=>saved(page)).toEqual(initial);
});
test('empty watchlist offers a way to add the first stock and duplicates are explained',async({page})=>{
 await page.goto('/');await ready(page);await editor(page);
 for(const name of ['Remove LUNR','Remove FLY'])await page.getByRole('button',{name,exact:true}).click();
 await page.getByRole('button',{name:'Add your first stock',exact:true}).click();const search=page.locator('.watchlist-tools input[type=search]');await expect(search).toBeFocused();
 const form=page.locator('.watchlist-tools form');
 for(let i=0;i<2;i++){await search.fill('lunar');await page.locator('.watchlist-results button').click();await expect(page.locator('.watchlist-results button')).toHaveCount(0);await form.locator('input[type=number]').fill('9');await form.getByRole('button',{name:'Add stock',exact:true}).click();}
 await expect(form.getByText('LUNR is already on the watchlist.')).toBeVisible();expect(await saved(page)).toEqual({version:1,stocks:[{ticker:'LUNR',target:9}]});
 await expect(page.locator('.watchlist-empty')).toHaveCount(0);
});
test('automatic refreshes do not re-request prices the service cached earlier while the market is closed',async({page})=>{
 const state=testState.get(page);state.cachedFor=3*3600000;await page.goto('/');await ready(page);const asked=state.priceRequests;expect(asked).toBeGreaterThan(0);
 const feed=page.waitForResponse(r=>r.url().includes('/data.json'));await page.evaluate(()=>document.querySelector('#refresh').click());await feed;await ready(page);await page.waitForTimeout(300);expect(state.priceRequests).toBe(asked);
 await refresh(page);await expect.poll(()=>state.priceRequests).toBe(asked*2);
});
