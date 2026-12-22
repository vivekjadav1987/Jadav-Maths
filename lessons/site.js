// Site content edited in the dashboard: tab names, headings, the competition calendar, unit overviews, criteria practice tasks,
// vocabulary and command words.
// Only differences from the built-in content (defaults.js, taken from index.html) are stored.
// Every save adds a row, so the newest row for a key is what students see and Undo deletes it. A null value means the original.
import defaults from './defaults.js'
const KEEP=50
const newest='id IN (SELECT max(id) FROM site GROUP BY key)'
function check(ok,message='Check your entries.'){if(!ok)throw Object.assign(Error(message),{invalid:true})}
const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
function only(value,keys){check(isObject(value)&&Object.keys(value).every(k=>keys.includes(k)))}
function text(value,max,name,required=false){
 check(typeof value==='string'&&value.length<=max,name+' is too long. Use up to '+max+' characters.')
 check(!required||value.trim(),name+' cannot be empty.')
 return value.trim()
}
function list(value,max,length,name){
 check(Array.isArray(value)&&value.length<=max,name+': use up to '+max+' lines.')
 return value.map(x=>text(x,length,name,true))
}
function named(value,known,max,name){
 only(value,Object.keys(known))
 return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,text(v,max,name,true)]))
}
const isDate=s=>/^\d{4}-\d\d-\d\d$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s
const texts={summary:[3000,'Overview'],soi:[600,'Statement of inquiry'],kc:[200,'Key concept'],rc:[200,'Related concepts'],gc:[200,'Global context']}
// English first, then Japanese, Korean and Chinese, which may be blank.
function texts4(value,max,name){
 check(Array.isArray(value)&&value.length===4)
 return value.map((t,i)=>text(t,max,name,i===0))
}
function cleanTerms(value,max,cleanOne){
 check(isObject(value)&&Object.keys(value).length<=max,'Use up to '+max+' changed words.')
 return Object.fromEntries(Object.entries(value).map(([t,v])=>{
 check(/^[^.\s_][^._]{0,79}$/.test(t)&&t===t.trim(),'A word can have up to 80 characters and no full stops.')
 return [t,cleanOne(v)]
 }))
}
function cleanTasks(value,built){
 check(Array.isArray(value)&&value.length<=30,'Use up to 30 tasks.')
 const seen=new Set()
 return value.map(t=>{
 only(t,['id','title','criteria','task','hints','checks','answer','hidden'])
 // Built-in tasks keep their id, which is their address. Added ones are x1, x2 and so on.
 const own=/^x\d{1,4}$/.test(t.id)
 check((own||built.some(b=>b.id===t.id))&&!seen.has(t.id)&&[undefined,true].includes(t.hidden));seen.add(t.id)
 const out={id:t.id}
 if(own||'title' in t)out.title=text(t.title??'',150,'Task name',true)
 if(own||'criteria' in t){check(['B','C','D','BC','CD','BCD'].includes(t.criteria),'Choose the criteria.');out.criteria=t.criteria}
 if(own||'task' in t)out.task=text(t.task??'',10000,'Task',true)
 if(own||'hints' in t)out.hints=list(t.hints??[],10,600,'Hints')
 if(own||'answer' in t)out.answer=text(t.answer??'',10000,'Example answer')
 if('checks' in t){only(t.checks,['B','C','D']);out.checks=Object.fromEntries(Object.entries(t.checks).map(([k,v])=>[k,list(v,15,300,'Check my work')]))}
 if(t.hidden)out.hidden=true
 return out
 })
}
function clean(key,value){
 if(key==='names'){
 only(value,['tabs','headings'])
 return {tabs:named(value.tabs??{},defaults.tabs,40,'Tab name'),headings:named(value.headings??{},defaults.headings,150,'Heading')}
 }
 if(key==='calendar'){
 check(Array.isArray(value)&&value.length<=100,'Use up to 100 competitions.')
 return value.map(x=>{
 only(x,['title','date','place','status'])
 check(x.date===''||isDate(x.date),'Check the dates.')
 check(['Tentative','Confirmed'].includes(x.status))
 return {title:text(x.title,150,'Competition name',true),date:x.date,place:text(x.place,200,'Place'),status:x.status}
 })
 }
 if(key.startsWith('practice-')&&Object.hasOwn(defaults.units,key.slice(9)))return cleanTasks(value,defaults.practice[key.slice(9)]||[])
 if(key==='words'){
 only(value,['meanings','units'])
 const meanings=cleanTerms(value.meanings??{},300,m=>texts4(m,600,'Meaning')),known=t=>Object.hasOwn(defaults.words,t)||Object.hasOwn(meanings,t)
 only(value.units??{},Object.keys(defaults.vocabulary))
 return {meanings,units:Object.fromEntries(Object.entries(value.units??{}).map(([k,u])=>{
 only(u,['added','removed','plain'])
 return [k,Object.fromEntries(Object.entries(u).map(([n,words])=>{
 const out=list(words,300,80,'Words');check(new Set(out).size===out.length&&out.every(known),'Check the words.')
 return [n,out]
 }))]
 }))}
 }
 if(key==='commands')return cleanTerms(value,60,c=>{
 only(c,['names','texts']);check(Array.isArray(c.names)&&c.names.length===3)
 return {names:c.names.map(n=>text(n,80,'Translated word')),texts:texts4(c.texts,1500,'Explanation')}
 })
 const unit=key.startsWith('unit-')&&Object.hasOwn(defaults.units,key.slice(5))&&defaults.units[key.slice(5)]
 check(unit)
 only(value,['title','assess','cats','skills','topics',...Object.keys(texts)])
 const out={}
 if('title' in value)out.title=text(value.title,150,'Unit name',true)
 for(const [k,[max,name]] of Object.entries(texts))if(k in value)out[k]=text(value[k],max,name)
 if('assess' in value)out.assess=list(value.assess,10,80,'Assessments')
 if('cats' in value)out.cats=list(value.cats,10,80,'ATL categories')
 if('skills' in value)out.skills=list(value.skills,20,300,'ATL skills')
 if('topics' in value){
 check(Array.isArray(value.topics)&&value.topics.length<=60,'Use up to 60 topics.')
 const seen=new Set()
 out.topics=value.topics.map(t=>{
 only(t,['n','title','text','hidden'])
 const own=t.n>100
 // Built-in topics keep their number, which links them to their address and explanation. Added ones start at 101.
 check(Number.isInteger(t.n)&&t.n>0&&t.n<100000&&(own||t.n<=unit.topics.length)&&!seen.has(t.n)&&[undefined,true].includes(t.hidden)&&(own||t.text===undefined))
 seen.add(t.n)
 return {n:t.n,...(own||t.title!==undefined)&&{title:text(t.title??'',150,'Topic name',true)},...t.text&&{text:text(t.text,10000,'Explanation')},...t.hidden&&{hidden:true}}
 })
 }
 return out
}
export async function publicSite(db){
 const rows=(await db.prepare('SELECT key,value FROM site WHERE '+newest+' AND value IS NOT NULL ORDER BY key').all()).results
 const site=Object.fromEntries(rows.map(r=>[r.key,JSON.parse(r.value)]))
 // Students are told which topics and tasks are removed, not what was in them.
 for(const [key,value] of Object.entries(site)){
 if(value.topics)value.topics=value.topics.map(t=>t.hidden?{n:t.n,hidden:true}:t)
 if(key.startsWith('practice-'))site[key]=value.map(t=>t.hidden?{id:t.id,hidden:true}:t)
 }
 return site
}
export async function adminSite(db){
 const rows=(await db.prepare('SELECT id,key,value FROM site WHERE '+newest).all()).results
 return {defaults,saved:Object.fromEntries(rows.map(r=>[r.key,{rev:r.id,value:JSON.parse(r.value)}]))}
}
export async function saveSite(db,{key,rev,value,undo},reply){
 let row
 try{
 check(typeof key==='string'&&Number.isInteger(rev))
 if(!undo)row=value===null?(clean(key,key==='calendar'||key.startsWith('practice-')?[]:{}),null):JSON.stringify(clean(key,value))
 }catch(err){if(err.invalid)return reply(400,'Not saved. '+err.message);throw err}
 const latest='coalesce((SELECT max(id) FROM site WHERE key=?),0)=?'
 const change=undo
 ?db.prepare('DELETE FROM site WHERE key=? AND id=? AND '+latest+' RETURNING id').bind(key,rev,key,rev)
 :db.prepare('INSERT INTO site(key,value) SELECT ?,? WHERE '+latest+' RETURNING id').bind(key,row,key,rev)
 const [changed,,now]=await db.batch([change,
 db.prepare('DELETE FROM site WHERE key=? AND id NOT IN (SELECT id FROM site WHERE key=? ORDER BY id DESC LIMIT ?)').bind(key,key,KEEP),
 db.prepare('SELECT id,value FROM site WHERE key=? ORDER BY id DESC LIMIT 1').bind(key)])
 if(!changed.results.length)return reply(409,'Not saved. This was changed in another tab. Copy your edits, then refresh.')
 const saved=now.results[0]
 return reply(200,{rev:saved?.id??0,value:saved?JSON.parse(saved.value):null})
}
