// Optional Jooble publisher API. Requires a valid authorised API key.
import {writeFile} from 'node:fs/promises';
const key=process.env.JOOBLE_API_KEY;
if(!key){console.error('JOOBLE_API_KEY missing; leaving feed unchanged.');process.exit(1)}
const cities=['Málaga','Marbella','Fuengirola','Torremolinos','Benalmádena','Estepona'];
const queries=['camarero extra días sueltos','eventos montaje puntual','promotor campaña días','limpieza extras','mozo almacén días sueltos'];
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const plain=s=>String(s||'').replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/\s+/g,' ').trim();
const short=/(d[ií]as sueltos|d[ií]as puntuales|servicios? extras?|turnos? puntuales?|eventos?|refuerzo|sustituci[oó]n|campa[nñ]a|incorporaci[oó]n inmediata|temporal)/i;
const today=new Date().toISOString().slice(0,10);
let jobs=new Map(),failures=0,successful=0,received=0;
for(const city of cities)for(const keywords of queries){
  try{
    const r=await fetch('https://es.jooble.org/api/'+encodeURIComponent(key),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({keywords,location:city+', España',radius:'8',page:1}),signal:AbortSignal.timeout(20000)});
    if(!r.ok){console.error('Jooble HTTP status:',r.status);failures++;if([401,403,429].includes(r.status))throw Object.assign(new Error('API authorization or quota failure'),{stop:true});continue}
    const data=await r.json();
    if(!Array.isArray(data.jobs))throw Error('Unexpected API response');
    successful++;received+=data.jobs.length;
    for(const j of data.jobs||[]){
      const title=plain(j.title),description=plain(j.snippet),location=plain(j.location),updated=String(j.updated||'').slice(0,10);
      if(!title||!norm(location).includes(norm(city))||!short.test(title+' '+description+' '+String(j.type||'')))continue;
      if(!/^\d{4}-\d{2}-\d{2}$/.test(updated)||Date.now()-Date.parse(updated)>7*86400000)continue;
      let url;try{url=new URL(j.link);if(url.protocol!=='https:')continue}catch{continue}
      const id='jooble-'+String(url.pathname.match(/\/jdp\/(-?\d+)/)?.[1]||url.href);
      const old=jobs.get(id);
      if(old){if(!old.cities.includes(city))old.cities.push(city);continue}
      const category=/camarer|cocina|hotel|restaur/i.test(title)?'Hospitality':/limpieza/i.test(title)?'Cleaning':/promotor|azafat|merchand/i.test(title)?'Promotion':/montaje|evento/i.test(title)?'Events':/almac|mozo|carga/i.test(title)?'Logistics':'Other';
      jobs.set(id,{id,title,company:plain(j.company)||'Not stated',cities:[city],location,category,type:'Short-term lead · confirm duration',dates:[],hours:'Confirm with employer',pay:plain(j.salary)||'Not stated',summary:description.slice(0,180),description:description.slice(0,1200),sourceType:plain(j.type),source:'Jooble',url:url.href,checkedAt:today,updated,status:'Availability and shift date to confirm'});
    }
  }catch(e){if(e.stop){console.error('Jooble authentication/quota issue; previous feed retained.');process.exit(1)}failures++}
  await new Promise(r=>setTimeout(r,250));
}
if(failures){console.error('Incomplete API refresh; previous feed retained.');process.exit(1)}
const path='missions-jooble.json';
await writeFile(path,JSON.stringify({updatedAt:today,sourceStatus:'Jooble API refresh completed',jobs:[...jobs.values()]},null,2)+'\n');
console.log('Jooble successful requests:',successful,'; raw jobs:',received,'; eligible distinct jobs:',jobs.size);
for(const city of cities) console.log(city+': '+[...jobs.values()].filter(j=>j.cities.includes(city)).length);
