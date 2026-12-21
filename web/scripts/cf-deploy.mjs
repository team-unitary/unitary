// Builds the web app for Cloudflare and deploys it, pointing at the backend in NEXT_PUBLIC_API_URL.
// The URL comes from the environment or web/.env.production and is passed explicitly to the build,
// so a local .env.local (localhost) can never leak into the deployed app.
import { existsSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";

let url = process.env.NEXT_PUBLIC_API_URL;
if (!url && existsSync(".env.production")) {
  url = readFileSync(".env.production", "utf8").match(/^NEXT_PUBLIC_API_URL=(.*)$/m)?.[1]?.trim();
}
url = url?.replace(/\/+$/, "");
if (!url || /localhost|127\.0\.0\.1/.test(url) || !url.startsWith("https://")) {
  console.error("Set NEXT_PUBLIC_API_URL=https://<your backend> in web/.env.production first (see docs/DEPLOY_CLOUDFLARE.md).");
  process.exit(1);
}
console.log(`Deploying the web app against API ${url}\n`);
const env = { ...process.env, NEXT_PUBLIC_API_URL: url };
execSync("node scripts/sync-agent.mjs", { stdio: "inherit" });
execSync("npx opennextjs-cloudflare build", { stdio: "inherit", env });
execSync("npx opennextjs-cloudflare deploy", { stdio: "inherit", env });
