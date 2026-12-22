import { hashPassword } from "./security.ts";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
const io=createInterface({input:stdin,output:stdout});
const password=await io.question("Admin password: ");io.close();
if(password.length<14)throw new Error("Use at least 14 characters.");
console.log(await hashPassword(password));
