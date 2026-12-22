/**
 * HTTP for the automation agent: it reads public web pages and posts results to a webhook the user gave.
 * The URL comes from a model, so nothing here may reach our own network: only http(s) on the default ports, and
 * the address is checked at connect time (the same lookup the socket uses), so a hostname cannot pass the check
 * and then resolve to an internal address. Redirects are followed by hand and checked the same way.
 */
import { lookup as dnsLookup } from "node:dns";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";

const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 127], ["64:ff9b::", 96], ["100::", 64], ["2001:db8::", 32], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) blocked.addSubnet(net, bits, "ipv6");

/** True for an address on the public internet. */
export function isPublicAddress(address: string): boolean {
  const v = isIP(address);
  if (v === 4) return !blocked.check(address, "ipv4");
  if (v !== 6) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return !blocked.check(mapped[1]!, "ipv4");
  if (/^::ffff:/i.test(address)) return false;
  return !blocked.check(address, "ipv6");
}

export class SafeHttpError extends Error {}

type Reply = { status: number; headers: Record<string, string>; body: string; url: string; truncated: boolean };

function once(url: URL, opts: { method: string; body?: string; headers: Record<string, string>; timeoutMs: number; maxBytes: number }): Promise<Reply & { location?: string }> {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (url.protocol !== "http:" && url.protocol !== "https:") return reject(new SafeHttpError("only http and https links can be opened"));
    if (url.port && url.port !== "80" && url.port !== "443") return reject(new SafeHttpError("only the standard web ports can be opened"));
    if (url.username || url.password) return reject(new SafeHttpError("links with a username or password are not opened"));
    if (isIP(host) && !isPublicAddress(host)) return reject(new SafeHttpError("that address is not on the public internet"));
    const req = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      {
        method: opts.method,
        headers: { "user-agent": "UnitaryAutomation/1.0", accept: "text/html,application/json,text/plain,*/*;q=0.5", "accept-encoding": "identity", ...opts.headers },
        timeout: opts.timeoutMs,
        // Checked here, by the connection itself: every address the name resolves to must be public.
        lookup: (hostname, options, cb) =>
          dnsLookup(hostname, { ...(typeof options === "object" ? options : {}), all: true }, (err, list) => {
            if (err) return (cb as (e: Error | null, a?: unknown, f?: number) => void)(err);
            const all = list as unknown as Array<{ address: string; family: number }>;
            if (!all.length || all.some((a) => !isPublicAddress(a.address))) {
              return (cb as (e: Error | null) => void)(new SafeHttpError("that address is not on the public internet"));
            }
            const wantsAll = typeof options === "object" && (options as { all?: boolean }).all;
            if (wantsAll) (cb as unknown as (e: null, a: unknown) => void)(null, all);
            else (cb as (e: null, a: string, f: number) => void)(null, all[0]!.address, all[0]!.family);
          }),
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        const finish = () => {
          const headers: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) headers[k] = Array.isArray(v) ? v.join(", ") : String(v ?? "");
          resolve({ status: res.statusCode ?? 0, headers, body: Buffer.concat(chunks).toString("utf8"), url: url.toString(), truncated, location: headers.location });
        };
        res.on("data", (c: Buffer) => {
          if (truncated) return;
          size += c.length;
          if (size > opts.maxBytes) {
            truncated = true;
            chunks.push(c.subarray(0, Math.max(0, c.length - (size - opts.maxBytes))));
            res.destroy();
            finish();
          } else chunks.push(c);
        });
        res.on("end", () => !truncated && finish());
        res.on("error", (e) => !truncated && reject(e));
      },
    );
    const timer = setTimeout(() => req.destroy(new SafeHttpError("the site took too long to answer")), opts.timeoutMs);
    req.on("timeout", () => req.destroy(new SafeHttpError("the site took too long to answer")));
    req.on("error", (e) => reject(e));
    req.on("close", () => clearTimeout(timer));
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

/** GET a public page, following up to 4 redirects. */
export async function safeGet(link: string, o: { timeoutMs?: number; maxBytes?: number } = {}): Promise<Reply> {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    throw new SafeHttpError("that is not a valid link");
  }
  for (let hop = 0; hop < 5; hop++) {
    const r = await once(url, { method: "GET", headers: {}, timeoutMs: o.timeoutMs ?? 15_000, maxBytes: o.maxBytes ?? 1_500_000 });
    if (r.status >= 300 && r.status < 400 && r.location) {
      url = new URL(r.location, url);
      continue;
    }
    return r;
  }
  throw new SafeHttpError("too many redirects");
}

/** POST JSON to a public URL. Redirects are not followed. */
export async function safePostJson(link: string, body: unknown, o: { timeoutMs?: number } = {}): Promise<{ status: number }> {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    throw new SafeHttpError("that is not a valid link");
  }
  const text = JSON.stringify(body);
  const r = await once(url, { method: "POST", body: text, headers: { "content-type": "application/json", "content-length": String(Buffer.byteLength(text)) }, timeoutMs: o.timeoutMs ?? 10_000, maxBytes: 64_000 });
  return { status: r.status };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };

/** Readable text of a page: scripts, styles and markup removed. JSON and plain text pass through. */
export function pageText(body: string, contentType: string | undefined, maxChars: number): string {
  let text = body;
  if (/html|xml/i.test(contentType ?? "") || /^\s*<(!doctype|html|\?xml)/i.test(body)) {
    text = body
      .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<\/(p|div|li|tr|h[1-6]|section|article|item|entry|title)>|<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
        if (ENTITIES[e]) return ENTITIES[e];
        const code = e.startsWith("#x") || e.startsWith("#X") ? parseInt(e.slice(2), 16) : e.startsWith("#") ? parseInt(e.slice(1), 10) : NaN;
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
      });
  }
  text = text.replace(/[ \t\r\f\v]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n[cut: the page is longer]` : text;
}
