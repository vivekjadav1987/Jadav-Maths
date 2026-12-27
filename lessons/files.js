// Files uploaded in the dashboard. The bytes are in Workers KV (free, no payment card), the list is in D1.
const MB=1024*1024
export const FILE_LIMIT=20*MB
// The free plan stores 1 GB in total. Stopping earlier leaves room for the question bank (bank.js) and for deleted files that are still being cleared.
export const TOTAL_LIMIT=750*MB
export const FILE_ADDRESS=/^\/files\/[0-9a-f-]{36}$/
const office='application/vnd.openxmlformats-officedocument.'
const zip=[0x50,0x4b,3,4]
const kinds={
 pdf:['application/pdf',[0x25,0x50,0x44,0x46]],
 pptx:[office+'presentationml.presentation',zip],
 docx:[office+'wordprocessingml.document',zip],
 xlsx:[office+'spreadsheetml.sheet',zip],
 png:['image/png',[0x89,0x50,0x4e,0x47]],
 jpg:['image/jpeg',[0xff,0xd8,0xff]],
 jpeg:['image/jpeg',[0xff,0xd8,0xff]]
}
const setUp='File uploads are not set up yet.'
export async function listFiles(e,reply){
 const files=(await e.DB.prepare('SELECT id,name,size,at FROM files ORDER BY at DESC,name').all()).results
 return reply(200,{files,total:TOTAL_LIMIT})
}
export async function uploadFile(req,e,name,reply){
 if(!e.FILES)return reply(503,setUp)
 name=String(name||'').replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g,' ').trim()
 const kind=kinds[name.split('.').pop().toLowerCase()]
 if(!kind||name.length>200||!name.includes('.'))return reply(400,'Choose a PDF, PowerPoint (.pptx), Word (.docx), Excel (.xlsx), PNG or JPG file.')
 const tooLarge=()=>reply(413,'This file is over 20 MB. Make it smaller, or use a link.')
 if(Number(req.headers.get('content-length'))>FILE_LIMIT)return tooLarge()
 const bytes=await req.arrayBuffer()
 if(bytes.byteLength>FILE_LIMIT)return tooLarge()
 const start=new Uint8Array(bytes,0,Math.min(4,bytes.byteLength))
 if(!kind[1].every((b,i)=>start[i]===b))return reply(400,'This file does not match its type. Open it, save it again and retry.')
 const {used}=await e.DB.prepare('SELECT coalesce(sum(size),0) used FROM files').first()
 if(used+bytes.byteLength>TOTAL_LIMIT)return reply(413,'The file storage is full. Delete files you no longer use.')
 const id=crypto.randomUUID()
 await e.FILES.put(id,bytes)
 try{await e.DB.prepare('INSERT INTO files(id,name,type,size) VALUES(?,?,?,?)').bind(id,name,kind[0],bytes.byteLength).run()}
 catch(err){await e.FILES.delete(id);throw err}
 return reply(200,{id,name,size:bytes.byteLength,url:'/files/'+id})
}
export async function deleteFile(e,id,reply){
 if(!e.FILES)return reply(503,setUp)
 await e.FILES.delete(String(id))
 await e.DB.prepare('DELETE FROM files WHERE id=?').bind(String(id)).run()
 return reply(200,'File deleted.')
}
export async function sendFile(e,id,headers,reply){
 const file=e.FILES&&await e.DB.prepare('SELECT name,type FROM files WHERE id=?').bind(id).first()
 const body=file&&await e.FILES.get(id,'stream')
 if(!body)return reply(404,'This file is not available.')
 const shown=/^image\/|pdf$/.test(file.type)?'inline':'attachment'
 const {['Content-Security-Policy']:_,...rest}=headers // browsers' own PDF viewers break under it, and no type here can run code
 return new Response(body,{headers:{...rest,'Cache-Control':'private, max-age=3600','Content-Type':file.type,'Content-Disposition':shown+"; filename*=UTF-8''"+encodeURIComponent(file.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16))}})
}
