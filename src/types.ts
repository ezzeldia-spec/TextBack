import type { BusinessConfig } from "../business.config";
export interface Env { DB: D1Database; TWILIO_ACCOUNT_SID: string; TWILIO_AUTH_TOKEN: string; TWILIO_FROM_NUMBER: string; ADMIN_PASSWORD_HASH: string; SESSION_SECRET: string; TURNSTILE_SECRET: string; DRY_RUN: string; PUBLIC_BASE_URL: string; }
export type Config = BusinessConfig;
