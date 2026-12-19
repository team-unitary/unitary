/**
 * Uploads the backend's settings to Cloudflare as Worker secrets, without printing any value.
 * Reads a base env file (default: backend/.env.testnet) and applies deploy/backend/.env.cloudflare on top
 * (DATABASE_URL, PUBLIC_ORIGIN and anything that differs in the cloud).
 *   npm run secrets                       # testnet
 *   npm run secrets -- ../../backend/.env.mainnet
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const baseFile = resolve(process.argv[2] ?? join(here, "../../backend/.env.testnet"));
const overrideFile = join(here, ".env.cloudflare");

const parse = (file: string) => {
  const out: Record<string, string> = {};
  for (const raw of readFileSync(file, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const i = line.indexOf("=");
    if (i < 1) continue;
    let v = line.slice(i + 1).trim();
    if (!/^["']/.test(v)) v = v.replace(/\s+#.*$/, "");
    v = v.replace(/^(["'])(.*)\1$/, "$2");
    out[line.slice(0, i).trim()] = v;
  }
  return out;
};

if (!existsSync(baseFile)) throw new Error(`${baseFile} not found`);
if (!existsSync(overrideFile)) throw new Error(`Create ${overrideFile} from .env.cloudflare.example first (DATABASE_URL, PUBLIC_ORIGIN).`);
const vars = { ...parse(baseFile), ...parse(overrideFile) };
for (const k of ["PORT", "HOST", "DATA_DIR", "NODE_ENV"]) delete vars[k]; // set by the Worker / wrangler.jsonc
for (const [k, v] of Object.entries(vars)) if (v === "") delete vars[k];

const missing = ["DATABASE_URL", "PUBLIC_ORIGIN", "RPC_URL", "SETTLER_PRIVATE_KEY", "SESSION_SECRET", "KEY_ENCRYPTION_KEY", "ADMIN_TOKEN"].filter((k) => !vars[k]);
if (missing.length) throw new Error(`Missing: ${missing.join(", ")}`);
if (!/^postgres(ql)?:\/\//.test(vars.DATABASE_URL)) throw new Error("DATABASE_URL must be a postgres:// URL (from Neon).");
if (/localhost|127\.0\.0\.1/.test(vars.RPC_URL)) throw new Error("RPC_URL points at localhost; use the public Robinhood Chain RPC.");

const tmp = join(tmpdir(), `unitary-secrets-${randomBytes(6).toString("hex")}.json`);
writeFileSync(tmp, JSON.stringify(vars), { mode: 0o600 });
try {
  execFileSync("npx", ["wrangler", "secret", "bulk", tmp], { cwd: here, stdio: ["ignore", "inherit", "inherit"] });
} finally {
  rmSync(tmp, { force: true });
}
console.log(`\nUploaded ${Object.keys(vars).length} settings (values not shown): ${Object.keys(vars).sort().join(", ")}`);
console.log("A running backend keeps its old settings until it restarts: run `npm run deploy` again to apply them.");
