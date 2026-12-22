export async function hashPassword(password:string, salt=crypto.getRandomValues(new Uint8Array(16)), iterations=210000):Promise<string>{
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);
  const bits=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt,iterations},key,256);
  return `pbkdf2$${iterations}$${btoa(String.fromCharCode(...salt))}$${btoa(String.fromCharCode(...new Uint8Array(bits)))}`;
}
export async function verifyPassword(password:string, stored:string):Promise<boolean>{try{const [kind,n,salt,expected]=stored.split("$");if(kind!=="pbkdf2")return false;const actual=await hashPassword(password,Uint8Array.from(atob(salt),c=>c.charCodeAt(0)),Number(n));return constantEqual(actual.split("$")[3],expected);}catch{return false;}}
function constantEqual(a:string,b:string){if(a.length!==b.length)return false;let x=0;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);return x===0;}
export async function digest(value:string):Promise<string>{const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return btoa(String.fromCharCode(...new Uint8Array(b)));}
export async function csrfToken(session:string,secret:string):Promise<string>{const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);const b=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(session));return btoa(String.fromCharCode(...new Uint8Array(b)));}
export function cookie(request:Request,name:string):string|null{const raw=request.headers.get("Cookie")??"";return raw.split(";").map(s=>s.trim()).find(s=>s.startsWith(`${name}=`))?.slice(name.length+1)??null;}
