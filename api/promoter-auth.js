// Account onboarding API. Account type is a requested profile type, never a grant of venue privileges.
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
const PROFILE_FIELDS='account_type,display_name,city,languages,bio,availability,experience,skills,business_name,business_address,business_position,business_email,website,contact_phone,expected_pay_cents,expected_pay_basis,preferred_payment';
const ACCOUNT_TYPES=['club','promoter','waiter'];
function validateProfile(input){
  if(!input||typeof input!=='object')return null;
  const get=(k)=>typeof input[k]==='string'?input[k].trim():'';
  const account_type=get('account_type'),display_name=get('display_name'),city=get('city'),bio=get('bio');
  if(!ACCOUNT_TYPES.includes(account_type)||!display_name||display_name.length>80||!CITIES.includes(city)||bio.length>500)return null;
  let p={account_type,display_name,city,bio,languages:null,availability:null,experience:'',skills:'',business_name:'',business_address:'',business_position:'',business_email:'',website:'',updated_at:new Date().toISOString()};
  if(account_type==='club'){
    for(const k of ['business_name','business_address','business_position','business_email','website'])p[k]=get(k);
    if(!p.business_name||p.business_name.length>120||!p.business_address||p.business_address.length>220||!['Owner','General manager','Venue manager','Hiring representative'].includes(p.business_position)||p.business_email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.business_email)||p.website.length>300)return null;
    if(p.website){try{let u=new URL(p.website);if(u.protocol!=='https:'||u.username||u.password)return null;p.website=u.href}catch{return null}}
  }else{
    p.languages=get('languages');p.availability=get('availability');p.experience=get('experience');p.skills=get('skills');
    if(!p.languages||p.languages.length>120||!['Flexible','Weekdays','Weekends','Evenings'].includes(p.availability)||!['New to the role','Under 1 year','1–2 years','3+ years',''].includes(p.experience)||p.skills.length>250)return null;
  }
  const phone=get('contact_phone').replace(/[\s().-]/g,'').replace(/^00/,'+');
  if(!/^\+[1-9]\d{6,14}$/.test(phone))return null;
  p.contact_phone=phone;
  const amount=get('expected_pay'),basis=get('expected_pay_basis'),payment=get('preferred_payment');
  p.expected_pay_cents=null;p.expected_pay_basis=null;
  if(amount){if(!/^\d{1,5}(?:[.,]\d{1,2})?$/.test(amount))return null;const cents=Math.round(Number(amount.replace(',','.'))*100);if(cents<0||cents>1000000||!['hour','shift',...(account_type==='promoter'?['guest']:[])].includes(basis))return null;p.expected_pay_cents=cents;p.expected_pay_basis=basis;}
  if(!['','Bank transfer','Other / agree with employer'].includes(payment))return null;
  p.preferred_payment=payment;
  return p;
}
async function readProfile(cfg,token,userId){return request(cfg,'/rest/v1/prolink_promoter_profiles?user_id=eq.'+encodeURIComponent(userId)+'&select='+PROFILE_FIELDS,{token})}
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
      const p=await readProfile(cfg,token,user.id);
      if(!p.ok)return json(res,503,{configured:true,authenticated:true,error:'Profile database is not ready.'});
      return json(res,200,{configured:true,authenticated:true,account:{email:user.email||'',name:String(user.user_metadata?.full_name||user.user_metadata?.name||'').slice(0,80)},profile:p.data?.[0]||null});
    }
    if(action==='profile'&&req.method==='POST'){
      let input=req.body;if(typeof input==='string'){try{input=JSON.parse(input)}catch{return json(res,400,{error:'Invalid profile'})}}
      const profile=validateProfile(input);if(!profile)return json(res,400,{error:'Complete the required fields, including a phone number with country code. Check the optional pay amount and rate.'});
      const old=await readProfile(cfg,token,user.id);if(!old.ok||!Array.isArray(old.data))return json(res,503,{error:'Could not check your profile.'});
      let p;
      if(old.data.length){if(old.data[0].account_type!==profile.account_type)return json(res,409,{error:'Your existing account type cannot be changed here.'});const {account_type,...fields}=profile;p=await request(cfg,'/rest/v1/prolink_promoter_profiles?user_id=eq.'+encodeURIComponent(user.id),{method:'PATCH',token,headers:{Prefer:'return=representation'},body:fields});}
      else{p=await request(cfg,'/rest/v1/prolink_promoter_profiles',{method:'POST',token,headers:{Prefer:'return=representation'},body:{...profile,user_id:user.id}});}
      if(!p.ok||!Array.isArray(p.data)||p.data.length!==1)return json(res,503,{error:'Could not save your profile. Please retry.'});
      return json(res,200,{ok:true,profile});
    }
    return json(res,405,{error:'Method not allowed'});
  }catch{if(action==='callback'||action==='start')return redirect(res,HOME+'?status=failed');return json(res,503,{error:'Account service temporarily unavailable.'})}
};
