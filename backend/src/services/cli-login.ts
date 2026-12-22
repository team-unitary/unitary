/**
 * Browser sign-in for terminal apps (the agent's /login).
 *
 * The terminal asks for a login and gets a short code to show and a secret token to poll with. The user opens the
 * web app, sees the same code, and approves with their signed-in wallet. Approval creates an ordinary API key for
 * that wallet; the next poll hands it over once and forgets it. A key reaches the AI models only, so the most an
 * approved login can do is spend that wallet's AI budget.
 *
 * Pending logins live in memory: they last ten minutes, and the backend runs as one instance. A restart drops
 * them and the user starts again.
 */
import { createHash, randomInt } from "node:crypto";
import { randomToken } from "../crypto.ts";

export const CLI_LOGIN_TTL_MS = 10 * 60_000;
const MAX_PENDING = 2000;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I

type Pending = { code: string; pollHash: string; client: string; expires: number; approved?: { apiKey: string; keyId: string; wallet: string } };

const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const newCode = () => {
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
};
/** What the user typed or followed, in the form codes are stored in. */
export const normalizeCode = (raw: string) => {
  const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4)}` : "";
};

export type CliLogins = ReturnType<typeof createCliLogins>;

/** `revoke` is called for a key that was approved but never collected before its login expired. */
export function createCliLogins(o: { now?: () => number; revoke?: (wallet: string, keyId: string) => Promise<unknown> | unknown } = {}) {
  const now = o.now ?? Date.now;
  const byCode = new Map<string, Pending>();
  const byPoll = new Map<string, Pending>();

  const drop = (p: Pending) => {
    byCode.delete(p.code);
    byPoll.delete(p.pollHash);
  };
  const sweep = () => {
    for (const p of [...byCode.values()]) {
      if (p.expires > now()) continue;
      drop(p);
      if (p.approved) void Promise.resolve(o.revoke?.(p.approved.wallet, p.approved.keyId)).catch(() => undefined);
    }
  };
  const live = (p: Pending | undefined) => (p && p.expires > now() ? p : undefined);

  return {
    /** A new login. Returns undefined when too many are waiting. */
    start(client: string): { code: string; pollToken: string; expiresIn: number; interval: number } | undefined {
      sweep();
      if (byCode.size >= MAX_PENDING) return undefined;
      let code = newCode();
      while (byCode.has(code)) code = newCode();
      const pollToken = randomToken(32);
      const p: Pending = { code, pollHash: hash(pollToken), client: client.slice(0, 40) || "terminal", expires: now() + CLI_LOGIN_TTL_MS };
      byCode.set(code, p);
      byPoll.set(p.pollHash, p);
      return { code, pollToken, expiresIn: CLI_LOGIN_TTL_MS / 1000, interval: 2 };
    },
    /** For the approval page: is this code waiting, and for which app? */
    info(rawCode: string): { code: string; client: string; expiresIn: number } | undefined {
      const p = live(byCode.get(normalizeCode(rawCode)));
      if (!p || p.approved) return undefined;
      return { code: p.code, client: p.client, expiresIn: Math.ceil((p.expires - now()) / 1000) };
    },
    /** The signed-in wallet says yes. `makeKey` runs only for a code that is still waiting; a code works once. */
    async approve(rawCode: string, wallet: string, makeKey: () => Promise<{ id: string; key: string }>): Promise<boolean> {
      const p = live(byCode.get(normalizeCode(rawCode)));
      if (!p || p.approved) return false;
      // Claim the code before the await, so two approvals at once cannot both make a key.
      p.approved = { apiKey: "", keyId: "", wallet };
      try {
        const k = await makeKey();
        p.approved = { apiKey: k.key, keyId: k.id, wallet };
        return true;
      } catch (e) {
        p.approved = undefined;
        throw e;
      }
    },
    /** The terminal asks whether it was approved. The key is handed over once. */
    poll(pollToken: string): "gone" | "pending" | { apiKey: string; wallet: string } {
      const p = live(byPoll.get(hash(pollToken)));
      if (!p) return "gone";
      if (!p.approved?.apiKey) return "pending";
      drop(p);
      return { apiKey: p.approved.apiKey, wallet: p.approved.wallet };
    },
    sweep,
    get size() {
      return byCode.size;
    },
  };
}
