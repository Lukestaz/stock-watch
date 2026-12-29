import { axisTicks, validateFundView } from './simplicity-view.mjs';
const $ = s => document.querySelector(s), scheme = $('#scheme'), fund = $('#fund'), result = $('#result'), status = $('#status'), reload = $('#reload'), chart = $('#chart');
const catalogue = { kiwisaver:[['high-growth','High Growth'],['growth','Growth'],['balanced','Balanced'],['default','Default'],['conservative','Conservative'],['defensive','Defensive']], investment:[['high-growth','High Growth'],['growth','Growth'],['balanced','Balanced'],['conservative','Conservative'],['nz-share','NZ Share'],['nz-bond','NZ Bond'],['nz-cash','NZ Cash'],['hedged-global-share','Hedged Global Share'],['unhedged-global-share','Unhedged Global Share'],['hedged-global-bond','Hedged Global Bond']] };
const key = 'stock-watch:simplicity-ui:v1';
let saved = {};
try { saved = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
scheme.value = Object.hasOwn(catalogue, saved.scheme) ? saved.scheme : 'kiwisaver';
let range = ['30','90','180','365','all'].includes(saved.range) ? saved.range : '180';
const ZONE = 104; // Fixed chart width for estimates, so a day or two stays visible at every range.
let estimates = [], plotted = [];
let displayed = null, controller = null, sequence = 0, expanded = false, rows = [], points = [], inspected = -1;
const format = new Intl.DateTimeFormat('en-NZ',{ weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC' });
const date = value => format.format(new Date(value + 'T00:00:00Z'));
const change = (price, previous) => previous ? { amount:price-previous, percent:100*(price/previous-1) } : null;
const signed = (value, places) => { const n = Number(value.toFixed(places)); return (n>0?'+':n<0?'−':'') + Math.abs(n).toFixed(places); };
const changeText = c => c ? `${c.amount>0?'+':c.amount<0?'−':''}$${Math.abs(c.amount).toFixed(4)} (${signed(c.percent,2)}%)` : '—';
function tint(element,c) { element.classList.toggle('positive',!!c&&c.amount>0); element.classList.toggle('negative',!!c&&c.amount<0); }
function populate(preferred) {
  fund.replaceChildren();
  for (const [slug,label] of catalogue[scheme.value]) { const o=document.createElement('option'); o.value=`simplicity:${scheme.value}:${slug}`; o.textContent=label; fund.append(o); }
  if ([...fund.options].some(o=>o.value===preferred)) fund.value=preferred;
}
populate(saved.fund);
function remember() { try { localStorage.setItem(key,JSON.stringify({scheme:scheme.value,fund:fund.value,range})); } catch {} }
function message(text,state='loading') { status.textContent=text; status.hidden=!text; status.dataset.state=state; }
function inspect(index) {
  if (!rows.length) return;
  index=Math.max(0,Math.min(plotted.length-1,index)); if(index===inspected)return; inspected=index;const row=plotted[index];
  $('#chart-readout').textContent=row.low?`${date(row.asOfDate)} · $${row.price.toFixed(4)} estimate`:`${date(row.asOfDate)} · $${row.price.toFixed(4)} NZD`;
  $('#point').classList.toggle('estimated',!!row.low);
  $('#cursor').setAttribute('x1',points[index].x); $('#cursor').setAttribute('x2',points[index].x);
  $('#point').style.left=`calc((100% - 46px) * ${points[index].x/800})`; $('#point').style.top=points[index].y/2.4+'%';
}
function draw() {
  if(!displayed)return;
  const all=displayed.history, end=Date.parse(all.at(-1).asOfDate+'T00:00:00Z');
  rows=range==='all'?all:all.filter(r=>Date.parse(r.asOfDate+'T00:00:00Z')>=end-Number(range)*86400000);
  plotted=[...rows,...estimates];
  const zone=estimates.length?ZONE:0, right=792-zone;
  const prices=plotted.flatMap(r=>r.low?[r.low,r.high]:[r.price]), min=Math.min(...prices), max=Math.max(...prices), pad=max===min?Math.max(min*.02,.0001):(max-min)*.08, low=min-pad, high=max+pad;
  const start=Date.parse(rows[0].asOfDate+'T00:00:00Z'), span=end-start;
  const y=n=>232-224*(n-low)/(high-low);
  points=rows.map(r=>({x:span?8+(right-8)*(Date.parse(r.asOfDate+'T00:00:00Z')-start)/span:zone?right:400,y:y(r.price)}));
  const path=list=>list.map(p=>`${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' '), last=points.at(-1);
  $('#line').setAttribute('points',path(points));
  // Official and estimated prices are separate shapes. The estimate starts at the last official point.
  const ahead=estimates.map((e,i)=>({x:right+zone*(i+1)/estimates.length,y:y(e.price),low:y(e.low),high:y(e.high)}));points.push(...ahead);
  // Days before the US close are always last. Their fainter shapes start where the firmer ones end.
  const firm=estimates.filter(e=>!e.early).length, from={...last,low:last?.y,high:last?.y}, parts=[[from,...ahead.slice(0,firm)],[firm?ahead[firm-1]:from,...ahead.slice(firm)]];
  for(const [i,ids] of [['#estimate-path','#band'],['#early-path','#band-early']].entries()){
    const part=parts[i].length>1?parts[i]:[];
    $(ids[0]).setAttribute('points',path(part));$(ids[1]).setAttribute('points',path([...part.map(p=>({x:p.x,y:p.high})),...part.map(p=>({x:p.x,y:p.low})).reverse()]));
  }
  $('#early-key').hidden=firm===estimates.length;
  $('#zone').toggleAttribute('hidden',!zone);$('#zone').setAttribute('x',right);$('#zone').setAttribute('width',800-right);
  $('#zone-label').hidden=$('#chart-key').hidden=!zone;$('#zone-label').style.left=`calc((100% - 46px) * ${(right+800)/1600})`;$('.dates').style.paddingRight=zone?zone/8+'%':'';
  $('#chart-title').textContent=zone?'Published fund unit-price history, then estimates':'Published fund unit-price history';
  const {ticks,decimals}=axisTicks(low,high);
  $('#axis').replaceChildren(...ticks.map(n=>{const label=document.createElement('span');label.textContent=n.toFixed(decimals);label.style.top=y(n)/2.4+'%';return label;}));
  $('#grid').setAttribute('d',ticks.map(n=>`M0 ${y(n).toFixed(2)}H800`).join(' '));
  $('#date-start').textContent=date(rows[0].asOfDate); $('#date-end').textContent=date(rows.at(-1).asOfDate);
  $('#extent').textContent=rows.length>1?(range==='all'?'All':document.querySelector(`[data-range="${range}"]`).textContent)+' '+signed(change(rows.at(-1).price,rows[0].price).percent,2)+'%':'One observation in this range';
  for(const b of document.querySelectorAll('[data-range]'))b.setAttribute('aria-pressed',String(b.dataset.range===range));
  inspected=-1; inspect(rows.length-1);
}
function table() {
  const history=displayed.history, body=$('#history'); body.replaceChildren();
  for(let i=history.length-1;i>=(expanded?0:Math.max(0,history.length-7));i--) {
    const r=history[i], c=change(r.price,history[i-1]?.price), tr=document.createElement('tr');
    for(const text of [date(r.asOfDate),'$'+r.price.toFixed(4),c?signed(c.percent,2)+'%':'—']) { const td=document.createElement('td');td.textContent=text;tr.append(td); }
    tint(tr.lastElementChild,c);body.append(tr);
  }
  const toggle=$('#history-toggle');toggle.hidden=history.length<=7;toggle.textContent=expanded?'Show recent':`View all (${history.length})`;toggle.setAttribute('aria-expanded',String(expanded));
}
function render(data,cache) {
  displayed=data;expanded=false;const s=data.snapshot, previous=data.history.at(-2), c=change(s.price,previous?.price);
  $('#name').textContent=scheme.selectedOptions[0].textContent+' · '+fund.selectedOptions[0].textContent;
  $('#price').textContent='$'+s.price.toFixed(4);$('#price-date').textContent=date(s.asOfDate);$('#price-date').dateTime=s.asOfDate;
  $('#change').textContent=changeText(c);tint($('#change'),c);$('#change-date').textContent=previous?'since '+date(previous.asOfDate):'No earlier observation';
  $('#stale-badge').hidden=cache!=='stale'&&s.freshness!=='stale';
  $('#metadata').textContent=`Observation date: ${s.asOfDate}\nRetrieved: ${new Date(s.fetchedAt).toLocaleString('en-NZ',{timeZone:'Pacific/Auckland'})} (NZ time)\nD1 cache: ${cache}\nPublication freshness: ${s.freshness||'unchecked'}\nIdentity: unverified; alerts: disabled`;
  table();draw();result.hidden=false;
  message(cache==='stale'?'Refresh unavailable — showing stale data dated '+date(s.asOfDate)+'.':s.freshness==='stale'?'Prices are behind the expected publication date.':'','warning');
}
// Estimates come from the server and stay out of the official price, change figures and table.
// On the chart they are separate shapes in their own strip.
const NO_ESTIMATE = /:(defensive|nz-share|nz-bond|nz-cash)$/;
const money = n => '$'+n.toFixed(4), percent = n => (100*n).toFixed(2)+'%';
function trackRecord({afterClose:a,beforeClose:b,recent}) {
  const line=(s,when)=>`${s.inside} of ${s.count} ${when} fell inside the 95% range, missing by ${percent(s.averageMiss)} on average. No change would have missed by ${percent(s.noChangeMiss)}.`;
  $('#track-summary').textContent=[a.count&&line(a,'estimates made after the US close'),b.count&&line(b,'made before it')].filter(Boolean).join(' ')||'No tracked estimate has an official price to compare with yet.';
  $('#track').hidden=!recent.length;
  $('#track-rows').replaceChildren(...recent.map(r=>{const tr=document.createElement('tr');for(const text of [new Date(r.date+'T00:00Z').toLocaleDateString('en-NZ',{timeZone:'UTC',day:'numeric',month:'short'})+(r.beforeClose?', before close':''),money(r.estimate),money(r.official),signed(100*(r.estimate/r.official-1),2)+'%']){const td=document.createElement('td');td.textContent=text;tr.append(td);}return tr;}));
}
async function showEstimate(token,usable) {
  const box=$('#estimate'), line=$('#estimate-line'), details=$('#estimate-details'), today=$('#estimate-today'), series=displayed.snapshot.seriesId;
  box.hidden=!usable||NO_ESTIMATE.test(series);details.hidden=today.hidden=true;details.open=false;$('#estimate-range').textContent='';
  if(box.hidden)return;
  line.textContent='Loading the estimate…';
  try {
    const response=await fetch('/api/v1/estimates?series='+encodeURIComponent(series),{signal:AbortSignal.timeout(20000),cache:'no-store',credentials:'same-origin'});
    if(!response.ok)throw Error('Estimates unavailable');
    const data=await response.json();if(token!==sequence)return;
    const official=displayed.snapshot, days=data.estimates.filter(d=>d.date>official.asOfDate);
    if(data.series!==series||days.some(d=>![d.price,d.low,d.high].every(n=>Number.isFinite(n)&&n>0)))throw Error('Invalid estimates');
    trackRecord(data.track);details.hidden=false;
    const early=days.filter(d=>d.beforeClose).at(-1), next=days.filter(d=>!d.beforeClose).at(-1)||early, now=new Intl.DateTimeFormat('en-CA',{timeZone:'Pacific/Auckland',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    $('#estimate-days').replaceChildren();$('#estimate-accuracy').textContent='';
    if(!next){line.textContent='No new estimate yet.';return;}
    const price=document.createElement('strong');price.textContent=money(next.price);
    line.replaceChildren('Estimate for '+date(next.date)+': ',price,` (${signed(change(next.price,official.price).percent,2)}%)`);
    $('#estimate-range').textContent=`95% range ${money(next.low)} to ${money(next.high)}. Not an official or switch price.${next.beforeClose?' Much less certain until the US market closes.':''}`;
    if(early&&early!==next){today.hidden=false;today.textContent=`${early.date===now?'Today, ':''}${date(early.date)}: ${money(early.price)} (${money(early.low)} to ${money(early.high)}). Much less certain until the US market closes.`;}
    $('#estimate-days').replaceChildren(...days.map(d=>{const item=document.createElement('li');item.textContent=`${date(d.date)}: ${money(d.price)} (${money(d.low)} to ${money(d.high)}), worked out ${new Date(d.madeAt).toLocaleString('en-NZ',{timeZone:'Pacific/Auckland',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})}${d.beforeClose?', before the US close':''}`;return item;}));
    $('#estimate-accuracy').textContent=`Backtest: over ${next.tests} past days like ${date(next.date)}, the average miss was ${percent(next.averageError)}. No change missed by ${percent(next.noChangeError)}.`;
    estimates=days.map(d=>({asOfDate:d.date,price:d.price,low:d.low,high:d.high,early:d.beforeClose}));const at=inspected,latest=at===rows.length-1;draw();if(!latest)inspect(at);
  } catch { if(token===sequence)line.textContent='Estimate unavailable right now.'; }
}
async function load() {
  const token=++sequence;controller?.abort();controller=new AbortController();
  const current=controller,timer=setTimeout(()=>current.abort(),20000),series=fund.value;
  displayed=null;rows=[];points=[];plotted=[];estimates=[];inspected=-1;result.hidden=true;result.setAttribute('aria-busy','true');reload.disabled=true;reload.setAttribute('aria-busy','true');message('Loading fund prices…');
  try {
    const response=await fetch('/api/v1/fund?series='+encodeURIComponent(series),{signal:current.signal,cache:'no-store',credentials:'same-origin'});
    if(token!==sequence)return;const body=await response.json();if(token!==sequence)return;
    if(response.ok){render(validateFundView(body,series),body.cache?.state||'unknown');showEstimate(token,body.cache?.state!=='stale'&&body.snapshot.freshness!=='stale');}
    else if(response.status===503&&body.cache?.state==='stale'&&body.lastSuccessful){render(validateFundView(body.lastSuccessful,series),'stale');showEstimate(token,false);}
    else message(response.status===404?'Fund preview is not enabled on this deployment.':`Fund prices unavailable (HTTP ${response.status}). Try Refresh.`,'error');
  } catch { if(token===sequence){displayed=null;result.hidden=true;message('Fund prices could not be loaded or validated. Try Refresh.','error');} }
  finally { clearTimeout(timer);if(token===sequence){reload.disabled=false;reload.setAttribute('aria-busy','false');result.setAttribute('aria-busy','false');} }
}
scheme.addEventListener('change',()=>{const slug=fund.value.split(':').at(-1);populate(`simplicity:${scheme.value}:${slug}`);remember();load();});
fund.addEventListener('change',()=>{remember();load();});reload.addEventListener('click',load);
$('#range').addEventListener('click',event=>{const b=event.target.closest('button[data-range]');if(b){range=b.dataset.range;remember();draw();}});
$('#history-toggle').addEventListener('click',()=>{expanded=!expanded;table();});
chart.addEventListener('keydown',event=>{if(!rows.length||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();inspect(event.key==='Home'?0:event.key==='End'?plotted.length-1:inspected+(event.key==='ArrowLeft'?-1:1));});
function pointer(event) { if(!rows.length)return;const box=chart.getBoundingClientRect(),x=(event.clientX-box.left)*800/box.width;let nearest=0;for(let i=1;i<points.length;i++)if(Math.abs(points[i].x-x)<Math.abs(points[nearest].x-x))nearest=i;inspect(nearest); }
chart.addEventListener('pointerdown',event=>{chart.focus({preventScroll:true});pointer(event);});
// Scrolling the chart under a resting mouse also sends pointermove. Only a real move may change the inspected day.
let resting='';
addEventListener('pointermove',event=>{const at=event.clientX+','+event.clientY,moved=at!==resting;resting=at;if(moved&&chart.contains(event.target)&&(event.pointerType!=='touch'||event.buttons===1))pointer(event);});
load();
