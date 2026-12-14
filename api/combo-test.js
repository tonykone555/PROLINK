const crypto=require('node:crypto');
const ORIGIN='https://prolink-ynot7.vercel.app', MARK='prolink-combo-test-v2';
const LEGACY_SAMPLE={id:'prolink-demo-combo-v1',title:'Málaga Night Combo — TEST',price:2000,currency:'eur',date:'',terms:'Sample only',stops:[{name:'Demo Bar',share:1000,drink:'drink'},{name:'Demo Club',share:1000,drink:'drink'}]};
const SAMPLE={id:'prolink-demo-combo-v2',title:'Málaga Night Combo — TEST',price:2000,currency:'eur',date:'',terms:'Illustrative offer using directory venues. No venue partnership or entry entitlement is implied.',stops:[{name:'Sala Premier Centro',share:700,drink:'drink'},{name:'Sala Gold',share:1300,drink:'drink'}]};
const isSample=id=>id===SAMPLE.id||id===LEGACY_SAMPLE.id;
const key=()=>String(process.env.PROLINK_STRIPE_TEST_SECRET_KEY||'');
const ready=()=>/^(sk|rk)_test_[A-Za-z0-9_]+$/.test(key());
const fail=(status,message)=>Object.assign(Error(message),{status});
const productID=v=>/^prod_[A-Za-z0-9]{6,40}$/.test(v);
function short(v,n){return typeof v==='string'?v.trim().slice(0,n):''}
function clean(v){const title=short(v?.title,80),date=short(v?.date,10),terms=short(v?.terms,450),stops=v?.stops;
if(!title||!Array.isArray(stops)||stops.length<1||stops.length>4||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z')))throw fail(400,'Enter a name, valid night and one to four venues.');
const a=stops.map(x=>({name:short(x?.name,90),share:x?.share,drink:short(x?.drink,20)}));
if(a.some(x=>!x.name||!Number.isSafeInteger(x.share)||x.share<50||x.share>50000||!['beer','drink','entry'].includes(x.drink))||new Set(a.map(x=>x.name.toLowerCase())).size!==a.length)throw fail(400,'Choose distinct venues and valid prices (minimum €0.50 each).');
return {title,date,terms,stops:a,price:a.reduce((n,x)=>n+x.share,0),currency:'eur'};}
function meta(o){const m={pl_marker:MARK,pl_title:o.title,pl_date:o.date||'',pl_terms:o.terms||'',pl_amount:String(o.price),pl_count:String(o.stops.length)};o.stops.forEach((v,i)=>m['pl_stop_'+i]=JSON.stringify(v));return m}
function decode(m,id){if(m?.pl_marker!==MARK)throw fail(404,'Combo not found');const n=Number(m.pl_count);if(!Number.isInteger(n)||n<1||n>4)throw fail(404,'Invalid offer');
let o;try{o=clean({title:m.pl_title,date:m.pl_date,terms:m.pl_terms,stops:Array.from({length:n},(_,i)=>JSON.parse(m['pl_stop_'+i]))})}catch{throw fail(404,'Invalid offer')};if(o.price!==Number(m.pl_amount))throw fail(404,'Invalid offer price');return {...o,id}}
function setMeta(params,m){for(const [k,v] of Object.entries(m))params['metadata['+k+']']=v;return params}
async function stripe(path,params){const r=await fetch('https://api.stripe.com/v1/'+path,{method:params?'POST':'GET',headers:{Authorization:'Bearer '+key(),...(params?{'Content-Type':'application/x-www-form-urlencoded'}:{})},...(params?{body:new URLSearchParams(params)}:{}),signal:AbortSignal.timeout(12000)});if(!r.ok)throw fail(502,'Stripe test request failed. Check test key permissions.');return r.json()}
async function account(req){let token;for(const part of String(req.headers.cookie||'').split(';')){let i=part.indexOf('=');if(i>0&&part.slice(0,i).trim()==='__Host-pl_access'){try{token=decodeURIComponent(part.slice(i+1))}catch{}}}if(!token)throw fail(401,'Sign in to PROLINK before creating a test link.');
const url=String(process.env.PROLINK_SUPABASE_URL||'').replace(/\/$/,''),apikey=String(process.env.PROLINK_SUPABASE_PUBLISHABLE_KEY||'');if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)||!apikey)throw fail(503,'Account service unavailable.');
const r=await fetch(url+'/auth/v1/user',{headers:{apikey,Authorization:'Bearer '+token},signal:AbortSignal.timeout(8000)});if(!r.ok)throw fail(401,'Sign in again before creating a test link.');const u=await r.json();if(!u.id)throw fail(401,'Sign in required.');return u.id}
async function offer(id){if(!id||id===SAMPLE.id)return SAMPLE;if(id===LEGACY_SAMPLE.id)return LEGACY_SAMPLE;if(!productID(id))throw fail(404,'Combo not found');if(!ready())throw fail(503,'Stripe test key not connected.');const p=await stripe('products/'+encodeURIComponent(id));if(p.livemode!==false||p.active!==true)throw fail(404,'Test combo unavailable');return decode(p.metadata,p.id)}
const urlFor=id=>ORIGIN+'/combo-test.html'+(id===SAMPLE.id?'':'?o='+encodeURIComponent(id));
module.exports=async(req,res)=>{
res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');const action=req.query.action;
try{
if(req.method==='GET'&&action==='offer')return res.status(200).json({offer:await offer(String(req.query.o||'')),configured:ready(),test:true});
if(!ready())throw fail(503,'Stripe test credentials are not configured. Live keys are never accepted.');
if(req.method==='GET'&&action==='health'){const b=await stripe('balance');if(b.livemode!==false)throw fail(502,'Stripe test mode could not be verified');return res.status(200).json({connected:true,test:true})}
if(req.method==='POST'&&req.headers.origin!==ORIGIN)throw fail(403,'Invalid origin');
if(req.method==='POST'&&action==='create'){
const owner=await account(req);let body=req.body;if(typeof body==='string'){try{body=JSON.parse(body)}catch{throw fail(400,'Invalid request')}};const o=clean(body);
const p=await stripe('products',setMeta({name:'TEST · '+o.title,description:'PROLINK test offer — not valid for entry'},{...meta(o),pl_creator:owner}));
if(p.livemode!==false||!productID(p.id))throw fail(502,'Unexpected Stripe response');
return res.status(200).json({test:true,offer:{...o,id:p.id},url:urlFor(p.id)});
}
if(req.method==='POST'&&action==='checkout'){
const o=await offer(String(req.query.o||''));const m=isSample(o.id)?{prolink_offer:o.id}:{...meta(o),prolink_offer:o.id};
const s=await stripe('checkout/sessions',setMeta({mode:'payment','line_items[0][price_data][currency]':'eur','line_items[0][price_data][unit_amount]':String(o.price),'line_items[0][price_data][product_data][name]':'TEST · '+o.title,'line_items[0][price_data][product_data][description]':o.stops.map(x=>x.name).join(' / ')+' — test only, not valid for entry','line_items[0][quantity]':'1','payment_method_types[0]':'card',success_url:ORIGIN+'/combo-test.html?session_id={CHECKOUT_SESSION_ID}',cancel_url:urlFor(o.id)+(o.id===SAMPLE.id?'?':'&')+'cancelled=1'},m));
if(s.livemode!==false||!/^cs_test_/.test(s.id)||!/^https:\/\/checkout\.stripe\.com\//.test(s.url||''))throw fail(502,'Unexpected checkout response');return res.status(200).json({url:s.url});
}
if(req.method==='GET'&&action==='ticket'){
const id=String(req.query.session_id||'');if(!/^cs_test_[a-zA-Z0-9_]{10,250}$/.test(id))throw fail(400,'Invalid test session');
const s=await stripe('checkout/sessions/'+encodeURIComponent(id));const oid=s.metadata?.prolink_offer;
if(s.livemode!==false||s.mode!=='payment'||s.currency!=='eur'||(!productID(String(oid))&&!isSample(oid)))throw fail(404,'No matching PROLINK test purchase');
const o=oid===SAMPLE.id?SAMPLE:oid===LEGACY_SAMPLE.id?LEGACY_SAMPLE:decode(s.metadata,oid);
if(s.amount_total!==o.price)throw fail(404,'Payment amount mismatch');
if(s.status!=='complete'||s.payment_status!=='paid')throw fail(409,'Test payment not confirmed');
return res.status(200).json({test:true,paid:true,offer:o,tickets:o.stops.map((v,i)=>({venue:v.name,code:'TEST-'+crypto.createHmac('sha256',key()).update(id+':'+i).digest('hex').slice(0,24).toUpperCase()}))});
}
throw fail(405,'Unsupported action');
}catch(e){return res.status(e.status||502).json({error:e.status?e.message:'Test checkout service unavailable. No ticket was issued.'})}
};