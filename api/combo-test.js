const crypto=require('node:crypto');
const ORIGIN='https://prolink-ynot7.vercel.app';
const OFFER={id:'prolink-demo-combo-v1',title:'Málaga Night Combo — TEST',price:2000,currency:'eur',stops:[{name:'Demo Bar',inclusion:'Entry + 1 drink'},{name:'Demo Club',inclusion:'Entry + 1 drink'}]};
const key=()=>String(process.env.PROLINK_STRIPE_TEST_SECRET_KEY||'');
const ready=()=>/^(sk|rk)_test_[A-Za-z0-9_]+$/.test(key());
async function stripe(path,params){const r=await fetch('https://api.stripe.com/v1/'+path,{method:params?'POST':'GET',headers:{Authorization:'Bearer '+key(),...(params?{'Content-Type':'application/x-www-form-urlencoded'}:{})},...(params?{body:new URLSearchParams(params)}:{}),signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('Stripe request failed');return r.json()}
module.exports=async(req,res)=>{
res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
const action=req.query.action;
try{
if(req.method==='GET'&&action==='offer')return res.status(200).json({offer:OFFER,configured:ready(),test:true});
if(!ready())return res.status(503).json({error:'Stripe test credentials are not configured. Live keys are never accepted.'});
if(req.method==='POST'&&action==='checkout'){
if(req.headers.origin!==ORIGIN)return res.status(403).json({error:'Invalid origin'});
const s=await stripe('checkout/sessions',{mode:'payment','line_items[0][price_data][currency]':'eur','line_items[0][price_data][unit_amount]':String(OFFER.price),'line_items[0][price_data][product_data][name]':OFFER.title,'line_items[0][price_data][product_data][description]':'Demo Bar and Demo Club. Test only; not valid for entry.','line_items[0][quantity]':'1','payment_method_types[0]':'card','metadata[prolink_offer]':OFFER.id,success_url:ORIGIN+'/combo-test.html?session_id={CHECKOUT_SESSION_ID}',cancel_url:ORIGIN+'/combo-test.html?cancelled=1'});
if(s.livemode!==false||!/^cs_test_/.test(s.id)||!/^https:\/\/checkout\.stripe\.com\//.test(s.url||''))throw Error('Unexpected checkout response');return res.status(200).json({url:s.url});
}
if(req.method==='GET'&&action==='ticket'){
const id=String(req.query.session_id||'');if(!/^cs_test_[a-zA-Z0-9_]{10,250}$/.test(id))return res.status(400).json({error:'Invalid test session'});
const s=await stripe('checkout/sessions/'+encodeURIComponent(id));
if(s.livemode!==false||s.metadata?.prolink_offer!==OFFER.id||s.mode!=='payment'||s.currency!=='eur'||s.amount_total!==OFFER.price)return res.status(404).json({error:'No matching PROLINK test purchase'});
if(s.status!=='complete'||s.payment_status!=='paid')return res.status(409).json({error:'Test payment not confirmed'});
return res.status(200).json({test:true,paid:true,offer:OFFER,tickets:OFFER.stops.map((v,i)=>({venue:v.name,code:'TEST-'+crypto.createHmac('sha256',key()).update(id+':'+i).digest('hex').slice(0,24).toUpperCase()}))});
}
return res.status(405).json({error:'Unsupported action'});
}catch(e){return res.status(502).json({error:'Test checkout service unavailable. No ticket was issued.'})}
};