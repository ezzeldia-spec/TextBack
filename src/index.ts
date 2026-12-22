import { business } from "../business.config";
import type { Env } from "./types";
import { normalizePhone, validSmsRecipient } from "./phone";
import { isAfterHours } from "./time";
import { validTwilioSignature, twiml, xml, sendSms } from "./twilio";
import { claimCooldown, recordCall, rollbackClaim, purge } from "./store";
import { cookie, csrfToken, digest, verifyPassword } from "./security";
import { isMissedProxyDial } from "./routing";
import { missedCallMessage } from "./messages";

const JSON_HEADERS={"content-type":"application/json; charset=utf-8"};
function json(data:unknown,status=200){return new Response(JSON.stringify(data),{status,headers:JSON_HEADERS});}
async function form(request:Request,env:Env){const raw=await request.text();if(!await validTwilioSignature(request,env.TWILIO_AUTH_TOKEN,raw))throw new Error("signature");return new URLSearchParams(raw);}
async function delivered(db:D1Database,sid:string,month:string){await db.prepare("UPDATE calls SET delivery_status='delivered' WHERE message_sid=?").bind(sid).run();await db.prepare("UPDATE monthly_totals SET delivered=delivered+1 WHERE month=?").bind(month).run();}
async function runSend(env:Env, caller:string, sid:string, after:boolean, at:Date){
  const opted=await env.DB.prepare("SELECT 1 FROM opt_outs WHERE caller=?").bind(caller).first();if(opted){await env.DB.prepare("UPDATE calls SET delivery_status='opted_out' WHERE call_sid=?").bind(sid).run();return;}
  const claim=await claimCooldown(env.DB,caller,sid,at,business.cooldownMinutes); if(!claim)return;
  const result=await sendSms(env,caller,missedCallMessage(business,after));
  if(result.status==="failed"||result.status==="opted_out"){
    await rollbackClaim(env.DB,caller,sid);
    if(result.status==="opted_out")await env.DB.prepare("INSERT OR REPLACE INTO opt_outs(caller,opted_out_at) VALUES(?,?)").bind(caller,new Date().toISOString()).run();
    await env.DB.prepare("UPDATE calls SET delivery_status=? WHERE call_sid=?").bind(result.status,sid).run();return;
  }
  await env.DB.prepare("UPDATE calls SET delivery_status=?,message_sid=? WHERE call_sid=?").bind(result.status,result.sid??null,sid).run();
}
function adminPage():Response{return new Response(`<!doctype html><meta name="viewport" content="width=device-width"><title>Business TextBack Admin</title><h1>Business TextBack</h1><form method="post" action="/admin/login"><label>Password <input name="password" type="password" required></label><button>Sign in</button></form>`,{headers:{"content-type":"text/html; charset=utf-8"}});}
async function admin(request:Request,env:Env):Promise<Response>{
  const path=new URL(request.url).pathname;
  if(path==="/admin/login"&&request.method==="POST"){
    const ip=request.headers.get("CF-Connecting-IP")??"unknown", now=Date.now();
    const row=await env.DB.prepare("SELECT count,window_start FROM login_attempts WHERE key=?").bind(ip).first<{count:number;window_start:number}>();
    if(row&&now-row.window_start<900000&&row.count>=8)return new Response("Too many attempts",{status:429});
    const b=await request.formData();const ok=await verifyPassword(String(b.get("password")??""),env.ADMIN_PASSWORD_HASH);
    await env.DB.prepare("INSERT INTO login_attempts(key,count,window_start) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN ?-window_start>=900000 THEN 1 ELSE count+1 END,window_start=CASE WHEN ?-window_start>=900000 THEN ? ELSE window_start END").bind(ip,now,now,now,now).run();
    if(!ok)return new Response("Invalid login",{status:401});
    const token=crypto.randomUUID()+crypto.randomUUID(), exp=now+8*3600000;await env.DB.prepare("INSERT INTO sessions(token_hash,expires_at) VALUES(?,?)").bind(await digest(token),exp).run();
    return new Response(null,{status:303,headers:{Location:"/admin", "Set-Cookie":`session=${token}; HttpOnly; Secure; SameSite=Strict; Path=/admin; Max-Age=28800`}});
  }
  const token=cookie(request,"session");const session=token?await env.DB.prepare("SELECT expires_at FROM sessions WHERE token_hash=?").bind(await digest(token)).first<{expires_at:number}>():null;
  if(!session||session.expires_at<Date.now())return adminPage();
    const csrf=request.headers.get("X-CSRF-Token");
  if(path==="/admin/mark-booked"&&request.method==="POST"){
    if(!csrf||csrf!==await csrfToken(token!,env.SESSION_SECRET))return new Response("Forbidden",{status:403});
    const body=await request.json() as {sid:string;undo?:boolean};
    const row=await env.DB.prepare("SELECT received_at,booked_at FROM calls WHERE call_sid=?").bind(body.sid).first<{received_at:string;booked_at:string|null}>();if(!row)return new Response("Not found",{status:404});
    const change=body.undo?await env.DB.prepare("UPDATE calls SET booked_at=NULL WHERE call_sid=? AND booked_at IS NOT NULL").bind(body.sid).run():await env.DB.prepare("UPDATE calls SET booked_at=? WHERE call_sid=? AND booked_at IS NULL").bind(new Date().toISOString(),body.sid).run();
    if((change.meta.changes??0)>0)await env.DB.prepare("UPDATE monthly_totals SET bookings=MAX(0,bookings+?) WHERE month=?").bind(body.undo?-1:1,row.received_at.slice(0,7)).run();return json({ok:true});
  }
  if(path==="/admin/export.csv"){
    const rows=await env.DB.prepare("SELECT caller,received_at,delivery_status,after_hours,booked_at FROM calls ORDER BY received_at DESC").all();
    const lines=["phone,time,delivery_status,after_hours,booked_at",...(rows.results??[]).map((r:any)=>[r.caller,r.received_at,r.delivery_status,r.after_hours,r.booked_at??""].map(v=>`"${String(v).replaceAll('"','""')}"`).join(","))];
    return new Response(lines.join("\r\n"),{headers:{"content-type":"text/csv","content-disposition":"attachment; filename=business-report.csv"}});
  }
  const rows=await env.DB.prepare("SELECT call_sid,caller,received_at,delivery_status,after_hours,booked_at FROM calls ORDER BY received_at DESC LIMIT 500").all();
  const totals=await env.DB.prepare("SELECT * FROM monthly_totals ORDER BY month DESC LIMIT 12").all();
  const monthly=(totals.results??[]).map((r:any)=>({month:r.month,missed_calls:r.missed_calls,texts_delivered:r.delivered,after_hours_share:r.missed_calls?Number((r.after_hours/r.missed_calls*100).toFixed(1)):0,bookings:r.bookings,estimated_revenue:Number(r.bookings)*business.averageJobValue}));
  const csrfTokenValue=await csrfToken(token!,env.SESSION_SECRET);
  const calls=rows.results??[];
  return new Response(`<!doctype html><meta name="viewport" content="width=device-width"><h1>${xml(business.name)} report</h1><p>Estimated revenue uses bookings × average job value ($${business.averageJobValue}); it is an estimate.</p><a href="/admin/export.csv">Export CSV</a><h2>Recent calls</h2><table><thead><tr><th>Phone</th><th>Time</th><th>Status</th><th>After hours</th><th>Booked</th><th></th></tr></thead><tbody>${calls.map((r:any)=>`<tr><td>${xml(String(r.caller))}</td><td>${xml(String(r.received_at))}</td><td>${xml(String(r.delivery_status))}</td><td>${r.after_hours?"Yes":"No"}</td><td>${r.booked_at?"Yes":"No"}</td><td><button onclick="mark('${xml(String(r.call_sid))}',${r.booked_at?"true":"false"})">${r.booked_at?"Undo":"Mark booked"}</button></td></tr>`).join("")}</tbody></table><script>async function mark(sid,undo){await fetch('/admin/mark-booked',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':'${csrfTokenValue}'},body:JSON.stringify({sid,undo})});location.reload()}</script><h2>Monthly totals</h2><pre>${xml(JSON.stringify(monthly,null,2))}</pre>`,{headers:{"content-type":"text/html; charset=utf-8"}});
}
export default {
 async fetch(request:Request,env:Env,ctx:ExecutionContext):Promise<Response>{
  const path=new URL(request.url).pathname;
  if(path.startsWith("/admin"))return admin(request,env);
  if(path==="/voice"&&request.method==="POST"){
    let p:URLSearchParams;try{p=await form(request,env);}catch{return twiml();}
    const sid=p.get("CallSid")??"", caller=normalizePhone(p.get("From")??"");
    if(business.routingMode==="ccf"){
      if(sid&&caller&&validSmsRecipient(caller,business.phone,env.TWILIO_FROM_NUMBER)){
        const at=new Date(), after=isAfterHours(at,business);const fresh=await recordCall(env.DB,sid,caller,at,after,business);
        if(fresh)ctx.waitUntil(runSend(env,caller,sid,after,at).catch(()=>rollbackClaim(env.DB,caller,sid)));
      }
      return twiml(`<Say>${xml("Sorry we missed you. This line does not record messages. You may receive a text with the next step, or please call us back.")}</Say><Hangup/>`);
    }
    return twiml(`<Say>${xml("Please hold while we connect your call.")}</Say><Dial timeout="${business.ringTimeoutSeconds}" callerId="${xml(business.phone)}" action="/voice-status">${xml(business.forwardTo)}</Dial>`);
  }
  if(path==="/voice-status"&&request.method==="POST"){
    let p:URLSearchParams;try{p=await form(request,env);}catch{return twiml();}const status=p.get("DialCallStatus");
    if(isMissedProxyDial(status)){const caller=normalizePhone(p.get("From")??""),sid=p.get("CallSid")??"";if(caller&&sid&&validSmsRecipient(caller,business.phone,env.TWILIO_FROM_NUMBER)){const at=new Date(),after=isAfterHours(at,business);const fresh=await recordCall(env.DB,sid,caller,at,after,business);if(fresh)ctx.waitUntil(runSend(env,caller,sid,after,at).catch(()=>rollbackClaim(env.DB,caller,sid)));}}
    return twiml();
  }
  if(path==="/sms-inbound"&&request.method==="POST"){
    let p:URLSearchParams;try{p=await form(request,env);}catch{return twiml();}
    const caller=normalizePhone(p.get("From")??"");if(!caller)return twiml();const opt=p.get("OptOutType")?.toUpperCase();
    const keyword=(p.get("Body")??"").trim().toUpperCase();const type=opt??(["STOP","START","HELP"].includes(keyword)?keyword:"");const now=new Date().toISOString();
    if(type==="STOP")await env.DB.prepare("INSERT OR REPLACE INTO opt_outs(caller,opted_out_at) VALUES(?,?)").bind(caller,now).run();
    else if(type==="START")await env.DB.prepare("DELETE FROM opt_outs WHERE caller=?").bind(caller).run();
    else if(!type){const r=await env.DB.prepare("INSERT INTO inbound_notices(caller,sent_at) VALUES(?,?) ON CONFLICT(caller) DO UPDATE SET sent_at=excluded.sent_at WHERE inbound_notices.sent_at <= ?").bind(caller,now,new Date(Date.now()-business.cooldownMinutes*60000).toISOString()).run();if((r.meta.changes??0)>0)ctx.waitUntil(sendSms(env,caller,`This number is not monitored. Please call ${business.phone}.`).catch(()=>({status:"failed"})));}
    return twiml();
  }
  if(path==="/sms-status"&&request.method==="POST"){
    let p:URLSearchParams;try{p=await form(request,env);}catch{return new Response("",{status:403});}const sid=p.get("MessageSid")??"",status=p.get("MessageStatus")??"unknown",err=p.get("ErrorCode");
    const r=await env.DB.prepare("INSERT OR IGNORE INTO webhook_events(event_id,kind,created_at) VALUES(?,?,?)").bind(`status:${sid}:${status}`,"sms-status",new Date().toISOString()).run();
    if((r.meta.changes??0)>0){await env.DB.prepare("UPDATE calls SET delivery_status=? WHERE message_sid=?").bind(err==="21610"?"opted_out":status,sid).run();if(status==="delivered"){const row=await env.DB.prepare("SELECT received_at FROM calls WHERE message_sid=?").bind(sid).first<{received_at:string}>();if(row)await env.DB.prepare("UPDATE monthly_totals SET delivered=delivered+1 WHERE month=?").bind(row.received_at.slice(0,7)).run();}}
    return new Response("");
  }
  if(path==="/web-lead"&&request.method==="POST"){
    const ip=request.headers.get("CF-Connecting-IP")??"unknown", nowMs=Date.now();
    const rate=await env.DB.prepare("INSERT INTO login_attempts(key,count,window_start) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN window_start<=?-60000 THEN 1 ELSE count+1 END,window_start=CASE WHEN window_start<=?-60000 THEN ? ELSE window_start END WHERE window_start<=?-60000 OR count<10").bind(`lead:${ip}`,nowMs,nowMs,nowMs,nowMs,nowMs).run();
    if((rate.meta.changes??0)===0)return json({error:"rate limit"},429);
    const data=await request.json().catch(()=>({})) as Record<string,unknown>;const phone=normalizePhone(typeof data.phone==="string"?data.phone:"");
    if(data.consent!==true||!phone||!validSmsRecipient(phone,business.phone,env.TWILIO_FROM_NUMBER)||!(["website_form","google_ads","instagram","other"].includes(String(data.source))))return json({error:"invalid lead"},400);
    const token=String(data.turnstileToken??"");const check=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:token,remoteip:request.headers.get("CF-Connecting-IP")??""})}).then(r=>r.json()).catch(()=>({success:false})) as {success?:boolean};if(!check.success)return json({error:"bot check failed"},403);
    const sid=`web:${crypto.randomUUID()}`,at=new Date(),after=isAfterHours(at,business);const claim=await claimCooldown(env.DB,phone,sid,at,business.cooldownMinutes);if(!claim)return json({accepted:true,queued:false});
    const consentWording=`I agree to receive one text from ${business.name} in response to my request. Reply STOP to opt out.`;
    await env.DB.prepare("INSERT INTO consent_records(id,caller,source,wording,consented_at) VALUES(?,?,?,?,?)").bind(sid,phone,String(data.source),consentWording,at.toISOString()).run();
    await env.DB.prepare("INSERT OR IGNORE INTO calls(call_sid,caller,received_at,after_hours) VALUES(?,?,?,?)").bind(sid,phone,at.toISOString(),after?1:0).run();
    ctx.waitUntil(runSend(env,phone,sid,after,at).catch(()=>rollbackClaim(env.DB,phone,sid)));return json({accepted:true,queued:true},202);
  }
  return new Response("Not found",{status:404});
 },
 async scheduled(_controller:ScheduledController,env:Env){await purge(env.DB,business);}
};
