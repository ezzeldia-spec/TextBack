export function normalizePhone(value: string): string | null {
  const s = value.trim();
  if (/^\+[1-9]\d{7,14}$/.test(s)) return s;
  const digits = s.replace(/[ ().-]/g, "");
  if (/^\d{10}$/.test(digits)) return `+1${digits}`;
  if (/^1\d{10}$/.test(digits)) return `+${digits}`;
  return null;
}
export function validSmsRecipient(from: string, businessNumber: string, twilio: string): boolean { return !!from && from !== businessNumber && from !== twilio; }
