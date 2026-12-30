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
// The work is the same whether or not the login exists, so the time taken gives nothing away.
async function matches(e,row,password){
 const hash=await hashOf(e,String(password),row?.salt||'none')
 return row&&await verify(e.SESSION_SECRET,'compare',hash,await sign(e.SESSION_SECRET,'compare',row.hash))?row:null
}
const cleanEmail=email=>String(email??'').trim().toLowerCase()
const record=(e,email)=>e.DB.batch([
 e.DB.prepare('INSERT INTO logins(email,at) VALUES(?,?)').bind(email,now()),
 e.DB.prepare('DELETE FROM logins WHERE at<?').bind(now()-KEEP_DAYS*86400)
])
// A login the teacher made in the dashboard, for someone without a school Google account.
async function passLogin(e,{email,password,ip},exp,reply){
 const address=cleanEmail(email).slice(0,254)
 // Counted per email as well, because a whole class shares the school's address.
 if(!(await e.TEACHER_LIMIT.limit({key:'student '+ip+' '+address})).success)return reply(429,{error:'wait'})
 const row=await matches(e,await e.DB.prepare('SELECT id,salt,hash,ends FROM passes WHERE email=?').bind(address).first(),password)
 if(!row)return reply(403,{error:'password'})
 if(row.ends<=now())return reply(403,{error:'ended'})
 await record(e,address)
 return reply(200,{role:'student',token:await issue(e.SESSION_SECRET,{role:'student',exp:Math.min(exp,row.ends),pass:row.id,password:row.salt})})
}
// Anyone logged in to the site. A login made by the teacher stops working once it is removed or gets a new password.
export async function visitor(req,e){
 const session=await open(e.SESSION_SECRET,(req.headers.get('Authorization')||'').replace(/^Bearer /,''))
 if(session?.pass&&(await e.DB.prepare('SELECT salt FROM passes WHERE id=? AND ends>?').bind(session.pass,now()).first())?.salt!==session.password)return null
 return session
}
// Requests under /site/login are only accepted from the Netlify login check, which signs what it sends.
export async function login(req,e,kind,reply,keys){
 const body=await req.text()
 if(body.length>10000||!await verify(e.SESSION_SECRET,'login',body,req.headers.get('X-Site-Signature')||''))return reply(403,{error:'denied'})
 const {credential,email,password,ip}=JSON.parse(body)
 const exp=now()+HOURS*3600
 if(kind==='student'){
 if(password!==undefined)return passLogin(e,{email,password,ip},exp,reply)
 const audience=e.GOOGLE_CLIENT_ID||GOOGLE_CLIENT_ID,domain=SCHOOL_DOMAIN
 if(!audience)return reply(503,{error:'setup'})
 let claims
 try{({payload:claims}=await jwtVerify(String(credential),keys,{issuer:['https://accounts.google.com','accounts.google.com'],audience,algorithms:['RS256'],requiredClaims:['exp','iat','email']}))}
 catch(err){if(/^ERR_J(WT|WS|OSE_ALG)/.test(err.code)||err.code==='ERR_JWKS_NO_MATCHING_KEY')return reply(403,{error:'google'});throw err}
 const address=String(claims.email).toLowerCase()
 if(claims.email_verified!==true||claims.hd!==domain||!address.endsWith('@'+domain))return reply(403,{error:'school'})
 await record(e,address)
 return reply(200,{role:'student',token:await issue(e.SESSION_SECRET,{role:'student',exp})})
 }
 if(!(await e.TEACHER_LIMIT.limit({key:String(ip)})).success)return reply(429,{error:'wait'})
 const row=await matches(e,await teacher(e.DB),password)
 if(!row||!e.ADMIN_EMAIL||cleanEmail(email)!==e.ADMIN_EMAIL.toLowerCase())return reply(403,{error:'teacher'})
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
 if(!await matches(e,await teacher(e.DB),current??''))return reply(400,'The current password is not correct.')
 }
 const salt=hex(crypto.getRandomValues(new Uint8Array(16)))
 await e.DB.prepare('INSERT INTO teacher(id,salt,hash) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET salt=excluded.salt,hash=excluded.hash').bind(salt,await hashOf(e,password,salt)).run()
 return reply(200,'Password saved.')
}
const startOf=day=>/^\d{4}-\d\d-\d\d$/.test(day||'')?Date.parse(day+'T00:00:00+09:00')/1000:NaN
// Logins made by the teacher. Each works until the end of its last day in Japan. Passwords can't be read back.
export async function passes(db,reply){
 const rows=(await db.prepare('SELECT id,email,ends FROM passes ORDER BY ends DESC,email').all()).results
 return reply(200,rows.map(({id,email,ends})=>({id,email,last:new Date((ends-1+9*3600)*1000).toISOString().slice(0,10),ended:ends<=now()})))
}
// Saving an email that is already listed gives it the new password and last day.
export async function savePass(e,{email,password,last},reply){
 const address=cleanEmail(email),ends=startOf(last)+86400
 if(address.length>254||!/^[^\s@]+@[^\s@]+$/.test(address))return reply(400,'Enter an email address.')
 if(typeof password!=='string'||password.length<8||password.length>200)return reply(400,'Use a password of at least 8 characters.')
 if(!(ends>now()&&ends<now()+367*86400))return reply(400,'Choose a last day within the next year.')
 const salt=hex(crypto.getRandomValues(new Uint8Array(16)))
 await e.DB.prepare('INSERT INTO passes(email,salt,hash,ends) VALUES(?,?,?,?) ON CONFLICT(email) DO UPDATE SET salt=excluded.salt,hash=excluded.hash,ends=excluded.ends').bind(address,salt,await hashOf(e,password,salt),ends).run()
 return reply(200,'Login saved.')
}
export async function deletePass(db,id,reply){
 await db.prepare('DELETE FROM passes WHERE id=?').bind(Number(id)||0).run()
 return reply(200,'Login removed.')
}
// One day of student logins, midnight to midnight in Japan.
export async function logins(db,day,reply){
 const start=startOf(day)
 if(!Number.isFinite(start))return reply(400,'Choose a date.')
 return reply(200,(await db.prepare('SELECT email,at FROM logins WHERE at>=? AND at<? ORDER BY at DESC,id DESC').bind(start,start+86400).all()).results)
}
