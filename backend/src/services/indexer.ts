import { parseEventLogs, type Address, type Log } from "viem";
import { ABI, type ContractName } from "../chain.ts";
import { kvGet, kvSet } from "../db.ts";
import type { Ctx } from "../context.ts";
import { onPurchase } from "./bonus.ts";
import { onReferralPurchase } from "./referrals.ts";
import { taskIdOf } from "./tasks.ts";

const INDEXED: ContractName[] = ["CreditVault", "JobEscrow", "BonusLedger", "SupplierRegistry", "PayoutVault", "PricingConfig"];

type Decoded = Log & { eventName: string; args: Record<string, unknown> };

/** Follows Unitary contract events into the database. Idempotent per (tx, logIndex). */
export async function indexOnce(ctx: Ctx): Promise<number> {
  const { chain, db, cfg } = ctx;
  // Head and logs come from the same node, so a batch never runs past what that node has seen.
  const head = await chain.logs.getBlockNumber();
  const safeHead = head - BigInt(cfg.CONFIRMATIONS);
  const cursorRaw = await kvGet(db, "indexer.cursor");
  let from = cursorRaw ? BigInt(cursorRaw) + 1n : BigInt(chain.deployment.startBlock);
  if (from > safeHead) return 0;

  const byAddr = new Map<string, ContractName>();
  for (const n of INDEXED) byAddr.set(chain.addr(n).toLowerCase(), n);
  // UNTR deposits exist only where UntrVault is deployed.
  if (chain.deployment.contracts.UntrVault) byAddr.set(chain.deployment.contracts.UntrVault.toLowerCase(), "UntrVault");
  // Earnings paid in UNTR exist only where UntrPayout is deployed.
  if (chain.deployment.contracts.UntrPayout) byAddr.set(chain.deployment.contracts.UntrPayout.toLowerCase(), "UntrPayout");

  // Task rewards exist only where TaskRewards is deployed.
  if (chain.deployment.contracts.TaskRewards) byAddr.set(chain.deployment.contracts.TaskRewards.toLowerCase(), "TaskRewards");

  let handled = 0;
  while (from <= safeHead) {
    const to = from + BigInt(cfg.INDEXER_BATCH_BLOCKS) - 1n < safeHead ? from + BigInt(cfg.INDEXER_BATCH_BLOCKS) - 1n : safeHead;
    const logs = await chain.logs.getLogs({ address: [...byAddr.keys()] as Address[], fromBlock: from, toBlock: to });
    logs.sort((a, b) => (a.blockNumber === b.blockNumber ? a.logIndex! - b.logIndex! : Number(a.blockNumber! - b.blockNumber!)));
    for (const raw of logs) {
      const name = byAddr.get(raw.address.toLowerCase())!;
      const [ev] = parseEventLogs({ abi: ABI[name], logs: [raw] }) as unknown as Decoded[];
      if (!ev) continue;
      const fresh = await db.one(
        "INSERT INTO processed_logs (tx_hash, log_index) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING tx_hash",
        [raw.transactionHash, raw.logIndex],
      );
      if (!fresh) continue;
      try {
        await handle(ctx, name, ev);
        handled++;
      } catch (e) {
        // Roll back the marker so the event is retried next round.
        await db.query("DELETE FROM processed_logs WHERE tx_hash = $1 AND log_index = $2", [raw.transactionHash, raw.logIndex]);
        throw e;
      }
    }
    await kvSet(db, "indexer.cursor", to.toString());
    from = to + 1n;
  }
  return handled;
}

const lc = (a: unknown) => String(a).toLowerCase();
const s = (v: unknown) => (typeof v === "bigint" ? v.toString() : String(v));

