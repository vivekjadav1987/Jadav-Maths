import {createRemoteJWKSet,jwtVerify} from 'jose'
import {GOOGLE_CLIENT_ID,SCHOOL_DOMAIN} from './settings.js'
import {issue,open,sign,verify} from './session.js'
const HOURS=12,KEEP_DAYS=365
// Kept low because free Workers allow little processing time. SESSION_SECRET is mixed in as well,
// so a copy of the database alone is not enough to guess the password.
const ROUNDS=25000
const now=()=>Math.floor(Date.now()/1000)
let google
export const googleKeys=()=>google??=createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'))
const hex=bytes=>[...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('')
async function hashOf(e,password,salt){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits'])
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:new TextEncoder().encode(salt),iterations:ROUNDS},key,256)
 return sign(e.SESSION_SECRET,'password',hex(bits))
}
const teacher=db=>db.prepare('SELECT salt,hash FROM teacher WHERE id=1').first()
async function matches(e,password){
 const row=await teacher(e.DB)
 const hash=await hashOf(e,String(password),row?.salt||'none')
 return row&&await verify(e.SESSION_SECRET,'compare',hash,await sign(e.SESSION_SECRET,'compare',row.hash))?row:null
}
// Requests under /site/login are only accepted from the Netlify login check, which signs what it sends.
export async function login(req,e,kind,reply,keys){
 const body=await req.text()
 if(body.length>10000||!await verify(e.SESSION_SECRET,'login',body,req.headers.get('X-Site-Signature')||''))return reply(403,{error:'denied'})
 const {credential,email,password,ip}=JSON.parse(body)
 const exp=now()+HOURS*3600
 if(kind==='student'){
 const audience=e.GOOGLE_CLIENT_ID||GOOGLE_CLIENT_ID,domain=SCHOOL_DOMAIN
 if(!audience)return reply(503,{error:'setup'})
 let claims
 try{({payload:claims}=await jwtVerify(String(credential),keys,{issuer:['https://accounts.google.com','accounts.google.com'],audience,algorithms:['RS256'],requiredClaims:['exp','iat','email']}))}
 catch(err){if(/^ERR_J(WT|WS|OSE_ALG)/.test(err.code)||err.code==='ERR_JWKS_NO_MATCHING_KEY')return reply(403,{error:'google'});throw err}
 const address=String(claims.email).toLowerCase()
 if(claims.email_verified!==true||claims.hd!==domain||!address.endsWith('@'+domain))return reply(403,{error:'school'})
 await e.DB.batch([
 e.DB.prepare('INSERT INTO logins(email,at) VALUES(?,?)').bind(address,now()),
 e.DB.prepare('DELETE FROM logins WHERE at<?').bind(now()-KEEP_DAYS*86400)
 ])
 return reply(200,{role:'student',token:await issue(e.SESSION_SECRET,{role:'student',exp})})
 }
 if(!(await e.TEACHER_LIMIT.limit({key:String(ip)})).success)return reply(429,{error:'wait'})
 const row=await matches(e,password)
 if(!row||!e.ADMIN_EMAIL||String(email).trim().toLowerCase()!==e.ADMIN_EMAIL.toLowerCase())return reply(403,{error:'teacher'})
 return reply(200,{role:'teacher',token:await issue(e.SESSION_SECRET,{role:'teacher',exp,password:row.salt})})
}
// A teacher login stops working as soon as the password is changed.
export async function siteTeacher(req,e){
 const session=await open(e.SESSION_SECRET,(req.headers.get('Authorization')||'').replace(/^Bearer /,''))
 if(session?.role!=='teacher'||session.password!==(await teacher(e.DB))?.salt)return null
 return e.ADMIN_EMAIL
}
// From the Cloudflare Access address no current password is needed, so it doubles as the reset for a forgotten one.
export async function setPassword(e,{password,current},viaSite,reply){
 if(typeof password!=='string'||password.length<12||password.length>200)return reply(400,'Use a password of at least 12 characters.')
 if(viaSite){
 if(!(await e.TEACHER_LIMIT.limit({key:'change'})).success)return reply(429,'Too many tries. Wait one minute.')
 if(!await matches(e,current??''))return reply(400,'The current password is not correct.')
 }
 const salt=hex(crypto.getRandomValues(new Uint8Array(16)))
 await e.DB.prepare('INSERT INTO teacher(id,salt,hash) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET salt=excluded.salt,hash=excluded.hash').bind(salt,await hashOf(e,password,salt)).run()
 return reply(200,'Password saved.')
}
// One day of student logins, midnight to midnight in Japan.
export async function logins(db,day,reply){
 const start=/^\d{4}-\d\d-\d\d$/.test(day||'')?Date.parse(day+'T00:00:00+09:00')/1000:NaN
 if(!Number.isFinite(start))return reply(400,'Choose a date.')
 return reply(200,(await db.prepare('SELECT email,at FROM logins WHERE at>=? AND at<? ORDER BY at DESC,id DESC').bind(start,start+86400).all()).results)
}
