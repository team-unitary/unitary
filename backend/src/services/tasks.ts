/**
 * Tasks: do something on Unitary, get a small USDG reward (TaskRewards).
 *
 * Whether a task is done is read from what the backend already knows (indexed chain events and its own tables), never
 * from anything the browser says. When a task is done, the backend signs a claim for that wallet, that task and that
 * amount; the wallet sends it to TaskRewards itself and receives the USDG from that contract's own balance, which the
 * treasury funds. The backend moves no money and pays no gas.
 *
 * Rewards are bounded twice. Here: every task needs real spending first (TASK_MIN_PURCHASE_USD of bought credits), so
 * a fresh wallet with free actions earns nothing. Onchain: each wallet claims each task once, with a cap per claim,
 * per day and in total, so even a leaked signer key cannot take more than those.
 */
import { formatUnits, keccak256, parseUnits, toHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { Ctx } from "../context.ts";
import { aiEnabled, listAiModels } from "./ai.ts";

export class TaskError extends Error {}

const CLAIM_SIGNER_ROLE = keccak256(toHex("CLAIM_SIGNER_ROLE"));

/** In the order the app shows them: the quick ones first. */
export const TASK_IDS = [
  "first-purchase",
  "send-credits",
  "connect-key",
  "use-ai",
  "create-ai-key",
  "buy-with-token",
  "first-rental",
  "use-template",
  "host-agent",
  "create-automation",
  "earn-gpu",
] as const;
export type TaskId = (typeof TASK_IDS)[number];

/** The id as the contract sees it. */
export const taskHash = (id: string): Hex => keccak256(toHex(id));
const BY_HASH = new Map<string, TaskId>(TASK_IDS.map((id) => [taskHash(id), id]));
/** Task id for an onchain task hash, or the hash itself for a task this version does not know. */
export const taskIdOf = (hash: string): string => BY_HASH.get(hash.toLowerCase()) ?? hash.toLowerCase();

/** The contract is in the deployment file. */
export function tasksConfigured(ctx: Ctx): boolean {
  return !!ctx.chain.deployment.contracts.TaskRewards;
}
/** Tasks are on: the contract is deployed and the claim signer key is set. */
export function tasksEnabled(ctx: Ctx): boolean {
  return tasksConfigured(ctx) && !!ctx.cfg.TASK_SIGNER_PRIVATE_KEY;
}

const read = <T>(ctx: Ctx, fn: string, args: unknown[] = []) => ctx.chain.read<T>("TaskRewards", fn, args);

/** TASK_REWARDS_USDG ("first-purchase:1,connect-key:0.5") as USDG base units. A task that is missing or 0 is off. */
export function parseRewards(spec: string): Map<TaskId, bigint> {
  const out = new Map<TaskId, bigint>();
  for (const part of spec.split(",").map((s) => s.trim()).filter(Boolean)) {
    const [id, amount, ...rest] = part.split(":").map((s) => s.trim());
    if (rest.length || !TASK_IDS.includes(id as TaskId)) throw new Error(`TASK_REWARDS_USDG: unknown task "${id}". Known tasks: ${TASK_IDS.join(", ")}`);
    if (!/^\d+(\.\d{1,6})?$/.test(amount ?? "")) throw new Error(`TASK_REWARDS_USDG: "${part}" needs an amount in USDG, like ${id}:1 or ${id}:0.5`);
    const v = parseUnits(amount, 6);
    if (v > 0n) out.set(id as TaskId, v);
  }
  return out;
}

type Progress = { current: number; target: number };
type Check = { done: boolean; progress?: Progress };

const usdgBought = async (ctx: Ctx, wallet: string): Promise<bigint> => {
  const r = await ctx.db.one<{ t: string }>("SELECT COALESCE(SUM(usdg_in), 0)::text AS t FROM purchases WHERE recipient = $1", [wallet]);
  return BigInt((r?.t ?? "0").split(".")[0]);
};

/** A rental of this wallet that really came up, and not on a GPU the same wallet owns. */
const STARTED = `SELECT 1 AS ok FROM jobs j JOIN job_specs s ON s.spec_ref = j.spec_ref
  WHERE j.wallet = $1 AND j.running_since IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM nodes n WHERE n.node_id = j.node_id AND n.owner = j.wallet)`;

/** Is this task done for this wallet? Only from the backend's own data. */
async function check(ctx: Ctx, id: TaskId, wallet: string, bought: bigint): Promise<Check> {
  const { db, cfg } = ctx;
  switch (id) {
    case "first-purchase": {
      const target = cfg.TASK_MIN_PURCHASE_USD;
      const current = Math.min(target, Math.floor(Number(formatUnits(bought, 6)) * 100) / 100);
      return { done: bought >= parseUnits(String(target), 6), progress: { current, target } };
    }
    case "first-rental": {
      // A machine that really ran: a closed GPU or agent rental, billed for long enough. Renting your own GPU does not
      // count: its payout would hand most of the cost straight back.
      const r = await db.one<{ m: number | null }>(
        `SELECT MAX(j.settled_minutes)::int AS m FROM jobs j JOIN job_specs s ON s.spec_ref = j.spec_ref
          WHERE j.wallet = $1 AND j.status = 'closed' AND s.kind IN ('gpu', 'agent')
            AND NOT EXISTS (SELECT 1 FROM nodes n WHERE n.node_id = j.node_id AND n.owner = j.wallet)`,
        [wallet],
      );
      const target = cfg.TASK_RENTAL_MIN_MINUTES;
      const best = r?.m ?? 0;
      return { done: best >= target, progress: { current: Math.min(best, target), target } };
    }
    case "connect-key":
      // One key earns this once: a key whose reward another wallet already claimed does not count again.
      return {
        done: !!(await db.one(
          `SELECT 1 AS ok FROM api_keys k WHERE k.wallet = $1 AND k.status = 'valid'
              AND NOT EXISTS (SELECT 1 FROM api_keys o JOIN task_claims c ON c.wallet = o.wallet AND c.task_id = 'connect-key'
                               WHERE o.key_hash = k.key_hash AND o.wallet <> k.wallet)
            LIMIT 1`,
          [wallet],
        )),
      };
    case "use-ai":
      return { done: !!(await db.one("SELECT 1 AS ok FROM ai_usage WHERE wallet = $1 LIMIT 1", [wallet])) };
    case "send-credits":
      // Any CC sent to another wallet, as the credit history records it.
      return { done: !!(await db.one("SELECT 1 AS ok FROM credit_ledger WHERE wallet = $1 AND kind = 'sent' AND counterparty <> $1 LIMIT 1", [wallet])) };
    case "create-ai-key":
      return { done: !!(await db.one("SELECT 1 AS ok FROM ai_keys WHERE wallet = $1 LIMIT 1", [wallet])) };
    case "buy-with-token":
      // A purchase paid with ETH or a stock token: anything but USDG itself.
      return { done: !!(await db.one("SELECT 1 AS ok FROM purchases WHERE recipient = $1 AND payment_asset <> $2 AND usdg_in > 0 LIMIT 1", [wallet, ctx.chain.addr("USDG").toLowerCase()])) };
    case "use-template":
      // A machine started from a one-click template and came up.
      return { done: !!(await db.one(`${STARTED} AND s.kind = 'gpu' AND s.template IS NOT NULL LIMIT 1`, [wallet])) };
    case "host-agent":
      return { done: !!(await db.one(`${STARTED} AND s.kind = 'agent' LIMIT 1`, [wallet])) };
    case "create-automation":
      return { done: !!(await db.one("SELECT 1 AS ok FROM automations WHERE wallet = $1 LIMIT 1", [wallet])) };
    case "earn-gpu":
      // The wallet's own GPU was rented by someone else and earned something. Renting it yourself does not count.
      return {
        done: !!(await db.one(
          `SELECT 1 AS ok FROM supplier_earnings e JOIN jobs j ON j.job_id = e.job_id
            WHERE e.supplier = $1 AND e.kind = 'accrued' AND e.amount > 0 AND j.wallet <> e.supplier LIMIT 1`,
          [wallet],
        )),
      };
  }
}

/** Tasks offered on this deployment, with their rewards. */
function offered(ctx: Ctx): Array<{ id: TaskId; reward: bigint }> {
  const rewards = parseRewards(ctx.cfg.TASK_REWARDS_USDG);
  // Same tests as the app's own tabs (/v1/config aiModels, automations): a task must never point at a tab that is hidden.
  const ai = aiEnabled(ctx) && listAiModels().length > 0;
  const needsAi: TaskId[] = ["use-ai", "create-ai-key", "create-automation"];
  return TASK_IDS.filter((id) => rewards.has(id))
    .filter((id) => (needsAi.includes(id) ? ai : id === "earn-gpu" ? ctx.cfg.COMMUNITY_ENABLED : true))
    .map((id) => ({ id, reward: rewards.get(id)! }));
}

type Pool = { paused: boolean; maxPerClaim: bigint; today: bigint; total: bigint; stock: bigint };
async function pool(ctx: Ctx): Promise<Pool> {
  const [l, paused, today, total, stock] = await Promise.all([
    read<readonly bigint[]>(ctx, "limits"),
    read<boolean>(ctx, "paused"),
    read<bigint>(ctx, "remainingToday"),
    read<bigint>(ctx, "remainingTotal"),
    read<bigint>(ctx, "available"),
  ]);
  return { paused, maxPerClaim: l[0], today, total, stock };
}
/** Why a reward of `amount` cannot be paid right now, or null when it can. */
function blocked(p: Pool, amount: bigint): string | null {
  if (p.paused) return "Task rewards are paused right now.";
  if (p.maxPerClaim === 0n) return "Task rewards are closed right now.";
  if (amount > p.maxPerClaim) return "This reward is not available right now.";
  if (amount > p.total) return "The reward budget has been used up.";
  if (amount > p.stock) return "The reward pool is being refilled. Try again later.";
  if (amount > p.today) return "Today's reward limit has been reached. It opens again at 00:00 UTC.";
  return null;
}

export type TaskStatus = "locked" | "todo" | "claimable" | "claimed";
export type TaskView = {
  id: TaskId;
  rewardUsdg: string;
  status: TaskStatus;
  progress?: Progress;
  /** Set once claimed. */
  claimTx?: string;
};
export type TasksView = {
  /** Rewards can be claimed right now (the pool is funded and not paused). */
  open: boolean;
  /** Shown when `open` is false. */
  closedReason: string | null;
  /** Credits (in USD) a wallet must have bought before any task pays. */
  minPurchaseUsd: number;
  rentalMinMinutes: number;
  earnedUsdg: string;
  tasks: TaskView[];
};

async function claimedOnchain(ctx: Ctx, wallet: string, id: TaskId): Promise<boolean> {
  return read<boolean>(ctx, "claimed", [wallet, taskHash(id)]);
}

/** The Tasks tab for one wallet. */
export async function listTasks(ctx: Ctx, wallet: string): Promise<TasksView> {
  if (!tasksEnabled(ctx)) throw new TaskError("Tasks are not available right now.");
  const w = wallet.toLowerCase();
  const tasks = offered(ctx);
  const [bought, rows, p] = await Promise.all([
    usdgBought(ctx, w),
    ctx.db.query<{ task_id: string; amount: string; tx_hash: string }>("SELECT task_id, amount::text AS amount, tx_hash FROM task_claims WHERE wallet = $1", [w]),
    pool(ctx).catch((e) => {
      ctx.log("tasks", "pool read failed", { error: (e as Error).message.slice(0, 200) });
      return undefined;
    }),
  ]);
  const claims = new Map(rows.map((r) => [r.task_id, r]));
  const unlocked = bought >= parseUnits(String(ctx.cfg.TASK_MIN_PURCHASE_USD), 6);

  const out: TaskView[] = [];
  for (const t of tasks) {
    const rewardUsdg = formatUnits(t.reward, 6);
    const claim = claims.get(t.id);
    if (claim) {
      out.push({ id: t.id, rewardUsdg: formatUnits(BigInt(claim.amount.split(".")[0]), 6), status: "claimed", claimTx: claim.tx_hash });
      continue;
    }
    const c = await check(ctx, t.id, w, bought);
    let status: TaskStatus = !c.done ? "todo" : unlocked ? "claimable" : "locked";
    // The claim may be onchain already and not indexed yet: do not offer it twice.
    if (status === "claimable" && p && (await claimedOnchain(ctx, w, t.id).catch(() => false))) status = "claimed";
    out.push({ id: t.id, rewardUsdg, status, progress: c.progress });
  }
  const smallest = tasks.reduce((m, t) => (m === 0n || t.reward < m ? t.reward : m), 0n);
  const closedReason = !p ? "Task rewards cannot be read right now. Try again in a moment." : blocked(p, smallest);
  const earned = rows.reduce((t, r) => t + BigInt(r.amount.split(".")[0]), 0n);
  return {
    open: !closedReason,
    closedReason,
    minPurchaseUsd: ctx.cfg.TASK_MIN_PURCHASE_USD,
    rentalMinMinutes: ctx.cfg.TASK_RENTAL_MIN_MINUTES,
    earnedUsdg: formatUnits(earned, 6),
    tasks: out,
  };
}

let signerChecked: Address | undefined;
async function claimSigner(ctx: Ctx) {
  const account = privateKeyToAccount(ctx.cfg.TASK_SIGNER_PRIVATE_KEY as Hex);
  if (signerChecked !== account.address) {
    if (!(await read<boolean>(ctx, "hasRole", [CLAIM_SIGNER_ROLE, account.address]))) {
      ctx.log("tasks", "the task signer key does not hold CLAIM_SIGNER_ROLE on TaskRewards", { signer: account.address });
      throw new TaskError("Tasks are not available right now.");
    }
    signerChecked = account.address;
  }
  return account;
}

export type TaskClaim = {
  id: TaskId;
  rewardUsdg: string;
  expiresAt: number;
  tx: { to: Address; functionName: "claim"; args: string[] };
};

/**
 * Signed claim for a task this wallet completed.
 * Throws TaskError with a message for the user when it cannot go through, so nobody signs a tx that reverts.
 */
export async function claimTask(ctx: Ctx, user: Address, id: string): Promise<TaskClaim> {
  if (!tasksEnabled(ctx)) throw new TaskError("Tasks are not available right now.");
  const w = user.toLowerCase();
  const task = offered(ctx).find((t) => t.id === id);
  if (!task) throw new TaskError("That task does not exist.");
  const signer = await claimSigner(ctx);

  const bought = await usdgBought(ctx, w);
  const c = await check(ctx, task.id, w, bought);
  if (!c.done) throw new TaskError("This task is not done yet.");
  if (bought < parseUnits(String(ctx.cfg.TASK_MIN_PURCHASE_USD), 6)) throw new TaskError(`Buy at least $${ctx.cfg.TASK_MIN_PURCHASE_USD} of credits first. Rewards unlock after that.`);
  if (await claimedOnchain(ctx, w, task.id)) throw new TaskError("You already claimed this reward.");
  const why = blocked(await pool(ctx), task.reward);
  if (why) throw new TaskError(why);

  const expiresAt = Math.floor(Date.now() / 1000) + ctx.cfg.QUOTE_TTL_SEC;
  const contract = ctx.chain.addr("TaskRewards");
  const hash = taskHash(task.id);
  const signature = await signer.signTypedData({
    domain: { name: "Unitary TaskRewards", version: "1", chainId: ctx.chain.deployment.chainId, verifyingContract: contract },
    types: {
      Claim: [
        { name: "user", type: "address" },
        { name: "taskId", type: "bytes32" },
        { name: "amount", type: "uint256" },
        { name: "deadline", type: "uint256" },
      ],
    },
    primaryType: "Claim",
    message: { user, taskId: hash, amount: task.reward, deadline: BigInt(expiresAt) },
  });
  ctx.log("tasks", "claim signed", { user: w, task: task.id, usdg: formatUnits(task.reward, 6) });
  return {
    id: task.id,
    rewardUsdg: formatUnits(task.reward, 6),
    expiresAt,
    tx: { to: contract, functionName: "claim", args: [hash, task.reward.toString(), String(expiresAt), signature] },
  };
}

/** Operator view: what is left in the reward pool and how much has been paid. */
export async function tasksOverview(ctx: Ctx) {
  if (!tasksConfigured(ctx)) return null;
  const [p, l, paid, byTask] = await Promise.all([
    pool(ctx),
    read<readonly bigint[]>(ctx, "limits"),
    read<bigint>(ctx, "totalPaid"),
    ctx.db.query<{ task_id: string; n: number; usdg: string }>("SELECT task_id, COUNT(*)::int AS n, SUM(amount)::text AS usdg FROM task_claims GROUP BY task_id ORDER BY task_id"),
  ]);
  return {
    enabled: tasksEnabled(ctx),
    paused: p.paused,
    usdgAvailable: formatUnits(p.stock, 6),
    usdgLeftToday: formatUnits(p.today, 6),
    usdgLeftTotal: formatUnits(p.total, 6),
    maxPerClaimUsdg: formatUnits(l[0], 6),
    dailyCapUsdg: formatUnits(l[1], 6),
    totalCapUsdg: formatUnits(l[2], 6),
    totalPaidUsdg: formatUnits(paid, 6),
    rewards: Object.fromEntries(offered(ctx).map((t) => [t.id, formatUnits(t.reward, 6)])),
    claims: byTask.map((r) => ({ task: r.task_id, claims: r.n, usdg: formatUnits(BigInt(r.usdg.split(".")[0]), 6) })),
  };
}
