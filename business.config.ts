export const business = {
  businessType: "contractor" as "contractor" | "esthetician" | "nail_salon" | "private_college_counselor",
  name: "Orange County Demo Contractor",
  phone: "+19495550100",
  bookingMode: "link" as "link" | "callback",
  bookingUrl: "https://example.com/book",
  timezone: "America/Los_Angeles",
  businessHours: { mon: ["09:00", "17:00"], tue: ["09:00", "17:00"], wed: ["09:00", "17:00"], thu: ["09:00", "17:00"], fri: ["09:00", "17:00"] } as Record<string, [string, string]>,
  holidays: [] as string[],
  routingMode: "ccf" as "ccf" | "proxy",
  forwardTo: "+19495550100",
  ringTimeoutSeconds: 20,
  cooldownMinutes: 60,
  averageJobValue: 250,
  retentionDays: 90,
  templates: {
    business: "Sorry we missed your call to {{business}}. {{action}} Reply STOP to opt out.",
    afterHours: "Sorry we missed your call to {{business}}. We are currently closed. {{action}} Reply STOP to opt out."
  }
};

export type BusinessConfig = typeof business;
