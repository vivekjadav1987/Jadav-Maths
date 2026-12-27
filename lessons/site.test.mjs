// Site content and uploaded files, through the site's login check and the Worker.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DB,sql} from './test.mjs'
import {handle} from './worker.js'
import {source} from './defaults.mjs'
import {issue} from './session.js'
assert.equal(readFileSync('defaults.js','utf8'),source(),'index.html changed: run "node defaults.mjs"')

const secret='test-secret-test-secret-test-secret',exp=Date.now()/1000+3600
sql.prepare("INSERT OR REPLACE INTO teacher VALUES(1,'salt','hash')").run()
const cookie=async session=>'__Host-jadav='+await issue(secret,{exp,...session})
const teacher=await cookie({role:'teacher',password:'salt'}),student=await cookie({role:'student'})
const store=new Map()
const e={DB,SESSION_SECRET:secret,ADMIN_EMAIL:'teacher@example.com',ASSETS:{fetch:async url=>new Response(readFileSync('private'+new URL(url).pathname))},FILES:{put:async(k,v)=>store.set(k,v),get:async(k,type)=>type==='json'&&store.has(k)?JSON.parse(store.get(k)):store.get(k)??null,delete:async k=>store.delete(k),list:async({prefix})=>({keys:[...store.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})),list_complete:true})}}
globalThis.fetch=async(url,init={})=>handle(new Request(url,{...init,headers:{...init.headers,...init.body&&{'content-length':String(init.body.byteLength)}}}),e,async()=>null)
globalThis.Netlify={env:{get:()=>secret}}
const {default:site}=await import('../netlify/edge-functions/login.js')
const origin='https://jadavmaths.com'
const visit=(path,{as,body,type='application/json',method=body===undefined?'GET':'PUT'}={})=>site(new Request(origin+path,{method,headers:{'sec-fetch-dest':'empty',...method!=='GET'&&{origin,'content-type':type},...as&&{cookie:as}},body:body===undefined?undefined:type==='application/json'?JSON.stringify(body):body}),{ip:'1.2.3.4',deploy:{context:'production'}})
const save=async(body,status=200,as=teacher)=>{const r=await visit('/admin/site',{as,body}),out=await r.json();assert.equal(r.status,status,JSON.stringify(out));return out}
const shown=async()=>(await (await handle(new Request(origin+'/api/public'),e,async()=>null)).json()).site

// Only the teacher can read or change it.
for(const as of [null,student]){assert.equal((await visit('/admin/site',{as})).status,401);await save({key:'names',rev:0,value:{}},401,as)}
assert.deepEqual(await shown(),{})
const {defaults,saved}=await (await visit('/admin/site',{as:teacher})).json()
assert.deepEqual(saved,{});assert.equal(Object.keys(defaults.units).length,14)

// Save, reject a stale save, undo step by step, go back to the original.
const one=await save({key:'names',rev:0,value:{tabs:{games:' Play '},headings:{}}})
assert.deepEqual((await shown()).names.tabs,{games:'Play'})
await save({key:'names',rev:0,value:{tabs:{games:'Old tab'}}},409)
const two=await save({key:'names',rev:one.rev,value:{tabs:{games:'Fun'}}})
const back=await save({key:'names',rev:two.rev,undo:true})
assert.deepEqual(back,{rev:one.rev,value:one.value})
const original=await save({key:'names',rev:one.rev,value:null})
assert.equal(original.value,null);assert.deepEqual(await shown(),{})
assert.equal((await save({key:'names',rev:original.rev,undo:true})).value.tabs.games,'Play')
assert.deepEqual(await save({key:'names',rev:one.rev,undo:true}),{rev:0,value:null})
await save({key:'names',rev:0,undo:true},409)

// Entries are checked.
const event={title:'AMC 8',date:'2027-01-25',place:'',status:'Tentative'}
for(const [key,value] of [['names',{tabs:{nope:'x'}}],['names',{tabs:{games:' '}}],['names',{tabs:{games:'x'.repeat(41)}}],['names',{other:1}],['secret',{}],['unit-7-9',{}],['unit-toString',{}],['calendar',{}],
 ['calendar',[{...event,date:'2027-02-30'}]],['calendar',[{...event,status:'Maybe'}]],['calendar',[{...event,title:''}]],['calendar',[{...event,link:'x'}]],
 ['unit-7-2',{title:''}],['unit-7-2',{assess:'Criterion A'}],['unit-7-2',{topics:[{n:99}]}],['unit-7-2',{topics:[{n:1},{n:1}]}],['unit-7-2',{topics:[{n:101}]}],['unit-7-2',{topics:[{n:1,text:'x'}]}]])await save({key,rev:0,value},400)
