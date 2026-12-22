// What the agent's own thinking has cost in this session, counted from the token numbers each answer reports.
import type { Chat } from "@unitary/agent-kit";

export type Usage = Record<string, { requests: number; input: number; output: number }>;
export type Price = { id: string; cc_per_million_input_tokens?: number | string; cc_per_million_output_tokens?: number | string };

/** The same chat function, with every answer's token count added to `usage` under its model. */
export function metered(chat: Chat, usage: Usage): Chat {
  return async (request) => {
    const res = await chat(request);
    const u = (res as { usage?: { prompt_tokens?: number; completion_tokens?: number } }).usage;
    const row = (usage[request.model] ??= { requests: 0, input: 0, output: 0 });
    row.requests += 1;
    row.input += Number(u?.prompt_tokens ?? 0);
    row.output += Number(u?.completion_tokens ?? 0);
    return res;
  };
}

/** Credits a model's use cost at the listed prices, or undefined when the model has no listed price. */
export function costCC(row: { input: number; output: number }, price: Price | undefined): number | undefined {
  if (!price || price.cc_per_million_input_tokens === undefined || price.cc_per_million_output_tokens === undefined) return undefined;
  return (row.input * Number(price.cc_per_million_input_tokens) + row.output * Number(price.cc_per_million_output_tokens)) / 1e6;
}

const k = (n: number) => (n >= 10_000 ? `${(n / 1000).toFixed(0)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

/** One line per model, most used first, then a total. Empty when nothing was asked yet. */
export function usageLines(usage: Usage, prices: Price[]): string[] {
  const rows = Object.entries(usage).sort((a, b) => b[1].input + b[1].output - (a[1].input + a[1].output));
  if (!rows.length) return [];
  let total = 0;
  let unknown = false;
  const lines = rows.map(([model, r]) => {
    const cc = costCC(r, prices.find((p) => p.id === model));
    if (cc === undefined) unknown = true;
    else total += cc;
    return `${model.padEnd(34)} ${String(r.requests).padStart(3)} request${r.requests === 1 ? " " : "s"}  ${k(r.input).padStart(6)} in  ${k(r.output).padStart(6)} out  ${cc === undefined ? "price not listed" : `about ${cc.toFixed(2)} CC`}`;
  });
  lines.push(`Total: about ${total.toFixed(2)} CC ($${(total * 0.01).toFixed(4)})${unknown ? ", not counting models with no listed price" : ""}`);
  return lines;
}
