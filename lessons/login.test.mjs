// The whole login path: Netlify login check -> Worker -> database. Only Google's keys and the page files are stand-ins.
import assert from 'node:assert/strict'
import {SignJWT,createLocalJWKSet,exportJWK,generateKeyPair} from 'jose'
import {DB,sql} from './test.mjs'
import {handle} from './worker.js'
import {issue} from './session.js'
const SESSION_SECRET='test-secret-test-secret-test-secret',ADMIN_EMAIL='teacher@example.com',GOOGLE_CLIENT_ID='client'
let allowed=true
const e={DB,SESSION_SECRET,ADMIN_EMAIL,GOOGLE_CLIENT_ID,TEACHER_LIMIT:{limit:async()=>({success:allowed})},ASSETS:{fetch:async()=>new Response('dashboard')}}
const {publicKey,privateKey}=await generateKeyPair('RS256'),other=await generateKeyPair('RS256')
const keys=createLocalJWKSet({keys:[{...await exportJWK(publicKey),kid:'k',alg:'RS256'}]})
const google=(claims={},{key=privateKey,exp='1h',aud=GOOGLE_CLIENT_ID,iss='https://accounts.google.com'}={})=>new SignJWT({email:'pupil@canacad.ac.jp',email_verified:true,hd:'canacad.ac.jp',name:'A Pupil',...claims}).setProtectedHeader({alg:'RS256',kid:'k'}).setIssuedAt().setExpirationTime(exp).setAudience(aud).setIssuer(iss).sign(key)

let lastWorker=''
globalThis.fetch=async(url,init)=>{lastWorker=new URL(url).host;return handle(new Request(url,{...init,headers:{...init.headers,...init.body&&{'content-length':String(init.body.length)}}}),e,async()=>null,keys)}
let secret=SESSION_SECRET
globalThis.Netlify={env:{get:()=>secret}}
const {default:site}=await import('../netlify/edge-functions/login.js')
const origin='https://jadavmaths.com'
const visit=(path,{method='GET',body,cookie,page=true,from=origin,context='production'}={})=>site(new Request(origin+path,{method,headers:{'sec-fetch-dest':page?'document':'empty',...method!=='GET'&&{origin:from,'content-type':'application/json'},...cookie&&{cookie}},body:body&&JSON.stringify(body)}),{ip:'1.2.3.4',deploy:{context}})
const cookieOf=res=>res.headers.get('set-cookie')?.split(';')[0]
const student=async(credential,options)=>visit('/auth/student',{method:'POST',body:{credential},...options})
const teacher=(email,password)=>visit('/auth/teacher',{method:'POST',body:{email,password}})
const loginPage=r=>assert.equal(r.pathname,'/login.html')

// Without a login: pages show the login page, other files are refused.
for(const p of ['/','/games/maths-golf.html','/G8U2.pdf','/admin'])loginPage(await visit(p))
for(const p of ['/api/public','/games/maths-golf.html','/admin/content','/admin/logins'])assert.equal((await visit(p,{page:false})).status,401)
assert.equal(await visit('/login.html'),undefined)
secret='';assert.equal((await visit('/')).status,503);secret=SESSION_SECRET

// Student: only a genuine, current Google token for the school is accepted.
const bad=[
 [google({email:'someone@gmail.com',hd:undefined}),'school'],
 [google({hd:undefined}),'school'],
 [google({hd:'other.ac.jp'}),'school'],
 [google({email:'x@evilcanacad.ac.jp'}),'school'],
 [google({email_verified:false}),'school'],
 [google({},{key:other.privateKey}),'google'],
 [google({},{aud:'another-app'}),'google'],
 [google({},{iss:'https://evil.example'}),'google'],
 [google({},{exp:'-1h'}),'google'],
 ['nonsense','google'],[undefined,'google']
]
for(const [token,error] of bad){const r=await student(await token);assert.equal(r.status,403);assert.equal((await r.json()).error,error);assert.equal(cookieOf(r),undefined)}
assert.equal((await student(await google(),{from:'https://evil.example'})).status,403)
assert.equal(sql.prepare('SELECT count(*) n FROM logins').get().n,0)
sql.prepare('INSERT INTO logins(email,at) VALUES(?,?)').run('old@canacad.ac.jp',Math.floor(Date.now()/1000)-366*86400)
const good=await student(await google())
assert.equal(good.status,200)
assert.match(good.headers.get('set-cookie'),/Secure; HttpOnly; SameSite=Lax$/)
const pupil=cookieOf(good)
for(const p of ['/','/games/maths-golf.html'])assert.equal(await visit(p,{cookie:pupil}),undefined)
const feed=await visit('/api/public',{cookie:pupil,page:false});assert.equal(feed.status,200);assert.ok((await feed.json()).lessons.length)
assert.deepEqual(sql.prepare('SELECT email FROM logins').all().map(r=>r.email),['pupil@canacad.ac.jp'])
assert.deepEqual(sql.prepare('SELECT * FROM logins').columns().map(c=>c.name),['id','email','at'])
loginPage(await visit('/admin',{cookie:pupil}))
assert.equal((await visit('/admin/logins?day=2026-12-22',{cookie:pupil,page:false})).status,401)
// Draft copies never touch the live Worker.
await student(await google(),{context:'branch-deploy'});assert.match(lastWorker,/-dev\./)

