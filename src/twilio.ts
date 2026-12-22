export async function validTwilioSignature(request: Request, token: string, rawBody: string): Promise<boolean> {
  const signature = request.headers.get("X-Twilio-Signature"); if (!signature) return false;
  const url = new URL(request.url).toString();
  const params = new URLSearchParams(rawBody); const keys = [...new Set([...params.keys()])].sort();
  let data = url; for (const k of keys) data += k + (params.getAll(k).sort().join(""));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(token), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
  const expected = btoa(String.fromCharCode(...mac));
  return timingSafeEqual(signature, expected);
}
function timingSafeEqual(a: string,b: string): boolean { if(a.length!==b.length)return false; let n=0; for(let i=0;i<a.length;i++) n |= a.charCodeAt(i)^b.charCodeAt(i); return n===0; }
export const xml = (s: string) => s.replace(/[<>&'\"]/g, c => ({"<":"&lt;",">":"&gt;","&":"&amp;","'":"&apos;",'"':"&quot;"}[c]!));
export function twiml(body = ""): Response { return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`, { headers: { "content-type":"text/xml; charset=utf-8" } }); }
export async function sendSms(env: { DRY_RUN: string; TWILIO_ACCOUNT_SID: string; TWILIO_AUTH_TOKEN: string; TWILIO_FROM_NUMBER: string; PUBLIC_BASE_URL: string }, to: string, body: string): Promise<{ sid?: string; status: string; error?: string }> {
  if (env.DRY_RUN === "true") { console.info("DRY_RUN outbound SMS", body); return { status: "dry_run" }; }
  const form = new URLSearchParams({ To: to, From: env.TWILIO_FROM_NUMBER, Body: body, StatusCallback: `${env.PUBLIC_BASE_URL}/sms-status` });
  const auth = btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`);
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, { method:"POST", headers:{ Authorization:`Basic ${auth}`, "content-type":"application/x-www-form-urlencoded" }, body:form });
  const data = await res.json() as { sid?:string; status?:string; code?:number; message?:string };
  if (!res.ok) return { status: data.code === 21610 ? "opted_out" : "failed", error: String(data.code ?? res.status) };
  return { sid:data.sid, status:data.status ?? "queued" };
}
