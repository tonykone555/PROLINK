// Promoter-only account API. No demo roles are trusted for authentication.
const crypto = require('node:crypto');
const ORIGIN='https://prolink-ynot7.vercel.app';
const HOME=ORIGIN+'/promoter.html';
const CALLBACK=ORIGIN+'/api/promoter-callback';
const ACCESS='__Host-pl_access', REFRESH='__Host-pl_refresh', VERIFIER='__Host-pl_verifier';
const CITIES=['Málaga','Marbella','Fuengirola','Torremolinos','Benalmádena','Estepona'];
function config(){
  let url=String(process.env.PROLINK_SUPABASE_URL||'').replace(/\/$/,'');
  let key=String(process.env.PROLINK_SUPABASE_PUBLISHABLE_KEY||'');
  if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))return null;
  return {url,key};
}
function cookie(name,value,age){return name+'='+encodeURIComponent(value)+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax'}
function readCookies(req){let out={};for(const part of String(req.headers.cookie||'').split(';')){let i=part.indexOf('=');if(i<1)continue;try{out[part.slice(0,i).trim()]=decodeURIComponent(part.slice(i+1))}catch{}}return out}
function setCookies(res,...values){res.setHeader('Set-Cookie',[...(res.getHeader('Set-Cookie')||[]),...values])}
function clear(res){setCookies(res,cookie(ACCESS,'',0),cookie(REFRESH,'',0),cookie(VERIFIER,'',0))}
function json(res,status,body){res.status(status).json(body)}
function redirect(res,url){res.status(303).setHeader('Location',url);res.end()}
async function request(cfg,path,opts={}){
  const headers={apikey:cfg.key,'Content-Type':'application/json',...(opts.headers||{})};
  if(opts.token)headers.Authorization='Bearer '+opts.token;
  const r=await fetch(cfg.url+path,{method:opts.method||'GET',headers,body:opts.body===undefined?undefined:JSON.stringify(opts.body),signal:AbortSignal.timeout(12000),redirect:'error'});
  let data=null;try{data=await r.json()}catch{}
  return {status:r.status,ok:r.ok,data};
}
function storeSession(res,data){if(!data?.access_token||!data?.refresh_token)throw Error('Missing session');setCookies(res,cookie(ACCESS,data.access_token,Math.max(60,Math.min(86400,Number(data.expires_in)||3600))),cookie(REFRESH,data.refresh_token,60*60*24*30))}
async function googleEnabled(cfg){const r=await request(cfg,'/auth/v1/settings');if(!r.ok)throw Error('Authentication settings unavailable');return r.data?.external?.google===true}
async function verifiedUser(req,res,cfg){
  let c=readCookies(req),token=c[ACCESS],u=token?await request(cfg,'/auth/v1/user',{token}):{status:401,ok:false};
  if(!u.ok&&[401,403].includes(u.status)&&c[REFRESH]){
    const refresh=await request(cfg,'/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:c[REFRESH]}});
    if(!refresh.ok){if([400,401,403].includes(refresh.status)){clear(res);return null}throw Error('Auth unavailable')}
    storeSession(res,refresh.data);token=refresh.data.access_token;u=await request(cfg,'/auth/v1/user',{token});
  }
  if(!u.ok){if([401,403].includes(u.status)){clear(res);return null}throw Error('Auth unavailable')}
  const user=u.data;
  if(!user?.id||!user.identities?.some(i=>i.provider==='google')){clear(res);return null}
  return {token,user};
}
function validateProfile(input){
  if(!input||typeof input!=='object')return null;
  let display_name=typeof input.display_name==='string'?input.display_name.trim():'',city=input.city,languages=typeof input.languages==='string'?input.languages.trim():'',bio=typeof input.bio==='string'?input.bio.trim():'',availability=input.availability;
  if(!display_name||display_name.length>80||!CITIES.includes(city)||!languages||languages.length>120||bio.length>500||!['Flexible','Weekdays','Weekends','Evenings'].includes(availability))return null;
  return {display_name,city,languages,bio,availability,updated_at:new Date().toISOString()};
}
module.exports=async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
  const action=String(req.query.action||'session'),cfg=config();
  if(req.method!=='GET'&&req.method!=='POST')return json(res,405,{error:'Method not allowed'});
  if(req.method==='POST'&&req.headers.origin!==ORIGIN)return json(res,403,{error:'Origin not allowed'});
  if(!cfg){if(action==='start'||action==='callback')return redirect(res,HOME+'?status=setup');return json(res,503,{configured:false,error:'Google sign-in is not configured yet.'})}
  try{
    if(action==='start'&&req.method==='GET'){
      if(!await googleEnabled(cfg))return redirect(res,HOME+'?status=setup');
      const verifier=crypto.randomBytes(48).toString('base64url'),challenge=crypto.createHash('sha256').update(verifier).digest('base64url');
      setCookies(res,cookie(VERIFIER,verifier,600));
      const params=new URLSearchParams({provider:'google',redirect_to:CALLBACK,code_challenge:challenge,code_challenge_method:'s256',scopes:'email profile'});
      return redirect(res,cfg.url+'/auth/v1/authorize?'+params.toString());
    }
    if(action==='callback'&&req.method==='GET'){
      const verifier=readCookies(req)[VERIFIER],code=typeof req.query.code==='string'?req.query.code:'';
      setCookies(res,cookie(VERIFIER,'',0));
      if(!verifier||!code||req.query.error)return redirect(res,HOME+'?status=cancelled');
      const exchange=await request(cfg,'/auth/v1/token?grant_type=pkce',{method:'POST',body:{auth_code:code,code_verifier:verifier}});
      if(!exchange.ok)return redirect(res,HOME+'?status=failed');
      storeSession(res,exchange.data);return redirect(res,HOME);
    }
    if(action==='logout'&&req.method==='POST'){
      const auth=await verifiedUser(req,res,cfg);
      if(auth){const r=await request(cfg,'/auth/v1/logout?scope=local',{method:'POST',token:auth.token});if(!r.ok&&r.status!==401)return json(res,502,{error:'Could not revoke session. Try again.'})}
      clear(res);return json(res,200,{ok:true});
    }
    if(action!=='session'&&action!=='profile')return json(res,404,{error:'Not found'});
    const auth=await verifiedUser(req,res,cfg);
    if(!auth){if(action==='session'&&req.method==='GET'){const enabled=await googleEnabled(cfg);return json(res,200,{configured:enabled,googleEnabled:enabled,authenticated:false,setup:enabled?'ready':'google_provider_disabled'})}return json(res,401,{authenticated:false})}
    const {user,token}=auth;
    if(action==='session'&&req.method==='GET'){
      const p=await request(cfg,'/rest/v1/prolink_promoter_profiles?user_id=eq.'+encodeURIComponent(user.id)+'&select=display_name,city,languages,bio,availability',{token});
      if(!p.ok)return json(res,503,{configured:true,authenticated:true,error:'Profile database is not ready.'});
      return json(res,200,{configured:true,authenticated:true,account:{email:user.email||'',name:String(user.user_metadata?.full_name||user.user_metadata?.name||'').slice(0,80)},profile:p.data?.[0]||null});
    }
    if(action==='profile'&&req.method==='POST'){
      let input=req.body;if(typeof input==='string'){try{input=JSON.parse(input)}catch{return json(res,400,{error:'Invalid profile'})}}
      const profile=validateProfile(input);if(!profile)return json(res,400,{error:'Check your name, city, languages and availability.'});
      const p=await request(cfg,'/rest/v1/prolink_promoter_profiles?on_conflict=user_id',{method:'POST',token,headers:{Prefer:'resolution=merge-duplicates,return=representation'},body:{...profile,user_id:user.id}});
      if(!p.ok)return json(res,503,{error:'Could not save your profile. Database setup may be incomplete.'});
      return json(res,200,{ok:true,profile});
    }
    return json(res,405,{error:'Method not allowed'});
  }catch{if(action==='callback'||action==='start')return redirect(res,HOME+'?status=failed');return json(res,503,{error:'Account service temporarily unavailable.'})}
};
