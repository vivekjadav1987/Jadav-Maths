// Signed login tokens, shared by the Worker (which issues them) and the Netlify login check (which reads them).
const text=new TextEncoder()
const encode=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
const decode=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
const key=(secret,use)=>{
 if(typeof secret!=='string'||secret.length<32)throw Error('SESSION_SECRET is missing or too short')
 return crypto.subtle.importKey('raw',text.encode(secret),{name:'HMAC',hash:'SHA-256'},false,[use])
}
// The purpose keeps a signature made for one job from being accepted for another.
export async function sign(secret,purpose,message){
 return encode(new Uint8Array(await crypto.subtle.sign('HMAC',await key(secret,'sign'),text.encode(purpose+'\n'+message))))
}
export async function verify(secret,purpose,message,signature){
 let bytes
 try{bytes=decode(signature)}catch{return false}
 return crypto.subtle.verify('HMAC',await key(secret,'verify'),bytes,text.encode(purpose+'\n'+message))
}
export async function issue(secret,session){
 const body=encode(text.encode(JSON.stringify(session)))
 return body+'.'+await sign(secret,'session',body)
}
export async function open(secret,token){
 const [body,signature,extra]=String(token||'').split('.')
 if(!body||!signature||extra!==undefined||!await verify(secret,'session',body,signature))return null
 const session=JSON.parse(new TextDecoder().decode(decode(body)))
 return ['student','teacher'].includes(session.role)&&session.exp>Date.now()/1000?session:null
}
