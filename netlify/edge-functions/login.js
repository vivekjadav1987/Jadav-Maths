// Login check for jadavmaths.com. It runs before every page, game and file, so nothing is sent without a login.
import {GOOGLE_CLIENT_ID,SCHOOL_DOMAIN} from '../../lessons/settings.js'
import {open,sign} from '../../lessons/session.js'
const COOKIE='__Host-jadav'
const LIVE='https://jadav-lessons-prod.vivekjadav.workers.dev'
const TRIAL='https://jadav-lessons-dev.vivekjadav.workers.dev'
const cookie=(value,extra='')=>COOKIE+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Lax'+extra
const json=(status,data,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}})

const passOn=res=>new Response(res.body,{status:res.status,headers:Object.fromEntries(['content-type','content-security-policy','x-content-type-options','referrer-policy','cache-control','content-disposition'].filter(h=>res.headers.has(h)).map(h=>[h,res.headers.get(h)]))})

export default async (req,context)=>{
 const url=new URL(req.url),path=url.pathname
 if(path==='/login.html')return
 const secret=Netlify.env.get('SESSION_SECRET')
 if(!secret||secret.length<32)return new Response('Login is not set up yet.',{status:503,headers:{'Cache-Control':'no-store'}})
 // Only the published site uses the live lessons database. Draft copies use the trial one.
 const worker=context.deploy?.context==='production'?LIVE:TRIAL
 const call=context.lessons||fetch // the Cloudflare trial copy reaches the lessons Worker directly
 const token=(req.headers.get('cookie')||'').split(/;\s*/).find(c=>c.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)
 const session=token?await open(secret,token):null

 if(path==='/auth/config')return json(200,{clientId:GOOGLE_CLIENT_ID,domain:SCHOOL_DOMAIN})
 if(path==='/auth/me')return json(200,{role:session?.role||null})
 const changing=!['GET','HEAD'].includes(req.method)
 if(changing&&req.headers.get('origin')!==url.origin)return json(403,{error:'denied'})
 if(path==='/auth/logout'&&changing)return json(200,{},{'Set-Cookie':cookie('','; Max-Age=0')})
 const kind=path.match(/^\/auth\/(student|teacher)$/)?.[1]
 if(kind&&req.method==='POST'){
 const sent=await req.json().catch(()=>({}))
 const body=JSON.stringify({credential:sent.credential,email:sent.email,password:sent.password,ip:context.ip})
 const res=await call(worker+'/site/login/'+kind,{method:'POST',headers:{'Content-Type':'application/json','X-Site-Signature':await sign(secret,'login',body)},body})
 const result=await res.json().catch(()=>({error:'offline'}))
 if(!res.ok||!result.token)return json(res.ok?502:res.status,{error:result.error||'offline'})
 // No expiry on the cookie: closing the browser ends the login. The token itself lasts 12 hours at most.
 return json(200,{role:result.role},{'Set-Cookie':cookie(result.token)})
 }
 if(path.startsWith('/auth/'))return json(404,{error:'missing'})

 const wantsPage=req.method==='GET'&&(req.headers.get('sec-fetch-dest')==='document'||(!req.headers.has('sec-fetch-dest')&&(req.headers.get('accept')||'').includes('text/html')))
 const refuse=()=>wantsPage?new URL('/login.html',url):json(401,{error:'login'})
 if(/^\/admin(\/|$)/.test(path)){
 if(session?.role!=='teacher')return refuse()
 const headers={Authorization:'Bearer '+token}
 if(changing)headers['Content-Type']=req.headers.get('content-type')||''
 const res=await call(worker+'/site'+path.replace(/\/$/,'')+url.search,{method:req.method,headers,body:changing?await req.arrayBuffer():undefined,redirect:'manual'})
 if(res.status===401){
 // The password was changed since this login.
 const clear={'Set-Cookie':cookie('','; Max-Age=0'),'Cache-Control':'no-store'}
 return wantsPage?new Response(null,{status:302,headers:{...clear,Location:'/admin'}}):json(401,'Your login has ended. Log in again in a new tab.',clear)
 }
 return passOn(res)
 }

 if(!session)return refuse()
 // Logins made by the teacher are checked again on every page, so removing one takes effect at once.
 if(session.pass&&wantsPage){
 const res=await call(worker+'/site/check',{headers:{Authorization:'Bearer '+token}})
 if(res.status===401)return new Response(null,{status:302,headers:{'Set-Cookie':cookie('','; Max-Age=0'),'Cache-Control':'no-store',Location:url.href}})
 if(!res.ok)return new Response('Login is not working right now. Please try again.',{status:503,headers:{'Cache-Control':'no-store'}})
 }
 // Lessons, and files uploaded in the dashboard. Asking with the login keeps a whole class within the Worker's limit for visitors without one.
 if(path==='/api/public'||path.startsWith('/files/')){
 if(req.method!=='GET')return json(405,{error:'missing'})
 const res=await call(worker+'/site'+path.replace(/^\/api/,''),{headers:{Authorization:'Bearer '+token},redirect:'manual'})
 return passOn(res)
 }
 // Logged in: returning nothing lets Netlify serve the page, game or file as usual.
}
export const config={path:'/*'}