await save({key:'calendar',rev:0,value:[event,{...event,date:''}]})
assert.equal((await shown()).calendar.length,2)
const unit={title:'Chance',assess:['Criterion B'],topics:[{n:2},{n:101,title:'New',text:'Hello'},{n:102,title:'Private',text:'Not ready',hidden:true},{n:1,hidden:true}]}
await save({key:'unit-7-2',rev:0,value:unit})
assert.deepEqual((await shown())['unit-7-2'].topics,[{n:2},{n:101,title:'New',text:'Hello'},{n:102,hidden:true},{n:1,hidden:true}])
// Criteria practice tasks, vocabulary and command words.
const task={id:'x1',title:'New task',criteria:'CD',task:'Find it.',hints:['Look.'],answer:'',checks:{C:['I did it.']}},meaning=['A','','',''],command={names:['','',''],texts:meaning}
for(const [key,value] of [['practice-7-9',[]],['practice-7-4',{}],['practice-7-4',[{id:'nope',title:'x'}]],['practice-7-4',[{...task,title:''}]],['practice-7-4',[{...task,criteria:'A'}]],['practice-7-4',[task,task]],['practice-7-4',[{id:'b',extra:1}]],['practice-7-4',[{id:'b',checks:{A:[]}}]],
 ['words',{meanings:{New:['','','','']}}],['words',{meanings:{'a.b':meaning}}],['words',{units:{'7-9':{}}}],['words',{units:{'7-4':{added:['Unknown']}}}],['words',{units:{'7-4':{plain:['Angle','Angle']}}}],
 ['commands',{Verify:{names:['',''],texts:meaning}}],['commands',{Verify:{names:['','',''],texts:['','','','']}}]])await save({key,rev:0,value},400)
await save({key:'practice-7-4',rev:0,value:[{id:'b',title:'Rows of cubes'},{id:'cd',title:'Secret',hidden:true},task]})
await save({key:'words',rev:0,value:{meanings:{Angle:meaning,New:meaning},units:{'7-4':{added:['New'],removed:['Ray'],plain:['Line']}}}})
await save({key:'commands',rev:0,value:{Verify:command,Sketch:command}})
const live=await shown()
assert.deepEqual(live['practice-7-4'],[{id:'b',title:'Rows of cubes'},{id:'cd',hidden:true},task])
assert.deepEqual(live.words.units,{'7-4':{added:['New'],removed:['Ray'],plain:['Line']}});assert.deepEqual(Object.keys(live.commands),['Verify','Sketch'])
await save({key:'practice-6-2',rev:0,value:null})
// The lessons still load if the saved edits can't be read.
sql.exec('ALTER TABLE site RENAME TO broken');assert.deepEqual(await shown(),{});sql.exec('ALTER TABLE broken RENAME TO site')