async function handle(ctx: Ctx, contract: ContractName, ev: Decoded) {
  const { db } = ctx;
  const a = ev.args;
  const key = `${contract}.${ev.eventName}`;
  switch (key) {
    case "CreditVault.CreditsPurchased": {
      await db.query(
        `INSERT INTO purchases (tx_hash, log_index, payer, recipient, usdg_in, cc_out, payment_asset, block_number)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
        [ev.transactionHash, ev.logIndex, lc(a.payer), lc(a.recipient), s(a.usdgIn), s(a.ccOut), lc(a.paymentAsset), s(ev.blockNumber)],
      );
      await onPurchase(ctx, lc(a.recipient));
      await onReferralPurchase(ctx, lc(a.recipient));
      break;
    }
    case "UntrVault.UntrDeposited":
      await db.query(
        `INSERT INTO untr_deposits (tx_hash, log_index, wallet, untr_amount, credits, bonus_credits, block_number)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
        [ev.transactionHash, ev.logIndex, lc(a.user), s(a.untrAmount), s(a.credits), s(a.bonusCredits), s(ev.blockNumber)],
      );
      ctx.log("indexer", "UNTR burned for credits", { user: lc(a.user), untr: s(a.untrAmount), credits: s(a.credits) });
      await onReferralPurchase(ctx, lc(a.user));
      break;
    case "JobEscrow.JobOpened": {
      // A job the agent rented from an owner's spending limit is opened by AgentVault. Only the backend's agent key
      // can do that, with a spec it registered for that owner, so the spec says whose machine it is.
      let wallet = lc(a.user);
      let viaAgent = false;
      if (wallet === ctx.chain.deployment.contracts.AgentVault?.toLowerCase()) {
        const spec = await db.one<{ wallet: string }>("SELECT wallet FROM job_specs WHERE spec_ref = $1", [lc(a.specRef)]);
        if (spec) {
          wallet = spec.wallet;
          viaAgent = true;
        }
      }
      // A job rented on pay later is opened by PayLater, which records whose it is in the same transaction.
      let viaPayLater = false;
      if (wallet === ctx.chain.deployment.contracts.PayLater?.toLowerCase()) {
        const owner = lc(await ctx.chain.read<string>("PayLater", "ownerOfJob", [a.jobId]));
        if (!/^0x0{40}$/.test(owner)) {
          wallet = owner;
          viaPayLater = true;
        }
      }
      await db.query(
        `INSERT INTO jobs (job_id, wallet, listing_id, spec_ref, node_id, rate_cc_per_minute, max_minutes, status, opened_tx, via_agent, via_paylater)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'opened',$8,$9,$10) ON CONFLICT (job_id) DO NOTHING`,
        [s(a.jobId), wallet, lc(a.listingId), lc(a.specRef), s(a.nodeId), s(a.ratePerMinute), Number(a.maxMinutes), ev.transactionHash, viaAgent, viaPayLater],
      );
      ctx.log("indexer", "job opened", { jobId: s(a.jobId), user: lc(a.user) });
      break;
    }
    case "JobEscrow.JobToppedUp":
      await db.query("UPDATE jobs SET max_minutes = $2, low_balance_notified = false WHERE job_id = $1", [s(a.jobId), Number(a.maxMinutes)]);
      break;
    case "JobEscrow.JobSettled":
      await db.query("UPDATE jobs SET settled_minutes = GREATEST(settled_minutes, $2) WHERE job_id = $1", [s(a.jobId), Number(a.minutesTotal)]);
      await db.query(
        "INSERT INTO settlements (job_id, minutes_total, cost, bonus_used, cc_burned, tx_hash) VALUES ($1,$2,$3,$4,$5,$6)",
        [s(a.jobId), Number(a.minutesTotal), s(a.cost), s(a.bonusUsed), s(a.ccBurned), ev.transactionHash],
      );
      break;
    case "JobEscrow.CloseRequested":
      await db.query("UPDATE jobs SET stop_requested = true, stop_reason = COALESCE(stop_reason, 'user_onchain') WHERE job_id = $1", [s(a.jobId)]);
      break;
    case "JobEscrow.JobReceipt":
      await db.query(
        `UPDATE jobs SET status = 'closed', settled_minutes = $2, cc_burned = $3, bonus_used = $4, cc_refunded = $5,
                closed_tx = $6, closed_at = now() WHERE job_id = $1`,
        [s(a.jobId), Number(a.billedMinutes), s(a.ccBurned), s(a.bonusUsed), s(a.ccRefunded), ev.transactionHash],
      );
      if (a.forced) await stopInstanceAfterForceClose(ctx, s(a.jobId));
      break;
    case "JobEscrow.JobCancelled":
      await db.query("UPDATE jobs SET status = 'cancelled', cc_refunded = $2, closed_tx = $3, closed_at = now() WHERE job_id = $1", [
        s(a.jobId),
        s(a.ccRefunded),
        ev.transactionHash,
      ]);
      break;
    case "BonusLedger.BonusGranted":
      await db.query(
        "INSERT INTO bonus_grants (tx_hash, log_index, wallet, amount, reason) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
        [ev.transactionHash, ev.logIndex, lc(a.user), s(a.amount), String(a.reason)],
      );
      break;
    case "SupplierRegistry.NodeRegistered":
      await db.query(
        `INSERT INTO nodes (node_id, owner, spec_hash, onchain_status) VALUES ($1,$2,$3,1)
         ON CONFLICT (node_id) DO UPDATE SET owner = EXCLUDED.owner, spec_hash = EXCLUDED.spec_hash`,
        [s(a.nodeId), lc(a.owner), String(a.specHash)],
      );
      break;
    case "SupplierRegistry.NodeStatusChanged":
      await db.query("UPDATE nodes SET onchain_status = $2 WHERE node_id = $1", [s(a.nodeId), Number(a.status)]);
      // Only Active (2) nodes can be rented; the next heartbeat lists the node again once it is Active.
      if (Number(a.status) !== 2) await db.query("UPDATE listings SET available = false WHERE node_id = $1", [s(a.nodeId)]);
      break;
    case "SupplierRegistry.NodeReputationUpdated":
      await db.query("UPDATE nodes SET reputation = $2 WHERE node_id = $1", [s(a.nodeId), Number(a.reputation)]);
      break;
    case "UntrPayout.PaidInUntr":
      await db.query(
        `INSERT INTO untr_payouts (tx_hash, log_index, wallet, usdg_amount, untr_amount, block_number)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
        [ev.transactionHash, ev.logIndex, lc(a.supplier), s(a.usdgAmount), s(a.untrAmount), s(ev.blockNumber)],
      );
      ctx.log("indexer", "earnings paid in UNTR", { supplier: lc(a.supplier), usdg: s(a.usdgAmount), untr: s(a.untrAmount) });
      break;
    case "TaskRewards.RewardClaimed":
      await db.query(
        `INSERT INTO task_claims (wallet, task_id, amount, tx_hash, block_number) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
        [lc(a.user), taskIdOf(String(a.taskId)), s(a.amount), ev.transactionHash, s(ev.blockNumber)],
      );
      ctx.log("indexer", "task reward claimed", { user: lc(a.user), task: taskIdOf(String(a.taskId)), usdg: s(a.amount) });
      break;
    case "PayoutVault.EarningsAccrued":
      await db.query(
        `INSERT INTO supplier_earnings (tx_hash, log_index, supplier, node_id, job_id, kind, amount)
         VALUES ($1,$2,$3,$4,$5,'accrued',$6) ON CONFLICT DO NOTHING`,
        [ev.transactionHash, ev.logIndex, lc(a.supplier), s(a.nodeId), BigInt(a.jobId as string).toString(), s(a.amount)],
      );
      break;
    case "PayoutVault.ClaimedCC":
    case "PayoutVault.ClaimedUSDG":
      await db.query(
        `INSERT INTO supplier_earnings (tx_hash, log_index, supplier, kind, amount, paid)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
        [
          ev.transactionHash,
          ev.logIndex,
          lc(a.supplier),
          ev.eventName === "ClaimedCC" ? "claimed_cc" : "claimed_usdg",
          s(a.earned),
          s(ev.eventName === "ClaimedCC" ? a.minted : a.usdgPaid),
        ],
      );
      break;
    case "PricingConfig.ListingSet":
      await db.query("UPDATE listings SET onchain_cc_per_minute = $2, active = $3 WHERE listing_id = $1", [
        lc(a.listingId),
        s(a.ccPerMinute),
        Boolean(a.active),
      ]);
      break;
    default:
      break;
  }
}

/** The user force-closed onchain (settler was too slow): make sure the machine is shut down too. */
async function stopInstanceAfterForceClose(ctx: Ctx, jobId: string) {
  const j = await ctx.db.one<{ provider: string | null; instance_id: string | null }>(
    "SELECT provider, instance_id FROM jobs WHERE job_id = $1",
    [jobId],
  );
  if (j?.provider && j.instance_id) {
    await ctx.providers.get(j.provider)?.stop(j.instance_id).catch(() => undefined);
  }
}
