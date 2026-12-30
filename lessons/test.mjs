import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {handle} from './worker.js'
const sql=new DatabaseSync(':memory:')
for(const i of [1,2,3,4,5])sql.exec(readFileSync('migrations/000'+i+'.sql','utf8'))
const DB={prepare(s){return {stmt:sql.prepare(s),args:[],bind(...args){this.args=args;return this},async first(){return this.stmt.get(...this.args)??null},async all(){return {results:this.stmt.all(...this.args)}},async run(){return this.stmt.run(...this.args)}}},batch(ops){
 sql.exec('BEGIN')
 try{const out=ops.map(o=>({results:o.stmt.all(...o.args)}));sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}
}}
const origin='https://local.test'
const call=(body,actor='test',p='/admin/content')=>handle(new Request(origin+p,body?{method:'PUT',headers:{origin,'content-type':'application/json','content-length':String(JSON.stringify(body).length)},body:JSON.stringify(body)}:{}),{DB},async()=>actor)
const pub=async()=> (await (await call(null,null,'/api/public')).json()).lessons
const data=await (await call()).json()
const l=data.lessons[0]
assert.equal(l.resources.length,2)
assert.equal((await call(data,null)).status,403)
const save=async(status=200)=>{const r=await call(data);assert.equal(r.status,status);if(status===200)data.version++}
const copy=structuredClone(l)
Object.assign(copy,{id:'copy',title:'New',last:true,resources:[],position:0})
l.last=false;l.position=1
data.lessons.push(copy)
for(const type of ['notes','slides','worksheets','homework'])for(let i=0;i<2;i++)copy.resources.push({id:type+i,title:type+i,url:'https://example.org/'+type+i,type})
await save()
assert.equal((await pub())[0].resources.length,8)
assert.equal((await call({...data,version:0})).status,409)
copy.resources[0].archived=true;copy.hiddenCategories=['slides'];copy.title='Updated'
await save()
assert.equal((await pub())[0].resources.length,5)
copy.archived=true;copy.last=false
await save()
assert.equal((await pub()).length,1)
copy.archived=false;copy.resources.splice(0,1);copy.hiddenCategories=[]
await save()
assert.equal((await pub())[0].resources.length,7)
copy.resources[0].url='javascript:bad'
await save(400)
copy.resources[0].url='https://example.org'
copy.unit=999
await save(400)
assert.equal((await pub())[0].unit,2)
copy.unit=1
copy.grade=6;copy.id='six'
await save(400)
data.lessons.pop();l.last=true
await save()
assert.equal((await pub()).length,1)
assert.equal((await pub())[0].last,1)
console.log('Passed',data.version,'transactions')
export {DB,call,pub,origin,sql}
