// Sign in with the browser: the agent shows a short code, the user approves it in the web app with their wallet,
// and the agent receives an API key. Nothing is pasted, and the wallet's key never comes near the terminal.
import { spawn } from "node:child_process";
import { UnitaryError } from "@unitary/sdk";
import { publicApi } from "./client.ts";
import { isApiKey, UsageError } from "./store.ts";

export type LoginStart = { code: string; url: string; pollToken: string; expiresIn: number; interval: number };
type Poll = { status: "pending" } | { status: "approved"; apiKey: string; wallet: string };

/** Opens a page in the user's browser. Returns false when this computer has no way to do that. */
export function openBrowser(url: string): boolean {
  if (!/^https?:\/\//.test(url)) return false;
  const [cmd, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  try {
    const child = spawn(cmd, args as string[], { stdio: "ignore", detached: true });
    child.on("error", () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

export const startLogin = (api: string) => publicApi<LoginStart>(api, "/v1/cli/login", { client: "unitary-agent" });

/** Waits until the user approves in the browser. Throws UsageError when the code expires or the wait is cancelled. */
export async function waitForLogin(api: string, start: LoginStart, o: { sleep?: (ms: number) => Promise<void>; cancelled?: () => boolean } = {}): Promise<{ apiKey: string; wallet: string }> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const until = Date.now() + start.expiresIn * 1000;
  while (Date.now() < until) {
    await sleep(Math.max(1, start.interval) * 1000);
    if (o.cancelled?.()) throw new UsageError("Sign-in cancelled.");
    let r: Poll;
    try {
      r = await publicApi<Poll>(api, "/v1/cli/login/poll", { pollToken: start.pollToken });
    } catch (e) {
      if (e instanceof UnitaryError && (e.status === 404 || e.status === 410)) throw new UsageError("That sign-in code expired or was already used. Start again with /login.");
      if (e instanceof UnitaryError && (e.status === 0 || e.status === 429 || e.status >= 500)) continue; // a blip: keep waiting
      throw e;
    }
    if (r.status === "approved") {
      if (!isApiKey(r.apiKey)) throw new UsageError("The API answered with something that is not an API key.");
      return { apiKey: r.apiKey, wallet: r.wallet };
    }
  }
  throw new UsageError("Nobody approved the sign-in in time. Start again with /login.");
}
