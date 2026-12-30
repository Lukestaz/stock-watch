// One card at a time can fill the grid's width, with a taller chart and the chart tools.
const root=document.querySelector('#cards');let expanded=null;
const style=document.createElement('style');style.textContent=`.card-toggle{display:inline-flex;align-items:center;gap:8px;position:relative;font:inherit;letter-spacing:inherit;color:inherit;text-align:left}body .card-toggle,body .card-toggle:hover:not(:disabled),body .card-toggle:active:not(:disabled){background:none;border:0;box-shadow:none;padding:0;min-height:0}.card-toggle::after{content:'';position:absolute;inset:-10px -8px}.card-toggle svg{width:15px;height:15px;flex:none;fill:none;stroke:#8fa3bd;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.card-toggle:hover svg,article:not(.expanded):hover .card-toggle svg{stroke:#72e0c0}@media(hover:hover){#cards article:not(.expanded){cursor:pointer;transition:border-color .12s}#cards article:not(.expanded):hover{border-color:#526984}#cards .expanded .stock-heading{cursor:pointer}}.inline-target-form{cursor:auto}#cards .expanded{grid-column:1/-1;scroll-margin-top:12px;padding-bottom:18px}.chart-options{display:none}.expanded .chart-options{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;border-top:1px solid #30425a;padding-top:12px}.expanded .chart-options p{margin:0}#cards article:not(.expanded) .local-alert-status,#cards article:not(.expanded) .time-zone{display:none}body .chart:focus:not(:focus-visible){outline:none}body .expanded .chart{height:clamp(260px,52vh,520px)}::view-transition-group(*){animation-duration:.24s;animation-timing-function:cubic-bezier(.2,.8,.2,1)}@media(prefers-reduced-motion:reduce){#cards article{transition:none}}`;document.head.append(style);
const PATHS={open:'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',close:'M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7'};
const cards=()=>[...root.querySelectorAll('article')],symbolOf=card=>card.dataset.symbol;
function paint(){
 const all=cards();if(all.length&&!all.some(c=>symbolOf(c)===expanded))expanded=null;
 const at=all.findIndex(c=>symbolOf(c)===expanded),columns=getComputedStyle(root).gridTemplateColumns.split(' ').filter(w=>parseFloat(w)>0).length||1,rowStart=at-at%columns;
 // The enlarged card takes over the row it was in, and its neighbours move below it.
 for(const [i,card] of all.entries()){const open=i===at,button=card.querySelector('.card-toggle');card.classList.toggle('expanded',open);card.style.order=at<0?'':String(open?2*rowStart-1:2*i);if(!button)continue;button.setAttribute('aria-expanded',String(open));button.title=open?'Shrink card':'Enlarge card';button.querySelector('path').setAttribute('d',PATHS[open?'close':'open']);}
}
function setExpanded(symbol,focus=false){
 const subject=symbol??expanded;
 // Focus now. The change below can run a frame later, by when focus may have moved on.
 if(focus)cards().find(c=>symbolOf(c)===subject)?.querySelector('.card-toggle').focus({preventScroll:true});
 const change=()=>{expanded=symbol;paint();const card=cards().find(c=>symbolOf(c)===subject);if(!card)return;const box=card.getBoundingClientRect();if(box.top<0||box.bottom>innerHeight)card.scrollIntoView({block:box.height>innerHeight||box.top<0?'start':'nearest'});};
 if(!document.startViewTransition||matchMedia('(prefers-reduced-motion:reduce)').matches)return change();
 const names=on=>{for(const [i,c] of cards().entries())c.style.viewTransitionName=on?'card-'+i:'';};names(true);const move=document.startViewTransition(change);move.ready.catch(()=>{});move.finished.finally(()=>names(false));
}
const toggle=(card,focus)=>setExpanded(symbolOf(card)===expanded?null:symbolOf(card),focus);
export function addToggle(card,symbol){
 card.dataset.symbol=symbol;const heading=card.querySelector('h2'),button=document.createElement('button');button.type='button';button.className='card-toggle';button.textContent=symbol;
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.append(document.createElementNS(ns,'path'));button.append(svg);button.onclick=()=>toggle(card,true);heading.replaceChildren(button);
}
export {paint as paintExpanded};
let pointer='mouse';root.addEventListener('pointerdown',e=>{pointer=e.pointerType;});
root.addEventListener('click',e=>{
 const card=e.target.closest('article');if(!card||e.target.closest('button,a,input,label,form,.chart-options')||String(getSelection()))return;
 if(card.classList.contains('expanded')){if(e.target.closest('.stock-heading'))toggle(card);return;}
 // A tap on the chart reads a day. A mouse already does that by hovering, so its click can enlarge.
 if(e.target.closest('svg.chart')&&pointer!=='mouse')return;toggle(card);
});
document.addEventListener('keydown',e=>{if(e.key!=='Escape'||e.defaultPrevented||!expanded||e.target.closest('input,textarea,dialog,details[open]'))return;e.preventDefault();setExpanded(null,true);});
let columnsWidth=0;new ResizeObserver(([entry])=>{if(expanded&&entry.contentRect.width!==columnsWidth)paint();columnsWidth=entry.contentRect.width;}).observe(root);
