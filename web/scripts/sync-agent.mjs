// Copies the node agent into public/ so it is served from our own domain (https://<site>/node-agent.ts).
// Suppliers run it with a stock Node image: nothing depends on a third-party registry account.
import { copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
copyFileSync(join(web, "../node-agent/src/agent.ts"), join(web, "public/node-agent.ts"));
console.log("node agent copied to public/node-agent.ts");
