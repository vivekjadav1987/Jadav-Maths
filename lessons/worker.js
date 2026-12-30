import {createRemoteJWKSet,jwtVerify} from 'jose'
import {deletePass,googleKeys,login,logins,passes,savePass,setPassword,siteTeacher,visitor} from './login.js'
import {adminSite,publicSite,saveSite} from './site.js'
import {BANK,bank} from './bank.js'
import {FILE_ADDRESS,deleteFile,listFiles,sendFile,uploadFile} from './files.js'
let keys
async function authenticate(req,e){
 const issuer=e.ISSUER
 if(!issuer||!e.AUD||!e.ADMIN_EMAIL||!req.headers.has('Cf-Access-Jwt-Assertion'))return
 keys??=createRemoteJWKSet(new URL('/cdn-cgi/access/certs',issuer))
 const {payload}=await jwtVerify(req.headers.get('Cf-Access-Jwt-Assertion'),keys,{issuer,audience:e.AUD,algorithms:['RS256'],requiredClaims:['exp','iat','email']})
 if(payload.email.toLowerCase()===e.ADMIN_EMAIL.toLowerCase())return payload.email
}
export default {async fetch(req,e){
 try{
 // Everyone on the site shares Netlify's addresses, so /site/ requests are checked by signature instead.
 if(!new URL(req.url).pathname.startsWith('/site/')&&!(await e.LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||'unknown'})).success)return new Response(null,{status:429})
 return await handle(req,e,authenticate)
 }catch{return new Response('Service unavailable',{status:503})}
}}
const fields='id,grade,unit,day,title,date,position,archived,hiddenCategories'
const resourceFields='id,lesson,type,title,url,position,archived'
async function read(db,admin){
 const visible=admin?'1':'u.visible=1 AND l.archived=0'
 const join=' FROM lessons l JOIN units u USING(grade,unit)'
 const [grades,units,lessons,resources,version]=(await db.batch([
 'SELECT * FROM grades ORDER BY position',
 'SELECT * FROM units '+(admin?'':'WHERE visible=1')+' ORDER BY position',
 'SELECT l.*,coalesce(x.lesson=l.id,0) AS last'+join+' LEFT JOIN last x USING(grade) WHERE '+visible+' ORDER BY l.position,l.id',
 'SELECT r.*'+join+' JOIN resources r ON r.lesson=l.id WHERE '+visible+(admin?'':" AND r.archived=0 AND r.url<>'' AND r.type NOT IN (SELECT value FROM json_each(l.hiddenCategories))")+' ORDER BY r.position,r.id',
 'SELECT coalesce(max(version),0) v FROM audit'
 ].map(s=>db.prepare(s)))).map(x=>x.results)
 const byLesson=new Map()
 for(const resource of resources){
 if(!byLesson.has(resource.lesson))byLesson.set(resource.lesson,[])
 byLesson.get(resource.lesson).push(resource)
 }
 for(const l of lessons){
 l.hiddenCategories=JSON.parse(l.hiddenCategories)
 l.resources=byLesson.get(l.id)||[]
 }
 return {grades,units,lessons,...admin&&{version:version[0].v}}
}
function check(ok){if(!ok)throw Error('Invalid data')}
function flatten(rows){
 check(Array.isArray(rows))
 const lessons=new Map(),resources=new Map(),last=new Map()
 function add(map,id,row){
 check(typeof id==='string'&&/^[\w-]{1,80}$/.test(id)&&!map.has(id))
 map.set(id,row)
 }
 function title(s){check(typeof s==='string'&&s.trim()&&s.length<=250);return s.trim()}
 function flag(x){check([0,1,true,false,undefined].includes(x));return +!!x}
 for(const l of rows){
 const {id,grade,unit,day,date,position,hiddenCategories=[]}=l
 const valid=k=>['slides','worksheets','homework',...(grade===6?[]:['notes'])].includes(k)
 check([6,7,8].includes(grade)&&[unit,day,position].every(x=>Number.isInteger(x)&&x>=0&&x<100000)&&day&&hiddenCategories.every(valid))
 check(typeof date==='string'&&(date===''||(/^\d{4}-\d\d-\d\d$/.test(date)&&new Date(date).toISOString().slice(0,10)===date)))
 add(lessons,id,[id,grade,unit,day,title(l.title),date,position,flag(l.archived),JSON.stringify(hiddenCategories)])
 if(flag(l.last)){check(!last.has(grade)&&!l.archived);last.set(grade,id)}
 l.resources.forEach((r,i)=>{
 check(valid(r.type)&&typeof r.url==='string'&&r.url.length<=4096)
 if(r.url&&!FILE_ADDRESS.test(r.url)){check(/^https:\/\//i.test(r.url)&&!/[\s\\]/.test(r.url));const u=new URL(r.url);check(u.protocol==='https:'&&!u.username&&!u.password)}
 add(resources,r.id,[r.id,id,r.type,title(r.title),r.url,i,flag(r.archived)])
 })
 }
 return {lessons,resources,last}
}
async function save(db,actor,current,body){
 const before=flatten(current.lessons),after=flatten(body.lessons)
 const ops=[],changes=[]
 const push=(s,...args)=>ops.push(db.prepare(s).bind(...args))
 push('DELETE FROM last')
 for(const [table,cols] of [['lessons',fields],['resources',resourceFields]]){
 const old=before[table],next=after[table],deleted=[],changed=[]
 for(const id of old.keys())if(!next.has(id)){
 deleted.push(id);changes.push(['delete',table,id])
 }
 for(const [id,row] of next){
 if(JSON.stringify(old.get(id))===JSON.stringify(row))continue
 if(old.has(id))check(old.get(id)[1]===row[1])
 changed.push(row)
 changes.push([old.has(id)?'edit':'add',table,id])
 }
 // Group changes per table to keep D1 statement counts independent of class size.
 if(deleted.length)push('DELETE FROM '+table+' WHERE id IN (SELECT value FROM json_each(?))',JSON.stringify(deleted))
 if(changed.length){
 const names=cols.split(',')
 const values=names.map((_,i)=>"json_extract(value,'$["+i+"]')").join(',')
 const updates=names.slice(1).map(k=>k+'=excluded.'+k).join(',')
 push('INSERT INTO '+table+'('+cols+') SELECT '+values+' FROM json_each(?) WHERE true ON CONFLICT(id) DO UPDATE SET '+updates+',modified=CURRENT_TIMESTAMP',JSON.stringify(changed))
 }
 }
 for(const [g,id] of after.last)push('INSERT INTO last VALUES(?,?)',g,id)
 ops.unshift(db.prepare('INSERT INTO audit(version,actor,changes) VALUES(?,?,?)').bind(current.version+1,actor,JSON.stringify({changes,last:[...after.last]})))
 try{await db.batch(ops)}
 catch(err){
 if(/stale|UNIQUE constraint failed: audit.version/.test(String(err)))throw Error('Conflict')
 if(/FOREIGN KEY/.test(String(err)))throw Error('Invalid data')
 throw Error('Database')
 }
}
// Lessons and saved edits for students. If the edits can't be read, students still get their lessons and the built-in content.
async function feed(db){
 const [data,site]=await Promise.all([read(db,false),publicSite(db).catch(()=>({}))])
 return {...data,site}
}
export async function handle(req,e,auth,keys=googleKeys()){
 const {pathname,origin,searchParams}=new URL(req.url),method=req.method
 // /admin is opened through Cloudflare Access; /site/admin is the same dashboard opened by the teacher login on jadavmaths.com.
 const viaSite=pathname.startsWith('/site/admin'),p=viaSite?pathname.slice(5):pathname
 const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"frame-ancestors 'none'; base-uri 'none'; object-src 'none'"}
 const reply=(status,data)=>Response.json(data,{status,headers})
 if(p==='/api/public'&&method==='GET'){
 if(req.headers.get('origin')===e.STUDENT)headers['Access-Control-Allow-Origin']=e.STUDENT
 return reply(200,await feed(e.DB))
 }
 const kind=p.match(/^\/site\/login\/(student|teacher)$/)?.[1]
 if(kind&&method==='POST')return login(req,e,kind,reply,keys)
 // Lessons and files for logged-in students and the teacher. The site's login check passes on the login it has verified.
 const shared=p.match(/^\/site(\/public|\/check|\/files\/.+)$/)?.[1]
 if(shared){
 if(!await visitor(req,e))return reply(401,'Access denied')
 if(shared==='/check')return reply(200,'OK')
 if(shared==='/public')return method==='GET'?reply(200,await feed(e.DB)):reply(405,'Unsupported')
 return method==='GET'&&FILE_ADDRESS.test(shared)?sendFile(e,shared.slice(7),headers,reply):reply(404,'This file is not available.')
 }
 const file=p.startsWith('/admin/files/')&&FILE_ADDRESS.test(p.slice(6))&&p.slice(13)
 const inBank=p===BANK||p.startsWith(BANK+'/')
 if(!file&&!inBank&&!['/admin','/admin/content','/admin/logins','/admin/passes','/admin/passes/delete','/admin/password','/admin/site','/admin/files','/admin/files/delete'].includes(p))return reply(404,'Missing')
 const actor=viaSite?await siteTeacher(req,e):await auth(req,e).catch(()=>null)
 if(!actor)return reply(viaSite?401:403,'Access denied')
 if(p==='/admin'&&method==='GET'){
 const page=await e.ASSETS.fetch(new URL('/dashboard.html',origin))
 return new Response(page.body,{status:page.status,headers:{...headers,'Content-Type':'text/html;charset=utf-8'}})
 }
 if(p==='/admin/logins')return method==='GET'?logins(e.DB,searchParams.get('day'),reply):reply(405,'Unsupported')
 if(p==='/admin')return reply(405,'Unsupported')
 if(inBank&&method==='GET')return bank(req,e,p.slice(BANK.length),searchParams,headers,reply)
 if(method==='GET'){
 if(file)return sendFile(e,file,headers,reply)
 if(p==='/admin/content')return reply(200,await read(e.DB,true))
 if(p==='/admin/site')return reply(200,await adminSite(e.DB))
 if(p==='/admin/passes')return passes(e.DB,reply)
 if(p==='/admin/files')return listFiles(e,reply)
 return reply(405,'Unsupported')
 }
 const upload=p==='/admin/files'||p===BANK+'/upload'
 if(file||method!=='PUT'||(!viaSite&&req.headers.get('origin')!==origin)||req.headers.get('content-type')!==(upload?'application/octet-stream':'application/json'))return reply(403,'Denied')
 if(inBank)return bank(req,e,p.slice(BANK.length),searchParams,headers,reply)
 if(upload)return uploadFile(req,e,searchParams.get('name'),reply)
 if(Number(req.headers.get('content-length')||Infinity)>1000000)return reply(413,'Too large')
 if(p==='/admin/password')return setPassword(e,await req.json().catch(()=>({})),viaSite,reply)
 if(p==='/admin/passes')return savePass(e,await req.json().catch(()=>({})),reply)
 if(p==='/admin/passes/delete')return deletePass(e.DB,(await req.json().catch(()=>({}))).id,reply)
 if(p==='/admin/site')return saveSite(e.DB,await req.json().catch(()=>({})),reply)
 if(p==='/admin/files/delete')return deleteFile(e,(await req.json().catch(()=>({}))).id,reply)
 const current=await read(e.DB,true)
 try{
 const body=await req.json()
 if(body.version!==current.version)return reply(409,'Another save occurred. Copy edits before refreshing.')
 await save(e.DB,actor,current,body)
 return reply(200,{version:current.version+1})
 }catch(err){
 if(err.message==='Conflict')return reply(409,'Another save occurred. Copy edits before refreshing.')
 if(err.message==='Database')return reply(503,'Database save failed. Keep your changes open and retry.')
 return reply(400,'Save failed. Check titles, dates and HTTPS links. Copy edits before reloading.')}
}
