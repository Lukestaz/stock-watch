// One shared request: the search box and the card names both need this 1.3 MB file.
export const catalog=fetch('./catalog.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('Catalogue unavailable');return r.json();}).then(d=>Array.isArray(d.assets)?d.assets:[]).catch(()=>[]);