// Files
const pdf=new TextEncoder().encode('%PDF-1.7 test'),octet='application/octet-stream'
const upload=(name,body,as=teacher)=>visit('/admin/files?name='+encodeURIComponent(name),{as,body,type:octet})
assert.equal((await upload('a.pdf',pdf,student)).status,401)
for(const [name,body] of [['a.html',pdf],['a.svg',pdf],['pdf',pdf],['a.pdf',new Uint8Array([1,2,3,4])],['a.pdf',new Uint8Array(0)],['a.png',pdf]])assert.equal((await upload(name,body)).status,400,name)
const large=new Uint8Array(20*1024*1024+1);large.set(pdf);assert.equal((await upload('a.pdf',large)).status,413)
assert.equal((await visit('/admin/files?name=a.pdf',{as:teacher,body:{}})).status,403)
assert.equal(store.size,0)
const added=await (await upload('数学 "1"/x.pdf',pdf)).json()
assert.match(added.url,/^\/files\/[0-9a-f-]{36}$/)
assert.equal((await visit(added.url)).status,401)
for(const as of [student,teacher]){
 const r=await visit(added.url,{as});assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'application/pdf');assert.match(r.headers.get('content-disposition'),/^inline; filename\*=UTF-8''%E6%95%B0/);assert.equal(r.headers.get('x-content-type-options'),'nosniff')
 assert.deepEqual(new Uint8Array(await r.arrayBuffer()),pdf)
}
assert.equal((await visit('/admin'+added.url,{as:teacher})).status,200)
assert.equal((await visit('/admin'+added.url,{as:student})).status,401)
assert.equal((await handle(new Request(origin+'/site'+added.url),e,async()=>null)).status,401)
assert.equal((await visit('/files/../admin/content',{as:student})).status,401)
assert.equal((await visit('/files/nope',{as:student})).status,404)
// A lesson can use the file, but no other address without https.
const content=await (await visit('/admin/content',{as:teacher})).json(),lesson=content.lessons[0]
lesson.resources[0].url=added.url
assert.equal((await visit('/admin/content',{as:teacher,body:content})).status,200)
lesson.resources[0].url='/files/x';content.version++
assert.equal((await visit('/admin/content',{as:teacher,body:content})).status,400)
sql.prepare('INSERT INTO files(id,name,type,size) VALUES(?,?,?,?)').run('big','big.pdf','application/pdf',900*1024*1024)
assert.equal((await upload('b.pdf',pdf)).status,413)
assert.equal((await visit('/admin/files/delete',{as:student,body:{id:added.id}})).status,401)
assert.equal((await visit('/admin/files/delete',{as:teacher,body:{id:added.id}})).status,200)
assert.equal((await visit(added.url,{as:student})).status,404)
assert.equal((await (await visit('/admin/files',{as:teacher})).json()).files.length,1)
// Question bank: only the teacher can upload it or open any part of it, and a new version replaces the old one.
const bank='/admin/question-bank',bytes=t=>new TextEncoder().encode(t)
const send=(version,name,text,as=teacher)=>visit(bank+'/upload?version='+version+'&name='+encodeURIComponent(name),{as,body:bytes(text),type:octet})
const finish=(version,as=teacher)=>visit(bank+'/finish',{as,body:{version,name:'Bank',files:3,size:9}})
const first=crypto.randomUUID(),second=crypto.randomUUID(),before=store.size
assert.equal(await (await visit(bank+'/status',{as:teacher})).json(),null)
for(const as of [null,student]){assert.equal((await send(first,'data.js','x',as)).status,401);assert.equal((await finish(first,as)).status,401)}
for(const name of ['../bank','pics/../x.js','a.html','pics/a.png','','index.html',first+'/index.html'])assert.equal((await send(first,name,'x')).status,400,name)
assert.equal((await send('nope','data.js','x')).status,400);assert.equal((await finish(first)).status,400);assert.equal(store.size,before)
for(const name of ['jspdf.umd.min.js','data.js','pics/AMC8-2026.js'])assert.equal((await send(first,name,'one '+name)).status,200)
assert.equal((await visit(bank+'/data.js',{as:teacher})).status,404) // not in use until finished
assert.equal((await finish(first)).status,200)
for(const path of ['','/','/index.html','/data.js','/pics/AMC8-2026.js','/status']){
 for(const as of [null,student])assert.equal((await visit(bank+path,{as})).status,401,path)
 const direct=await handle(new Request(origin+'/site'+bank+path),e,async()=>null);assert.equal(direct.status,401)
 assert.equal((await handle(new Request(origin+bank+path),e,async()=>null)).status,403)
 const r=await visit(bank+path,{as:teacher});assert.equal(r.status,200,path);assert.equal(r.headers.get('cache-control'),'no-store')
}
const picture=await visit(bank+'/pics/AMC8-2026.js',{as:teacher})
assert.match(picture.headers.get('content-type'),/^text\/javascript/);assert.equal(new TextDecoder().decode(await picture.arrayBuffer()),'one pics/AMC8-2026.js')
assert.match(await (await visit(bank+'/index.html',{as:teacher})).text(),/<title>Question bank/)
await send(second,'data.js','two')
assert.equal(await (await visit(bank+'/data.js',{as:teacher})).text().then(t=>t.slice(0,3)),'one')
await finish(second)
assert.equal(new TextDecoder().decode(await (await visit(bank+'/data.js',{as:teacher})).arrayBuffer()),'two')
assert.equal([...store.keys()].filter(k=>k.startsWith('bank/'+first)).length,0);assert.equal(store.size,before+2)
delete e.FILES;assert.equal((await visit(bank,{as:teacher})).status,503);assert.equal((await upload('a.pdf',pdf)).status,503)
console.log('Passed site content and files')