// Forged, altered and expired logins.
const [body,sig]=pupil.split('=')[1].split('.')
const forged=btoa(JSON.stringify({role:'teacher',exp:9e9})).replace(/=+$/,'')
for(const t of [forged+'.'+sig,body+'.'+sig.slice(1),body,'x',await issue('another-secret-another-secret-123',{role:'student',exp:9e9}),await issue(SESSION_SECRET,{role:'student',exp:1})])loginPage(await visit('/',{cookie:'__Host-jadav='+t}))

// Logins made by the teacher: email and password on the Student page, until the last day or until removed.
const dashboard=(path,body)=>handle(new Request('https://worker.test'+path,body?{method:'PUT',headers:{origin:'https://worker.test','content-type':'application/json','content-length':'50'},body:JSON.stringify(body)}:{}),e,async()=>'access')
const guest=(email,password,options)=>visit('/auth/student',{method:'POST',body:{email,password},...options})
const refused=async(res,error,status=403)=>{assert.equal(res.status,status);assert.equal((await res.json()).error,error);assert.equal(cookieOf(res),undefined)}
const jst=days=>new Date(Date.now()+9*3600e3+days*864e5).toISOString().slice(0,10)
const pass={email:' Guest@Example.com ',password:'k7mp-w3xq-9hdt',last:jst(0)}
await refused(await guest('guest@example.com',pass.password),'password')
for(const wrong of [{email:'guest'},{password:'short'},{password:undefined},{last:jst(-1)},{last:jst(400)},{last:'soon'}])assert.equal((await dashboard('/admin/passes',{...pass,...wrong})).status,400)
assert.equal((await dashboard('/admin/passes',pass)).status,200)
const listed=async()=>(await dashboard('/admin/passes')).json()
assert.deepEqual(await listed(),[{id:1,email:'guest@example.com',last:jst(0),ended:false}])
assert.ok(!JSON.stringify(sql.prepare('SELECT * FROM passes').all()).includes(pass.password))
await refused(await guest('guest@example.com','wrong'),'password')
await refused(await guest('guest@example.com',''),'password')
await refused(await guest('other@example.com',pass.password),'password')
await refused(await guest(ADMIN_EMAIL,pass.password),'password')
await refused(await guest('guest@example.com',pass.password,{from:'https://evil.example'}),'denied')
allowed=false;await refused(await guest('guest@example.com',pass.password),'wait',429);allowed=true
const guestLogin=async(password=pass.password)=>{const r=await guest('GUEST@example.com ',password);assert.equal(r.status,200);return cookieOf(r)}
let visitorCookie=await guestLogin()
assert.equal(sql.prepare('SELECT email FROM logins ORDER BY id DESC').get().email,'guest@example.com')
assert.equal(await visit('/',{cookie:visitorCookie}),undefined)
assert.equal((await visit('/api/public',{cookie:visitorCookie,page:false})).status,200)
loginPage(await visit('/admin',{cookie:visitorCookie}))
assert.equal((await visit('/admin/passes',{cookie:visitorCookie,page:false})).status,401)
const shut=async()=>{
 const r=await visit('/games/maths-golf.html',{cookie:visitorCookie});assert.equal(r.status,302);assert.equal(r.headers.get('location'),origin+'/games/maths-golf.html');assert.match(r.headers.get('set-cookie'),/Max-Age=0/)
 assert.equal((await visit('/api/public',{cookie:visitorCookie,page:false})).status,401)
}
// A new password for the same email, the last day passing, and removal each end the login at once.
assert.equal((await dashboard('/admin/passes',{...pass,password:'another-one'})).status,200)
assert.equal((await listed()).length,1);await shut()
await refused(await guest('guest@example.com',pass.password),'password')
visitorCookie=await guestLogin('another-one')
sql.prepare('UPDATE passes SET ends=?').run(Math.floor(Date.now()/1000));await shut()
await refused(await guest('guest@example.com','another-one'),'ended');assert.equal((await listed())[0].ended,true)
await dashboard('/admin/passes',pass);visitorCookie=await guestLogin()
assert.equal((await dashboard('/admin/passes/delete',{id:1})).status,200);assert.deepEqual(await listed(),[]);await shut()
await refused(await guest('guest@example.com',pass.password),'password')
// Google logins are not affected.
assert.equal(await visit('/',{cookie:pupil}),undefined)

