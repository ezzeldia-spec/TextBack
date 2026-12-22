import type { Config } from "./types";
export function missedCallMessage(config:Config,afterHours:boolean):string{
  const action=config.bookingMode==="link"?`Book here: ${config.bookingUrl}`:`Call ${config.phone} to request a callback.`;
  const template=afterHours?config.templates.afterHours:config.templates.business;
  return template.replaceAll("{{business}}",config.name).replaceAll("{{action}}",action);
}
