import type { Config } from "./types";
import { monthKey } from "./time";
export async function claimCooldown(db: D1Database, caller: string, sid: string, now: Date, minutes: number): Promise<boolean> {
  const cutoff = new Date(now.getTime() - minutes * 60_000).toISOString();
  const r = await db.prepare("INSERT INTO cooldowns(caller,claimed_at,call_sid) VALUES(?,?,?) ON CONFLICT(caller) DO UPDATE SET claimed_at=excluded.claimed_at,call_sid=excluded.call_sid WHERE cooldowns.claimed_at <= ?").bind(caller, now.toISOString(), sid, cutoff).run();
  return (r.meta.changes ?? 0) > 0;
}
export async function recordCall(db:D1Database, sid:string, caller:string, at:Date, after:boolean, config:Config):Promise<boolean>{
  const r=await db.prepare("INSERT OR IGNORE INTO calls(call_sid,caller,received_at,after_hours) VALUES(?,?,?,?)").bind(sid,caller,at.toISOString(),after?1:0).run();
  if((r.meta.changes??0)===0)return false;
  const month=monthKey(at,config.timezone);
  await db.prepare("INSERT INTO monthly_totals(month,missed_calls,after_hours) VALUES(?,1,?) ON CONFLICT(month) DO UPDATE SET missed_calls=missed_calls+1,after_hours=after_hours+excluded.after_hours").bind(month,after?1:0).run();
  return true;
}
export async function rollbackClaim(db:D1Database, caller:string, sid:string):Promise<void>{ await db.prepare("DELETE FROM cooldowns WHERE caller=? AND call_sid=?").bind(caller,sid).run(); }
export async function purge(db:D1Database, config:Config, now=new Date()):Promise<void>{
  const cutoff=new Date(now.getTime()-config.retentionDays*86400000).toISOString();
  await db.batch([
    db.prepare("DELETE FROM calls WHERE received_at < ?").bind(cutoff),
    db.prepare("DELETE FROM cooldowns WHERE claimed_at < ?").bind(cutoff),
    db.prepare("DELETE FROM inbound_notices WHERE sent_at < ?").bind(cutoff),
    db.prepare("DELETE FROM webhook_events WHERE created_at < ?").bind(cutoff),
    db.prepare("DELETE FROM consent_records WHERE consented_at < ?").bind(cutoff),
    db.prepare("DELETE FROM login_attempts WHERE window_start < ?").bind(now.getTime()-86400000),
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now.getTime())
  ]);
}
