/**
 * Packs what the backend container needs into ./app, keeping the repo layout the backend expects:
 *   app/backend/src, app/backend/package.json (dependency versions pinned to what we test with)
 *   app/contracts/abi, app/contracts/deployments
 * The Dockerfile copies ./app. Run automatically by `npm run deploy`.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../..");
const out = join(here, "app");

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "backend"), { recursive: true });
cpSync(join(repo, "backend/src"), join(out, "backend/src"), { recursive: true });
cpSync(join(repo, "contracts/abi"), join(out, "contracts/abi"), { recursive: true });
cpSync(join(repo, "contracts/deployments"), join(out, "contracts/deployments"), { recursive: true });

// Pin each runtime dependency to the exact version installed (and tested) in the repo.
const pkg = JSON.parse(readFileSync(join(repo, "backend/package.json"), "utf8"));
const deps: Record<string, string> = {};
for (const name of Object.keys(pkg.dependencies ?? {})) {
  if (name === "@electric-sql/pglite") continue; // dev-only embedded DB; production uses DATABASE_URL
  const p = [join(repo, "backend/node_modules", name, "package.json"), join(repo, "node_modules", name, "package.json")].find(existsSync);
  if (!p) throw new Error(`${name} is not installed. Run npm install at the repo root first.`);
  deps[name] = JSON.parse(readFileSync(p, "utf8")).version;
}
writeFileSync(join(out, "backend/package.json"), JSON.stringify({ name: "unitary-backend", private: true, type: "module", dependencies: deps }, null, 2) + "\n");

for (const f of ["robinhoodTestnet.json"]) {
  if (!existsSync(join(out, "contracts/deployments", f))) console.warn(`warning: contracts/deployments/${f} is missing`);
}
console.log("bundled backend into deploy/backend/app:", Object.entries(deps).map(([n, v]) => `${n}@${v}`).join(", "));
