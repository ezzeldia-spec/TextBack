import test from "node:test";
import assert from "node:assert/strict";
import { normalizePhone, validSmsRecipient } from "../src/phone.ts";
import { isAfterHours } from "../src/time.ts";
import { business } from "../business.config.ts";
import { hashPassword, verifyPassword } from "../src/security.ts";
import { isMissedProxyDial } from "../src/routing.ts";
import { missedCallMessage } from "../src/messages.ts";

test("normalizes strict E.164 and US numbers",()=>{assert.equal(normalizePhone("+14155552671"),"+14155552671");assert.equal(normalizePhone("(415) 555-2671"),"+14155552671");assert.equal(normalizePhone("14155552671"),"+14155552671");});
test("rejects invalid and self numbers",()=>{assert.equal(normalizePhone("555-12"),null);assert.equal(validSmsRecipient("+14155552671","+14155552671","+14155552672"),false);});
test("uses local hours and holidays",()=>{const c={...business,holidays:["2026-12-25"]};assert.equal(isAfterHours(new Date("2026-12-22T18:00:00Z"),c),false);assert.equal(isAfterHours(new Date("2026-12-22T16:00:00Z"),c),true);assert.equal(isAfterHours(new Date("2026-12-25T19:00:00Z"),c),true);});
test("handles daylight saving transitions",()=>{assert.equal(isAfterHours(new Date("2026-03-08T16:30:00Z"),business),true);assert.equal(isAfterHours(new Date("2026-11-01T17:30:00Z"),business),true);});
test("verifies Web Crypto PBKDF2 hashes",async()=>{const hash=await hashPassword("example password");assert.ok(hash.startsWith("pbkdf2$210000$"));assert.equal(await verifyPassword("example password",hash),true);assert.equal(await verifyPassword("wrong",hash),false);});
test("proxy ignores completed calls and texts other terminal dial states",()=>{assert.equal(isMissedProxyDial("completed"),false);for(const s of ["busy","no-answer","failed","canceled",null])assert.equal(isMissedProxyDial(s),true);});
test("missed-call texts are non-promotional and use the chosen next step",async()=>{const {business}=await import("../business.config.ts");const link=missedCallMessage(business,false);assert.match(link,/Book here: https:\/\/example\.com\/book/);assert.match(link,/Reply STOP to opt out\.$/);assert.doesNotMatch(link,/discount|sale|special offer/i);const callback=missedCallMessage({...business,bookingMode:"callback"},true);assert.match(callback,/currently closed/);assert.match(callback,/request a callback/);assert.match(callback,/Reply STOP to opt out\.$/);});
