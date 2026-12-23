-- Unitary backend schema. Idempotent: safe to run on every start.

CREATE TABLE IF NOT EXISTS kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS processed_logs (
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  PRIMARY KEY (tx_hash, log_index)
);

CREATE TABLE IF NOT EXISTS auth_nonces (
  nonce TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  message TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS purchases (
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  payer TEXT NOT NULL,
  recipient TEXT NOT NULL,
  usdg_in NUMERIC NOT NULL,
  cc_out NUMERIC NOT NULL,
  payment_asset TEXT NOT NULL,
  block_number BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS purchases_recipient ON purchases (recipient);

-- UNTR burned for credits through UntrVault. No USDG comes in, so these are not rows in `purchases`.
CREATE TABLE IF NOT EXISTS untr_deposits (
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  wallet TEXT NOT NULL,
  untr_amount NUMERIC NOT NULL,
  credits NUMERIC NOT NULL,
  bonus_credits NUMERIC NOT NULL,
  block_number BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS untr_deposits_wallet ON untr_deposits (wallet);

-- Supplier earnings paid in UNTR (UntrPayout.PaidInUntr). usdg_amount is what the supplier handed in.
CREATE TABLE IF NOT EXISTS untr_payouts (
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  wallet TEXT NOT NULL,
  usdg_amount NUMERIC NOT NULL,
  untr_amount NUMERIC NOT NULL,
  block_number BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS untr_payouts_wallet ON untr_payouts (wallet);

-- Task rewards claimed (TaskRewards.RewardClaimed). task_id is the task's name, or its onchain hash if unknown.
-- amount is USDG base units. Each wallet can claim each task once.
CREATE TABLE IF NOT EXISTS task_claims (
  wallet TEXT NOT NULL,
  task_id TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  tx_hash TEXT NOT NULL,
  block_number BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (wallet, task_id)
);

-- Credit history (services/ledger.ts): one row per movement of credits in or out of a wallet, from CC Transfer
-- events and bonus grants. amount is signed, 18 decimals. kind: mint | lock | refund | sent | received | bonus | burn.
CREATE TABLE IF NOT EXISTS credit_ledger (
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  wallet TEXT NOT NULL,
  kind TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  counterparty TEXT,
  block_number BIGINT NOT NULL,
  at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (tx_hash, log_index, wallet)
);
CREATE INDEX IF NOT EXISTS credit_ledger_wallet ON credit_ledger (wallet, block_number DESC);

CREATE TABLE IF NOT EXISTS listings (
  listing_id TEXT PRIMARY KEY,          -- bytes32 hex, as onchain
  source TEXT NOT NULL,                 -- provider | community
  provider TEXT NOT NULL,               -- runpod | shadeform | mock | community
  provider_ref TEXT NOT NULL,           -- provider's GPU / instance type id
  gpu_name TEXT NOT NULL,
  vram_gb INTEGER NOT NULL,
  region TEXT NOT NULL DEFAULT 'global',
  cost_usd_per_hour NUMERIC,            -- provider cost (null for community)
  cc_per_minute NUMERIC NOT NULL,       -- 18-dec integer, what we want onchain
  onchain_cc_per_minute NUMERIC,        -- what is onchain now
  node_id BIGINT NOT NULL DEFAULT 0,
  available BOOLEAN NOT NULL DEFAULT true,
  active BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS job_specs (
  spec_ref TEXT PRIMARY KEY,            -- bytes32 hex passed to openJob
  wallet TEXT NOT NULL,
  kind TEXT NOT NULL,                   -- gpu | agent | ai
  listing_id TEXT NOT NULL,
  image TEXT,
  template TEXT,
  env_ciphertext TEXT,                  -- encrypted JSON of user env/secrets
  byok_key_id TEXT,
  ssh_public_key TEXT,
  ports TEXT,                           -- JSON array
  auto_renew BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS jobs (
  job_id BIGINT PRIMARY KEY,            -- onchain job id
  wallet TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  spec_ref TEXT NOT NULL,
  node_id BIGINT NOT NULL DEFAULT 0,
  rate_cc_per_minute NUMERIC NOT NULL,
  max_minutes INTEGER NOT NULL,
  used_minutes INTEGER NOT NULL DEFAULT 0,
  settled_minutes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,                 -- opened | provisioning | running | stopping | closed | cancelled | failed
  provider TEXT,
  instance_id TEXT,
  access_json TEXT,
  last_error TEXT,
  stop_requested BOOLEAN NOT NULL DEFAULT false,
  stop_reason TEXT,
  low_balance_notified BOOLEAN NOT NULL DEFAULT false,
  provision_attempts INTEGER NOT NULL DEFAULT 0,
  running_since TIMESTAMPTZ,
  last_metered_at TIMESTAMPTZ,
  cc_burned NUMERIC,
  bonus_used NUMERIC,
  cc_refunded NUMERIC,
  closed_tx TEXT,
  opened_tx TEXT NOT NULL,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS jobs_wallet ON jobs (wallet);
CREATE INDEX IF NOT EXISTS jobs_status ON jobs (status);

CREATE TABLE IF NOT EXISTS job_usage (
  job_id BIGINT NOT NULL,
  minute_index INTEGER NOT NULL,
  state TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (job_id, minute_index)
);

CREATE TABLE IF NOT EXISTS settlements (
  id SERIAL PRIMARY KEY,
  job_id BIGINT NOT NULL,
  minutes_total INTEGER NOT NULL,
  cost NUMERIC,
  bonus_used NUMERIC,
  cc_burned NUMERIC,
  tx_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  provider TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  ciphertext TEXT,                      -- null after deletion
  last4 TEXT NOT NULL,
  status TEXT NOT NULL,                 -- valid | invalid | deleted
  validated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS api_keys_wallet ON api_keys (wallet);

-- One bonus per wallet and one per key fingerprint, forever (survives key deletion).
CREATE TABLE IF NOT EXISTS bonus_claims (
  wallet TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL UNIQUE,
  amount_cc NUMERIC NOT NULL,
  status TEXT NOT NULL,                 -- pending_purchase | granting | granted | failed
  tx_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Referrals: who brought which wallet, and whether the referrer's bonus was paid. One referrer per wallet.
CREATE TABLE IF NOT EXISTS referrals (
  referee TEXT PRIMARY KEY,
  referrer TEXT NOT NULL,
  amount_cc NUMERIC NOT NULL,
  status TEXT NOT NULL,                 -- pending | granting | granted | failed
  tx_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  rewarded_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS referrals_referrer ON referrals (referrer);

CREATE TABLE IF NOT EXISTS bonus_grants (
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  wallet TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  reason TEXT NOT NULL,
  PRIMARY KEY (tx_hash, log_index)
);

CREATE TABLE IF NOT EXISTS nodes (
  node_id BIGINT PRIMARY KEY,           -- onchain id
  owner TEXT NOT NULL,
  spec_hash TEXT,
  onchain_status INTEGER NOT NULL DEFAULT 1,
  token_hash TEXT,
  gpu_model TEXT,
  vram_gb INTEGER,
  benchmark_score NUMERIC,
  reputation INTEGER NOT NULL DEFAULT 5000,
  spot_failures INTEGER NOT NULL DEFAULT 0,
  agent_version TEXT,
  public_host TEXT,
  last_heartbeat TIMESTAMPTZ,
  last_spot_check TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS node_assignments (
  id TEXT PRIMARY KEY,
  node_id BIGINT NOT NULL,
  kind TEXT NOT NULL,                   -- job | benchmark | stop
  job_id BIGINT,
  payload TEXT NOT NULL,                -- JSON (image, env, ports...)
  state TEXT NOT NULL,                  -- queued | accepted | running | done | failed
  access_json TEXT,
  result_json TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS node_assignments_node ON node_assignments (node_id, state);

CREATE TABLE IF NOT EXISTS supplier_earnings (
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  supplier TEXT NOT NULL,
  node_id BIGINT,
  job_id BIGINT,
  kind TEXT NOT NULL,                   -- accrued | claimed_cc | claimed_usdg
  amount NUMERIC NOT NULL,
  paid NUMERIC,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tx_hash, log_index)
);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  wallet TEXT NOT NULL,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  job_id BIGINT,
  read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_wallet ON notifications (wallet);

-- AI models. A job on the AI listing is a prepaid budget: one unit ("minute" onchain) is 1 CC.
CREATE TABLE IF NOT EXISTS ai_budgets (
  job_id BIGINT PRIMARY KEY,
  spent_micro NUMERIC NOT NULL DEFAULT 0,   -- micro-CC used so far (1 CC = 1,000,000)
  settled_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS ai_usage (
  id TEXT PRIMARY KEY,
  job_id BIGINT NOT NULL,
  wallet TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_micro NUMERIC NOT NULL,              -- what the user was charged, micro-CC
  basis TEXT NOT NULL,                      -- usage | estimate | gateway (how the cost was determined)
  generation_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_usage_wallet ON ai_usage (wallet, created_at);

CREATE TABLE IF NOT EXISTS ai_keys (
  id TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  last4 TEXT NOT NULL,
  label TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ai_keys_wallet ON ai_keys (wallet);
-- API keys dashboard: keys made from 2026-12-22 read uni_... (older ones uk_...), and each remembers when it was
-- last used. ai_usage.key_id ties a request's cost to the key that made it (empty for the app's own playground).
ALTER TABLE ai_keys ADD COLUMN IF NOT EXISTS prefix TEXT;
ALTER TABLE ai_keys ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ;
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS key_id TEXT;
-- Why a machine did not start, in the provider's own words. Kept when the job is cancelled; admin overview only.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS start_error TEXT;
CREATE INDEX IF NOT EXISTS ai_usage_key ON ai_usage (key_id, created_at);

-- Agent automation (services/automations.ts). One prompt becomes an automation: the agent writes its own task and
-- schedule, and each run is an agent loop paid from the wallet's AI budget (ai_usage.run_id ties the cost to a run).
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS run_id TEXT;
CREATE INDEX IF NOT EXISTS ai_usage_run ON ai_usage (run_id);

CREATE TABLE IF NOT EXISTS automations (
  id TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  prompt TEXT NOT NULL,                     -- what the user typed
  name TEXT NOT NULL,
  summary TEXT NOT NULL,                    -- one line: what the agent will do
  task TEXT NOT NULL,                       -- the agent's own instructions for each run
  schedule TEXT NOT NULL,                   -- JSON, see services/schedule.ts
  timezone TEXT NOT NULL,
  model TEXT NOT NULL,
  can_stop_jobs BOOLEAN NOT NULL DEFAULT false,
  webhook_ciphertext TEXT,                  -- encrypted delivery URL, if the prompt gave one
  status TEXT NOT NULL,                     -- active | paused | done | deleted
  paused_reason TEXT,
  next_run_at TIMESTAMPTZ,
  last_run_at TIMESTAMPTZ,
  failures INTEGER NOT NULL DEFAULT 0,      -- failed runs in a row
  run_count INTEGER NOT NULL DEFAULT 0,
  memory TEXT,                              -- the agent's note to its next run
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS automations_wallet ON automations (wallet);
CREATE INDEX IF NOT EXISTS automations_due ON automations (status, next_run_at);

CREATE TABLE IF NOT EXISTS automation_runs (
  id TEXT PRIMARY KEY,
  automation_id TEXT NOT NULL,
  wallet TEXT NOT NULL,
  started_by TEXT NOT NULL,                 -- schedule | manual
  status TEXT NOT NULL,                     -- running | ok | quiet | failed
  output TEXT,
  error TEXT,
  steps TEXT,                               -- JSON: the tools the agent used
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS automation_runs_automation ON automation_runs (automation_id, started_at DESC);

-- Things an automation's agent prepared that need the owner's wallet signature: renting a GPU, adding time to a
-- machine. Nothing here spends credits; the owner signs the transaction in the app (or dismisses it).
-- Jobs the owner's agent rented from the owner's spending limit (AgentVault). Onchain the vault is the job's user;
-- wallet is the owner it was rented for. agent_collected: the unused credits are back on the owner's limit.
ALTER TABLE automations ADD COLUMN IF NOT EXISTS can_spend BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS via_agent BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS agent_collected BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS automation_proposals (
  id TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  automation_id TEXT NOT NULL,
  run_id TEXT,
  kind TEXT NOT NULL,                       -- rent | extend | buy
  listing_id TEXT,                          -- rent: what to rent
  job_id BIGINT,                            -- extend: which machine
  minutes INTEGER NOT NULL,
  template TEXT,                            -- rent: one-click template, if the agent chose one
  reason TEXT,
  status TEXT NOT NULL,                     -- pending | signed | dismissed | replaced
  result_job_id BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS automation_proposals_wallet ON automation_proposals (wallet, status);
-- kind "buy": credits to buy and the token to pay with. The price is quoted again at the moment the owner signs.
ALTER TABLE automation_proposals ADD COLUMN IF NOT EXISTS pay_token TEXT;
ALTER TABLE automation_proposals ADD COLUMN IF NOT EXISTS credits NUMERIC;
ALTER TABLE automation_proposals ADD COLUMN IF NOT EXISTS pay_amount TEXT;

-- Pay later (PayLater contract): a job rented against a UNTR deposit is opened by the contract, for this wallet.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS via_paylater BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS paylater_collected BOOLEAN NOT NULL DEFAULT false;
-- One row per wallet that used pay later, copied from the contract whenever one of its events names the wallet.
CREATE TABLE IF NOT EXISTS paylater_accounts (
  wallet TEXT PRIMARY KEY,
  staked NUMERIC NOT NULL DEFAULT 0,    -- UNTR wei
  debt NUMERIC NOT NULL DEFAULT 0,      -- credit wei used by ended rentals, not yet paid
  reserved NUMERIC NOT NULL DEFAULT 0,  -- credit wei locked in running rentals
  due_at TIMESTAMPTZ,
  blocked BOOLEAN NOT NULL DEFAULT false,
  reminded BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
