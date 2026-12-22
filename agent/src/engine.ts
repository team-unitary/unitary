// The agent's turn: ask the model, run the tools it calls, show each step, repeat until it answers.
import type { Chat, Kit, Message } from "@unitary/agent-kit";
import { toOpenAI } from "@unitary/agent-kit";

export class ChatError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Chat through Unitary's OpenAI-compatible endpoint with an API key (uni_…). */
export function chatWithKey(api: string, apiKey: string, fetchImpl: typeof fetch = fetch): Chat {
  return async (request) => {
    let res: Response;
    try {
      res = await fetchImpl(`${api}/v1/ai/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ ...request, stream: false }),
      });
    } catch (e) {
      throw new ChatError(0, `Could not reach ${api}: ${(e as Error).message}`);
    }
    const data = (await res.json().catch(() => ({}))) as { error?: string | { message?: string } } & Awaited<ReturnType<Chat>>;
    if (!res.ok) throw new ChatError(res.status, (typeof data.error === "object" ? data.error?.message : data.error) ?? `the API answered ${res.status}`);
    return data;
  };
}

type R = Record<string, any>;
const usd = (n: unknown) => `$${Number(n).toFixed(Number(n) < 1 ? 3 : 2).replace(/0$/, "")}`;
const mins = (m: unknown) => (Number(m) >= 60 && Number(m) % 60 === 0 ? `${Number(m) / 60} h` : `${m} min`);

/** What a tool call is doing, in a few words, for the line shown while it runs. */
export function toolTitle(name: string, a: R): string {
  const gpu = a.gpu ?? (a.listing_id ? "the chosen GPU" : "a GPU");
  switch (name) {
    case "unitary_list_gpus":
      return `List GPUs${a.search ? ` matching "${a.search}"` : ""}${a.max_usd_per_hour !== undefined ? ` up to $${a.max_usd_per_hour}/h` : ""}${a.min_vram_gb ? ` with ${a.min_vram_gb} GB+` : ""}`;
    case "unitary_best_gpu_for_budget":
      return `Find the best GPU for $${a.budget_usd}, ${mins(a.minutes)}${a.template ? `, ${a.template}` : ""}`;
    case "unitary_quote":
      return `Price ${gpu} for ${mins(a.minutes)}`;
    case "unitary_list_templates":
      return "Look up one-click setups";
    case "unitary_list_ai_models":
      return "Look up AI models";
    case "unitary_balance":
      return "Check the wallet";
    case "unitary_rent_gpu":
      return `Rent ${gpu} for ${mins(a.minutes)}${a.template ? ` with ${a.template}` : ""}`;
    case "unitary_host_agent":
      return `Host ${a.image} for ${mins(a.minutes)}`;
    case "unitary_list_jobs":
      return "List rentals";
    case "unitary_job_status":
      return `Check job ${a.job_id}`;
    case "unitary_extend_job":
      return `Add ${mins(a.minutes)} to job ${a.job_id}`;
    case "unitary_stop_job":
      return `Stop job ${a.job_id}`;
    case "unitary_run_command": {
      const cmd = String(a.command ?? "").replace(/\s+/g, " ");
      return `Run on job ${a.job_id}: ${cmd.length > 60 ? `${cmd.slice(0, 59)}…` : cmd}`;
    }
    case "unitary_upload_file":
      return `Send ${String(a.local_path ?? "").split("/").pop()} to job ${a.job_id}`;
    default:
      return name;
  }
}

/** What came back, in one line. */
export function toolSummary(name: string, r: R): string {
  if (r && typeof r === "object" && "error" in r) return String(r.error);
  switch (name) {
    case "unitary_list_gpus":
    case "unitary_best_gpu_for_budget": {
      if (!r.count) return r.note ?? "nothing matches";
      const g = r.gpus[0];
      return `${r.count} option${r.count === 1 ? "" : "s"}; top: ${g.gpu}${g.vram_gb ? ` ${g.vram_gb} GB` : ""} at ${usd(g.usd_per_hour)}/h${g.cost_usd !== undefined ? ` (${usd(g.cost_usd)} total)` : ""}`;
    }
    case "unitary_quote":
      return `${r.gpu}: ${r.cost_cc} CC (${usd(r.cost_usd)})`;
    case "unitary_list_templates":
      return (r as R[]).map((t) => t.id).join(", ");
    case "unitary_list_ai_models":
      return `${(r as R[]).length} models`;
    case "unitary_balance":
      return `${r.credits_cc} CC (${usd(r.usd_value)}), ${r.limit_left_cc} CC of the session budget left`;
    case "unitary_rent_gpu":
    case "unitary_host_agent":
      return `job ${r.job_id} ${String(r.status).replace(/_/g, " ")} on ${r.gpu}, ${r.cost_cc} CC (${usd(r.cost_usd)}) ${r.status === "cancelled" ? "refunded" : "locked"}${
        Array.isArray(r.tried_first) && r.tried_first.length ? ` (after ${(r.tried_first as R[]).map((t) => t.gpu).join(", ")} could not start)` : ""
      }`;
    case "unitary_list_jobs":
      return (r as R[]).length ? (r as R[]).map((j) => `${j.job_id} ${j.status}`).join(", ") : "none";
    case "unitary_job_status":
      return `${r.status}${r.gpu ? ` on ${r.gpu}` : ""}, ${r.minutes_used}/${r.minutes_prepaid} min`;
    case "unitary_extend_job":
      return `${r.added_minutes} min added for ${r.cost_cc} CC`;
    case "unitary_stop_job":
      return "stopping; unused minutes are refunded";
    case "unitary_run_command": {
      const last = String(r.output ?? "").trim().split("\n").pop() ?? "";
      const state = r.timed_out ? "timed out" : `exit ${r.exit_code}`;
      return last ? `${state} · ${last.length > 90 ? `${last.slice(0, 89)}…` : last}` : state;
    }
    case "unitary_upload_file":
      return r.to ? `${r.bytes} bytes at ${r.to}` : `failed: exit ${r.exit_code}`;
    default:
      return JSON.stringify(r).slice(0, 120);
  }
}

/** How to reach a machine, as lines for the screen, from a rent or status result. */
export function accessLines(r: R): string[] {
  const a = (r.access ?? {}) as R;
  const lines: string[] = [];
  const t = (a.template ?? {}) as R;
  if (a.ssh) lines.push(`SSH      ${a.ssh}`);
  if (t.url) lines.push(`${t.id === "comfyui" ? "ComfyUI " : "Jupyter "} ${t.url}`);
  if (t.jupyterUrl) lines.push(`Jupyter  ${t.jupyterUrl}`);
  if (t.baseUrl) lines.push(`LLM API  ${t.baseUrl}`);
  if (t.model) lines.push(`Model    ${t.model}`);
  if (t.apiKey) lines.push(`API key  ${t.apiKey}`);
  if (!t.url && !t.baseUrl) for (const [k, v] of Object.entries((a.urls ?? {}) as Record<string, string>)) lines.push(`${k.padEnd(8)} ${v}`);
  return lines;
}

export type TurnHooks = {
  /** The model is being asked. Returns the function that ends the "thinking" display. */
  thinking: () => () => void;
  /** A tool is about to run. Returns the function called with its result. */
  tool: (name: string, args: R) => (result: unknown) => void;
};

/**
 * One user turn. `messages` is the running conversation and is extended in place, so the next turn continues it.
 * Returns the model's answer, or "" when it ran out of steps.
 */
export async function turn(o: { kit: Kit; chat: Chat; model: string; messages: Message[]; hooks: TurnHooks; maxSteps?: number }): Promise<{ text: string; finished: boolean }> {
  const tools = toOpenAI(o.kit);
  const maxSteps = o.maxSteps ?? 12;
  for (let round = 0; round <= maxSteps; round++) {
    const done = o.hooks.thinking();
    let res: Awaited<ReturnType<Chat>>;
    try {
      res = await o.chat({ model: o.model, messages: o.messages, tools });
    } finally {
      done();
    }
    const m = res.choices?.[0]?.message;
    if (!m) throw new ChatError(502, "the model returned no message");
    const calls = m.tool_calls ?? [];
    o.messages.push({ role: "assistant", content: m.content, ...(calls.length ? { tool_calls: calls } : {}) });
    if (!calls.length) return { text: m.content ?? "", finished: true };
    for (const call of calls) {
      let args: R = {};
      try {
        args = call.function.arguments?.trim() ? JSON.parse(call.function.arguments) : {};
      } catch {
        // kit.call reports the bad JSON to the model itself
      }
      const result = round === maxSteps ? { error: "step limit reached; this call was not run" } : await runTool(o, call.function.name, call.function.arguments, args);
      o.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }
  return { text: "", finished: false };
}

async function runTool(o: { kit: Kit; hooks: TurnHooks }, name: string, raw: string, args: R) {
  const finish = o.hooks.tool(name, args);
  const result = await o.kit.call(name, raw);
  finish(result);
  return result;
}
