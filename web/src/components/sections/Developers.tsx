"use client";

import { AnimatePresence, motion } from "motion/react";
import clsx from "clsx";
import { useState, type ReactNode } from "react";
import { BRAND } from "@/lib/site";
import { GlassCard } from "@/components/ui/GlassCard";
import { Reveal, SectionHeading, Serif } from "@/components/ui/Motion";
import { haptic } from "@/components/ui/Button";

const slug = BRAND.name.toLowerCase();

const SNIPPETS: Record<string, string> = {
  "TypeScript SDK": `import { Unitary } from "@${slug}/sdk";

// Your agent holds its own wallet. We never see the key.
const ${slug} = new Unitary({ api: "https://api.${slug}.cloud", wallet });
await ${slug}.signIn();                          // one signature, no gas

const [gpu] = await ${slug}.listings();
const { jobId } = await ${slug}.rent({ listingId: gpu.listingId, minutes: 120 });

const { ssh } = await ${slug}.waitUntilRunning(jobId);
// ...train, infer, run your agent...

await ${slug}.stop(jobId);                       // unused credits refund`,
  MCP: `{
  "mcpServers": {
    "${slug}": {
      "command": "npx",
      "args": ["@${slug}/mcp"],
      "env": { "AGENT_KEY": "<agent wallet key>" }
    }
  }
}

// Then ask your agent:
// "Rent an H100 for 2 hours and run train.py"`,
  cURL: `# Public price feed, no key needed
curl https://api.${slug}.cloud/v1/listings

# Quote a job: 60 minutes on one listing
curl -X POST https://api.${slug}.cloud/v1/quote \\
  -H "content-type: application/json" \\
  -d '{ "listingId": "0x...", "minutes": 60 }'`,
};

function highlight(code: string): ReactNode[] {
  const re =
    /(\/\/.*$|#.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)|\b(import|from|const|await|new|return|curl)\b|\b(\d+)\b/gm;
  const out: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(code))) {
    if (m.index > last) out.push(code.slice(last, m.index));
    const [full, comment, str, kw, num] = m;
    const cls = comment ? "text-dim italic" : str ? "text-mint" : kw ? "text-violet" : num ? "text-cyan" : "";
    out.push(
      <span key={k++} className={cls}>
        {full}
      </span>,
    );
    last = m.index + full.length;
  }
  out.push(code.slice(last));
  return out;
}

export function Developers() {
  const tabs = Object.keys(SNIPPETS);
  const [tab, setTab] = useState(tabs[0]);
  const [copied, setCopied] = useState(false);

  return (
    <section id="developers" className="mx-auto max-w-[1200px] scroll-mt-24 px-5 py-[72px] sm:px-8 sm:py-32">
      <div className="grid items-center gap-12 [&>*]:min-w-0 lg:grid-cols-2 lg:gap-16">
        <div>
          <SectionHeading
            align="left"
            eyebrow="Developers"
            title={
              <>
                Built for agents that <Serif>buy their own</Serif> compute.
              </>
            }
            sub="An MCP server and a TypeScript SDK let any agent quote, rent, run and stop GPUs from its own wallet. No API keys to manage, no human in the loop."
          />
          <Reveal delay={0.15}>
            <div className="mt-8 grid grid-cols-2 gap-3">
              {[
                ["Wallet auth", "Sign-in with your wallet"],
                ["Escrowed", "Agents can't overspend"],
                ["Webhooks", "Job + balance events"],
                ["Open", "SDK + contracts on GitHub"],
              ].map(([a, b]) => (
                <div key={a} className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4">
                  <div className="text-[14px] font-medium">{a}</div>
                  <div className="mt-1 text-[12.5px] text-dim">{b}</div>
                </div>
              ))}
            </div>
          </Reveal>
        </div>

        <Reveal delay={0.1}>
          <GlassCard className="overflow-hidden" glow={false}>
            <div className="flex items-center justify-between border-b border-white/[0.06] px-3 py-2.5">
              <div className="flex gap-1">
                {tabs.map((t) => (
                  <button
                    key={t}
                    onClick={() => {
                      haptic(6);
                      setTab(t);
                    }}
                    className={clsx(
                      "relative rounded-lg px-3 py-1.5 text-[12.5px] transition-colors",
                      tab === t ? "text-fg" : "text-dim hover:text-muted",
                    )}
                  >
                    {tab === t && (
                      <motion.span
                        layoutId="code-tab"
                        className="absolute inset-0 rounded-lg bg-white/[0.07]"
                        transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      />
                    )}
                    <span className="relative">{t}</span>
                  </button>
                ))}
              </div>
              <motion.button
                whileTap={{ scale: 0.92 }}
                onClick={() => {
                  haptic(6);
                  navigator.clipboard?.writeText(SNIPPETS[tab]);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1400);
                }}
                className="rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-dim transition-colors hover:text-fg"
              >
                {copied ? "copied ✓" : "copy"}
              </motion.button>
            </div>
            <div className="relative min-h-[330px] bg-black/25">
              <AnimatePresence mode="wait">
                <motion.pre
                  key={tab}
                  initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={{ opacity: 0, y: -6, filter: "blur(4px)" }}
                  transition={{ duration: 0.3 }}
                  className="overflow-x-auto p-5 font-mono text-[12px] leading-[1.75] text-fg/90 sm:text-[12.5px]"
                >
                  <code>{highlight(SNIPPETS[tab])}</code>
                </motion.pre>
              </AnimatePresence>
            </div>
          </GlassCard>
        </Reveal>
      </div>
    </section>
  );
}