// Teacher: no password set, wrong password, wrong email, too many tries, then the right one.
const admin=(body,ok=true,path='/admin/password')=>handle(new Request('https://worker.test'+path,{method:'PUT',headers:{origin:'https://worker.test','content-type':'application/json','content-length':'50'},body:JSON.stringify(body)}),e,async()=>ok?'access':null)
assert.equal((await teacher(ADMIN_EMAIL,'none')).status,403)
assert.equal((await admin({password:'correct horse battery'},false)).status,403)
assert.equal((await admin({password:'short'})).status,400)
assert.equal((await admin({password:'correct horse battery'})).status,200)
assert.ok(!JSON.stringify(sql.prepare('SELECT * FROM teacher').all()).includes('correct horse'))
assert.equal((await teacher(ADMIN_EMAIL,'wrong')).status,403)
assert.equal((await teacher('pupil@canacad.ac.jp','correct horse battery')).status,403)
allowed=false;assert.equal((await teacher(ADMIN_EMAIL,'correct horse battery')).status,429);allowed=true
const cookie=cookieOf(await teacher(' Teacher@Example.com','correct horse battery'))
assert.equal(await (await visit('/admin',{cookie})).text(),'dashboard')
const data=await (await visit('/admin/content',{cookie,page:false})).json()
assert.ok(data.lessons.length)
data.lessons[0].title='Renamed on the site'
const put=(path,body,options)=>visit(path,{method:'PUT',body,cookie,page:false,...options})
assert.equal((await put('/admin/content',data,{from:'https://evil.example'})).status,403)
assert.equal((await put('/admin/content',data)).status,200)
assert.equal((await (await visit('/admin/content',{cookie,page:false})).json()).lessons[0].title,'Renamed on the site')
const day=new Date(Date.now()+9*3600e3).toISOString().slice(0,10)
assert.deepEqual(Object.keys((await (await visit('/admin/logins?day='+day,{cookie,page:false})).json())[0]),['email','at'])

// The Worker's /site addresses refuse anyone who goes to them directly.
const direct=(path,init)=>handle(new Request('https://worker.test'+path,init),e,async()=>null,keys)
assert.equal((await direct('/site/login/student',{method:'POST',body:JSON.stringify({credential:await google()})})).status,403)
for(const p of ['/site/public','/site/admin','/site/admin/content','/site/admin/logins'])assert.equal((await direct(p)).status,401)
assert.equal((await direct('/site/admin/content',{headers:{authorization:'Bearer '+pupil.split('=')[1]}})).status,401)

// Changing the password needs the current one and ends older dashboard logins.
assert.equal((await put('/admin/password',{password:'a brand new password',current:'wrong'})).status,400)
assert.equal((await put('/admin/password',{password:'a brand new password',current:'correct horse battery'})).status,200)
const ended=await visit('/admin',{cookie});assert.equal(ended.status,302);assert.match(ended.headers.get('set-cookie'),/Max-Age=0/)
assert.equal((await teacher(ADMIN_EMAIL,'a brand new password')).status,200)
assert.match((await visit('/auth/logout',{method:'POST',cookie})).headers.get('set-cookie'),/^__Host-jadav=;.*Max-Age=0$/)
console.log('Login tests passed')
