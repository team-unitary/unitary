/**
 * What a user is told when a job fails. The raw reason (often the upstream cloud's own words, with its name in it)
 * stays in `jobs.last_error` and the logs for the operator; users only ever see Unitary's wording.
 */
const SAFE: Record<string, string> = {
  "stopped before start": "Stopped before the machine started. All credits were refunded.",
  "machine did not start in time": "The machine did not start in time. All credits were refunded. Try again or pick another GPU.",
  "no capacity for this GPU right now": "This GPU is out of stock right now. All credits were refunded. Try again later or pick another GPU.",
  "AI models are limited to approved testers for now": "AI models are limited to approved testers for now. All credits were refunded.",
  "this GPU is limited to approved testers for now": "This GPU is limited to approved testers for now. All credits were refunded.",
  "this GPU's price is being updated, please try again in a few minutes": "This GPU's price is being updated. All credits were refunded. Try again in a few minutes.",
  "job spec not found for this wallet": "The job settings were not found for this wallet. All credits were refunded. Try again.",
};

/** Names that must never reach a user, in any casing. */
const UPSTREAM = /shadeform|runpod|run pod/i;

export function publicJobError(raw: unknown, status?: unknown): string | null {
  if (raw == null || raw === "") return null;
  const text = String(raw);
  if (SAFE[text]) return SAFE[text];
  if (/preempt/i.test(text)) return "The machine was reclaimed by the datacenter. Unused credits were refunded.";
  if (/capacity|out of stock|sold out|unavailable/i.test(text)) return SAFE["no capacity for this GPU right now"];
  if (status === "cancelled" || status === "opened" || status === "provisioning")
    return "Unitary could not start this machine. All credits were refunded. Try again or pick another GPU.";
  return "The machine stopped unexpectedly. Unused credits were refunded.";
}

/** Notifications are stored as text; older rows may quote an upstream error. */
export function publicNotification(message: string): string {
  if (!UPSTREAM.test(message) && !/provider could not start|underlying cloud/i.test(message)) return message;
  const job = /^(Job #\d+)/.exec(message)?.[1] ?? "Your job";
  return `${job} could not start. All credits were refunded. Try again or pick another GPU.`;
}
