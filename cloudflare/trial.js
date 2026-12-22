// Trial copy of the student site on Cloudflare. It runs the same login check that Netlify runs for jadavmaths.com.
import check from '../netlify/edge-functions/login.js'
const file=(req,env,path)=>env.ASSETS.fetch(new Request(new URL(path,req.url),{method:req.method==='HEAD'?'HEAD':'GET',headers:req.headers}))
export default {async fetch(req,env){
 globalThis.Netlify={env:{get:name=>env[name]}}
 const lessons=(url,init)=>env.LESSONS.fetch(url,init)
 const answer=await check(req,{ip:req.headers.get('CF-Connecting-IP'),deploy:{context:'trial'},lessons})
 if(answer instanceof URL)return file(req,env,answer.pathname)
 if(answer)return answer
 const {origin,pathname}=new URL(req.url)
 if(pathname==='/api/public')return lessons(origin+pathname)
 return file(req,env,pathname==='/'?'/index.html':pathname)
}}
