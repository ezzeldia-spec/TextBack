# Business TextBack MVP

Low-cost missed-call text-back and booking report for Orange County businesses. The first target is contractors; the typed configuration also includes estheticians, nail salons, and private college counselors. Deploy one Cloudflare Worker and one D1 database per business, with that business's own settings and secrets.

The system handles phone numbers and message metadata. It does not record calls or voicemail, collect customer names, or store inbound text bodies. Use outbound texts only to respond to the caller's request. Do not add promotional content to the missed-call templates.

## Business setup

Edit `business.config.ts` for each deployment:

- `businessType`: contractor, esthetician, nail salon, or private college counselor.
- `name`, `phone`, timezone, business hours and holidays.
- `bookingMode`: `link` sends the configured booking link; `callback` asks the caller to call the business phone to request a callback.
- `routingMode`: `ccf` by default, or `proxy`.
- Forward-to number, ring timeout, cooldown (60 minutes by default), average job value, retention days and SMS templates.

Both SMS templates include the business name and the exact opt-out sentence: `Reply STOP to opt out.` The callback option does not collect a callback request by text. Text replies other than STOP, START and HELP receive the configured not-monitored notice.

## Local and deployment setup

1. Install Node.js 20+ and run `npm install`.
2. Set the business details in `business.config.ts`.
3. Create a D1 database: `npx wrangler d1 create business-textback`. Put the returned ID in `wrangler.jsonc`.
4. Apply schema locally with `npm run db:local`; apply it remotely with `npx wrangler d1 execute business-textback --remote --file=./schema.sql`.
5. Copy `.dev.vars.example` to `.dev.vars`, fill credentials, and keep it out of version control. For deployment, set each value using `npx wrangler secret put SECRET_NAME`.
6. Generate `ADMIN_PASSWORD_HASH` using `npm run hash-password`; use a password of at least 14 characters.
7. Run `npm test`, then `npm run dev`. Keep `DRY_RUN=true` for demos. Set it to false only after Twilio and Turnstile are configured.

## Endpoints

- `POST /voice`: validates the Twilio signature. In ccf mode, each forwarded call is treated as missed, gets a short greeting and hangup, then SMS work runs under `ctx.waitUntil`.
- `POST /voice-status`: proxy mode texts on busy, no-answer, failed or canceled dialing, and ignores completed calls.
- `POST /sms-inbound`: handles `OptOutType` or exact trimmed STOP/START/HELP keywords. It never stores or logs inbound text bodies and returns empty TwiML for those keywords to avoid duplicate replies.
- `POST /sms-status`: updates delivery status and handles Twilio error 21610.
- `POST /web-lead`: accepts phone, `consent: true`, an allowed source and a valid Turnstile token. Other submitted fields are ignored. It records the consent wording and timestamp, then queues one text subject to opt-out and cooldown.
- `/admin`: password login, secure session cookie, call list, mark booked with undo, monthly totals and CSV export.

All Twilio endpoints validate `X-Twilio-Signature` with Web Crypto HMAC-SHA1 using the public webhook URL and form parameters. Configure the exact public scheme, hostname and path in Twilio. Do not log webhook bodies, phone numbers, message text or secrets.

## Twilio and forwarding

1. Provision a Twilio US number. Set its Voice webhook to `https://YOUR_WORKER/voice`, inbound Messaging webhook to `/sms-inbound`, and delivery callback to `/sms-status`.
2. Enable Twilio Advanced Opt-Out on the Messaging Service and associate the sender so `OptOutType` is supplied. Exact keyword fallback remains enabled.
3. Complete A2P 10DLC registration before sending application SMS from a US local long code. Twilio currently documents profile review taking 72+ hours and standard campaign review up to five business days; actual approval timing is not guaranteed. Separate this approval wait from hands-on setup time.
4. For ccf, configure carrier forwarding for busy and unanswered calls to Twilio. Test from another phone and confirm Twilio's `From` is the original caller's E.164 number. If the carrier replaces caller ID, do not enable text-back until caller identity is preserved.
5. For proxy, route the business number to Twilio and set `forwardTo` to the business direct line. Make sure the direct line cannot forward back to Twilio. Without press-1 screening, business voicemail can answer and appear as a completed call; test the ring timeout and voicemail behavior.

## Data and retention

| Location | Data | Retention and deletion |
| --- | --- | --- |
| Business D1 `calls` | Caller number, call time, after-hours flag, delivery state, booked mark | Deleted after `retentionDays` by the daily Cron Trigger. Monthly totals have no phone numbers and are retained indefinitely. |
| D1 `cooldowns`, `inbound_notices` | Caller number and last send time | Deleted after the configured retention period by Cron. |
| D1 `opt_outs` | Caller number and opt-out time | Kept through normal cleanup so opt-outs continue to be honored. Handle authorized deletion requests separately and also address Twilio's suppression state. |
| D1 `consent_records` | Caller number, source, exact wording and timestamp | Deleted after `retentionDays`. Select the business's retention period before launch. |
| D1 events, sessions and rate limits | Twilio message SID/status, hashed session tokens, IP-based rate keys | Event and session records expire after retention or session expiry; rate-limit keys expire after a day. |
| Twilio | Phone numbers, call/message metadata, outbound and inbound message content, delivery/error records | Set available Twilio log retention controls and use Twilio's documented deletion/API tools. D1 deletion does not delete Twilio data. Confirm account-specific retention and deletion behavior in the console and applicable account terms. |
| Cloudflare observability | Platform request metadata and exceptions | The application does not log inbound text bodies. Review Workers Logs/Logpush access, retention and deletion settings. |
| Admin browser/export | Session cookie and CSV containing full phone numbers | Session cookie expires after eight hours. Secure and delete downloaded CSV files under the business's policy. |

## Cloudflare free-plan limits

Current docs list Workers Free at 100,000 requests/day and 10 ms CPU per request; D1 Free at 5 million rows read/day, 100,000 rows written/day and 5 GB account storage. Exceeding D1 daily limits stops queries until reset. The one-database-per-business approach also reaches the free database-count limit quickly. Daily Cron runs in UTC and can be delayed. Upgrade before approaching those limits. Password hashing uses Web Crypto PBKDF2 with 210,000 iterations; measure it on the deployed Worker and use Workers Paid if it exceeds the free CPU ceiling. Do not weaken the hash cost to fit.

## Verification status

Unit tests cover E.164 normalization, caller self-number suppression, hours/holidays, daylight-saving transitions, PBKDF2 verification and proxy completed-call handling. D1 concurrency, webhook signature integration, retry races, admin/browser behavior, Turnstile and live Twilio forwarding/delivery still need deployment testing. No live phone or Cloudflare/Twilio account was available here.
