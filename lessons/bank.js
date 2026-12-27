// The teacher's competition question bank. The page is private/question-bank.html. Its questions, answers and pictures are uploaded there as one zip.
// They are in Workers KV under bank/<version>/, never in this public repository, and only the teacher login can open them.
// The key "bank" names the version in use, so a half-finished upload never replaces a working page.
const LIMIT=20*1024*1024
const VERSION=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const NAME=/^([\w.-]+\.js|pics\/[\w-]+\.js)$/
const HTML='text/html;charset=utf-8'
export const BANK='/admin/question-bank'
const setUp='The question bank is not set up yet.'
const current=e=>e.FILES.get('bank','json')
export async function bank(req,e,path,params,headers,reply){
 if(!e.FILES)return reply(503,setUp)
 if(req.method==='GET'){
 const now=await current(e)
 if(path==='/status')return reply(200,now)
 // The page finds its other files by relative address, so it has to be opened by its full name.
 if(path==='')return new Response('<!DOCTYPE html><meta http-equiv="refresh" content="0;url='+BANK+'/index.html"><title>Question bank</title>',{headers:{...headers,'Content-Type':HTML}})
 if(path==='/index.html'){
 const page=await e.ASSETS.fetch(new URL('/question-bank.html',req.url))
 return new Response(page.body,{status:page.status,headers:{...headers,'Content-Type':HTML}})
 }
 const name=path.slice(1),body=now&&NAME.test(name)&&await e.FILES.get('bank/'+now.version+'/'+name,'stream')
 return body?new Response(body,{headers:{...headers,'Content-Type':'text/javascript;charset=utf-8'}}):reply(404,'This page is not available.')
 }
 if(path==='/upload'){
 const version=params.get('version'),name=params.get('name')
 if(!VERSION.test(version)||!NAME.test(name))return reply(400,'This zip is not a question bank.')
 const bytes=await req.arrayBuffer()
 if(!bytes.byteLength||bytes.byteLength>LIMIT)return reply(413,'A file in this zip is empty or over 20 MB.')
 await e.FILES.put('bank/'+version+'/'+name,bytes)
 return reply(200,'Uploaded.')
 }
 if(path==='/finish'){
 const {version,name,files,size}=await req.json().catch(()=>({}))
 if(!VERSION.test(version)||typeof name!=='string'||!name||name.length>200||![files,size].every(n=>Number.isInteger(n)&&n>0))return reply(400,'The upload was not finished. Try again.')
 if(!await e.FILES.get('bank/'+version+'/data.js'))return reply(400,'The upload was not finished. Try again.')
 const info={version,name,files,size,at:new Date().toISOString()}
 await e.FILES.put('bank',JSON.stringify(info))
 // Clear earlier versions and unfinished uploads. A failure here only leaves unused files behind until the next upload.
 try{
 let cursor
 do{
 const page=await e.FILES.list({prefix:'bank/',cursor})
 await Promise.all(page.keys.filter(k=>!k.name.startsWith('bank/'+version+'/')).map(k=>e.FILES.delete(k.name)))
 cursor=page.list_complete?null:page.cursor
 }while(cursor)
 }catch{}
 return reply(200,info)
 }
 return reply(404,'Missing')
}
