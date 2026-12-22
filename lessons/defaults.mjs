// Copies the built-in tab names, headings, calendar, unit overviews, vocabulary, criteria practice and command words from ../index.html into defaults.js for the dashboard.
// Run "node defaults.mjs" after changing any of them in index.html. test.mjs fails if they differ.
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const lines=readFileSync(new URL('../index.html',import.meta.url),'utf8').split('\n')
function constant(name){
 const start=lines.findIndex(l=>l.startsWith('const '+name+'='))
 for(let end=start+1;start>=0&&end<=start+150;end++)try{return Function(lines.slice(start,end).join('\n')+'\nreturn '+name)()}catch{}
 throw Error(name+' not found in index.html')
}
export function build(){
 const G=constant('G'),META=constant('META'),TOPICS=constant('UNIT_SKILL_GROUPS'),units={}
 for(const g of [6,7,8])G[g].units.forEach(([title,summary],i)=>{
 const {assess,soi,kc,rc,gc,atl}=META[g][i]
 units[g+'-'+(i+1)]={title,summary,assess,soi,kc,rc,gc,cats:atl.cats,skills:atl.skills,topics:TOPICS[g][i].map(t=>t[0])}
 })
 const {homeTab,...headings}=constant('HEADINGS')
 // The order of the tabs in the strip.
 const names=new Map(constant('TABS')),tabs={home:homeTab}
 for(const k of constant('STRIP'))tabs[k]=names.get(k)
 const checks=constant('PRACTICE_CHECKS'),year=Object.fromEntries(constant('YEARS').map(([g,,y])=>[g,y]))
 return {tabs,headings,calendar:constant('EVENTS').map(([title,date,place,status])=>({title,date,place,status})),units,
 words:Object.fromEntries(Object.entries(constant('VOCAB')).map(([t,[,...meaning]])=>[t,meaning])),vocabulary:constant('VOCAB_UNITS'),
 practice:constant('PRACTICE'),checks:Object.fromEntries(Object.entries(year).map(([g,y])=>[g,checks[y]])),
 commands:Object.fromEntries(constant('COMMANDS').map(c=>[c.word,{names:c.names.slice(1),texts:c.texts}]))}
}
export const source=()=>'// Made by defaults.mjs from ../index.html. Do not edit by hand.\nexport default '+JSON.stringify(build(),null,1)+'\n'
if(import.meta.url===pathToFileURL(process.argv[1]).href)writeFileSync(new URL('defaults.js',import.meta.url),source())
