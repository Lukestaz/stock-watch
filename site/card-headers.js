import {catalog} from './catalog.mjs';
import {addToggle,paintExpanded} from './card-expand.js';
const root=document.querySelector('#cards');
const listingNames=new Map();
const style=document.createElement('style');
style.textContent=`.stock-heading{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:baseline;gap:2px 12px}.stock-heading h2{font-size:1.35rem;line-height:1.3;margin:0;letter-spacing:.03em;white-space:nowrap}.stock-value{font-size:1.45rem;line-height:1.3;font-weight:650;color:#f5f8ff;font-variant-numeric:tabular-nums;text-align:right}.stock-listing-name,.stock-price-time{font-size:.78rem;line-height:1.4;color:#b5c4da;margin:0}.stock-listing-name{grid-column:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.expanded .stock-listing-name{white-space:normal}.stock-price-time{grid-column:2;text-align:right;white-space:nowrap}.stock-goal{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:10px 0 0}.stock-target{color:#ffcf7b;font-variant-numeric:tabular-nums;white-space:nowrap;font-size:.85rem}.stock-proximity{font-size:.85rem;color:#c8d6e8;margin:0;font-variant-numeric:tabular-nums}.stock-proximity.near{color:#ffcf7b}.stock-proximity.reached{color:#8ae9cc}@media(max-width:520px){.expanded .stock-listing-name,.expanded .stock-price-time{grid-column:1/-1;text-align:left}}.stock-update-error{font-size:.8rem;color:#ffca9b;margin:6px 0 0}`;
document.head.append(style);
function element(tag,text,cls){const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e;}
// The share class is in the ticker, so the line names the company. The full listing stays in the tooltip.
const company=name=>name.replace(/[,\s]+(class [a-z]\s+)?(common stock|common shares?|ordinary shares?)\b.*$/i,'')||name;
function addListingName(row,symbol){const name=listingNames.get(symbol);if(!name||row.querySelector('.stock-listing-name'))return;const line=element('p',company(name),'stock-listing-name');line.title=name;row.append(line);}
catalog.then(assets=>{for(const asset of assets){if(typeof asset.symbol!=='string'||typeof asset.name!=='string')continue;const symbol=asset.symbol.trim().toUpperCase(),name=asset.name.trim();if(name&&name!==symbol)listingNames.set(symbol,name);}for(const row of root.querySelectorAll('.stock-heading'))addListingName(row,row.querySelector('h2')?.textContent);});
const nz=(date,options)=>new Intl.DateTimeFormat('en-NZ',{timeZone:'Pacific/Auckland',...options}).format(date);
function readableDate(timestamp,daily){
 const date=new Date(timestamp||NaN);if(!Number.isFinite(date.getTime()))return daily?'Last close':'Awaiting data';
 if(daily){const day=new Date(timestamp.slice(0,10)+'T12:00:00Z');return 'Last close · '+nz(day,{day:'numeric',month:'short',...(day.getUTCFullYear()!==new Date().getUTCFullYear()?{year:'numeric'}:{}),timeZone:'UTC'})+' US';}
 const day={day:'numeric',month:'short'},today=nz(date,{dateStyle:'short'})===nz(new Date(),{dateStyle:'short'});
 return 'Delayed · '+nz(date,{...(today?{}:day),hour:'numeric',minute:'2-digit',hour12:true});
}
const zone=date=>nz(date,{timeZoneName:'short'}).split(' ').at(-1);
function enhance(){
 for(const card of root.querySelectorAll('article')){
  if(card.dataset.headerEnhanced)continue;
  const heading=card.querySelector('h2'),quote=card.querySelector('.price');
  if(!heading||!quote)continue;
  const headingText=heading.textContent,quoteText=quote.textContent;
  const symbol=headingText.split(' · ')[0];
  const targetMatch=headingText.match(/\$([\d,.]+)/),priceMatch=quoteText.match(/\$([\d,.]+)/);
  if(!targetMatch)continue;
  const target=Number(targetMatch[1].replaceAll(',','')),price=priceMatch?Number(priceMatch[1].replaceAll(',','')):null;
  const daily=quoteText.startsWith('Last available daily close');
  let timestamp='',failed=false;
  for(const p of [...card.children].filter(n=>n.tagName==='P')){
   const text=p.textContent;
   if(text.startsWith('Market-data timestamp ')){timestamp=text.slice('Market-data timestamp '.length).split(' · ')[0];p.remove();}
   else if(text.startsWith('Intraday monitor:')){failed=/failed|error/i.test(text);p.remove();}
   else if(text.startsWith('Historical/stale observation')||text==='No validated timestamp')p.remove();
  }
  const format=n=>'$'+n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  const row=element('div','','stock-heading');heading.textContent=symbol;heading.replaceWith(row);row.append(heading,element('span',price!==null?format(price):'—','stock-value'));addListingName(row,symbol);
  const when=element('p',readableDate(timestamp,daily),'stock-price-time');if(!daily&&Number.isFinite(Date.parse(timestamp)))when.append(element('span',' '+zone(new Date(timestamp)),'time-zone'));row.append(when);addToggle(card,symbol);
  const goal=element('div','','stock-goal'),badge=element('div','','stock-target'),distance=price===null?null:(price/target-1)*100;badge.append(element('span','Target '+format(target)));
  goal.append(badge,element('p',distance===null?'Awaiting price':Math.abs(distance)<.05?'At target':Math.abs(distance).toFixed(1)+'% '+(distance<0?'below':'above'),'stock-proximity'+(distance===null?'':distance<=0?' reached':distance<=5?' near':'')));
  const alert=card.querySelector('.card-alert');if(alert)goal.append(alert);
  row.after(goal);quote.remove();
  if(failed)goal.after(element('p','Update failed','stock-update-error'));
  card.dataset.headerEnhanced='true';
 }
 paintExpanded();
}
new MutationObserver(enhance).observe(root,{childList:true});enhance();
