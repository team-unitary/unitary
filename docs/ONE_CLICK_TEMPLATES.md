# One-click templates

Shipped 2026-12-21. Live on `https://unitary.cloud/app` (Rent tab) and `https://api.unitary.cloud/v1/templates`.

A template lets a user start a ready-made setup instead of a blank machine: they pick what they want to run, pick a GPU, and press Start. Unitary sets the image, the ports, the start command and the passwords. Billing is unchanged: per started minute of the GPU, unused minutes refunded on stop.

## The three templates

| Template | Image | What the user gets | Runs on |
|---|---|---|---|
| **Jupyter + PyTorch** (`jupyter`) | the default GPU image (`runpod/pytorch:2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04`) | A notebook in the browser. Connect gives one link that signs in with a random token. SSH also works. | Any GPU |
| **ComfyUI** (`comfyui`) | `runpod/comfyui:latest` | ComfyUI with its manager, plus Jupyter for files. SSH also works. Ready in about 10 minutes. | 12 GB or more; not RTX 50-series |
| **Open LLM API** (`llm`) | `vllm/vllm-openai:latest` | An open model served as the user's own OpenAI-style API. Connect shows the address, a random API key, the model name and a test call. No SSH. | Datacenter GPUs only, with enough memory for the model |

LLM models offered: Qwen 2.5 7B Instruct (24 GB), DeepSeek R1 Distill Qwen 14B (48 GB), Llama 3.1 8B Instruct (24 GB, gated: needs a Hugging Face token), or any Hugging Face repo id (16 GB minimum).

## What the user sees

- **Rent tab:** a "What do you want to run?" row: Blank machine, Jupyter + PyTorch, ComfyUI, Open LLM API. GPUs that cannot run the chosen template are greyed out with the reason. The LLM template adds a model menu and a Hugging Face token field.
- **My jobs, Connect:** "Open Jupyter" / "Open ComfyUI" buttons, or for the LLM the API address, key (show/hide), model and a copyable `curl` test call.
- English and Chinese throughout. Docs: `/docs/rent` and `/zh/docs/rent`, section "One-click templates".

## How it works

1. `GET /v1/templates` lists the templates. The backend owns the list; the web app only adds names, descriptions and icons.
2. `POST /v1/specs` accepts `template` and `templateParams { model?, hfToken? }`. The backend checks the fit (GPU memory, datacenter vs community, RTX 50-series) and refuses a bad one with HTTP 400 **before any credits are locked**. It then resolves the template to an image, ports and environment, generating the passwords and API key, and stores them in the spec's encrypted env.
3. The user opens the job onchain exactly as before (`JobEscrow.openJob`). No contract change, no database migration (uses the existing `job_specs.template` column).
4. At launch the orchestrator rebuilds the start command from the stored env and passes it to the provider.
5. `GET /v1/jobs/:id/access` returns an extra `template` object (links, key, model) to the job's owner only.

Security notes:
- Secrets are random per job, stored encrypted (AES-256-GCM) and returned only to the job owner.
- The model id must match a strict Hugging Face repo pattern, so it cannot inject extra command-line arguments.
- ComfyUI has no login of its own: anyone with the link can use it. The app says so.

## Files

| Where | What |
|---|---|
| `backend/src/services/templates.ts` | Template definitions, fit checks, resolve, launch command, access view |
| `backend/src/api/server.ts` | `/v1/templates`, template handling in `/v1/specs`, `template` in jobs and access |
| `backend/src/services/jobs.ts` | Passes the start command and shared memory to the provider at launch |
| `backend/src/providers/{types,runpod,shadeform,community}.ts` | `LaunchSpec.cmd` and `shmGb`, sent to each provider |
| `node-agent/src/agent.ts` | Runs `cmd` and `--shm-size` on community GPUs |
| `sdk/src/index.ts` | `templates()`, `rent({ template, templateParams })`, `access.template` |
| `web/src/components/app/Templates.tsx` | Picker, LLM options, notes, access view |
| `web/src/components/app/UnitaryApp.tsx` | Rent tab and My jobs wiring |
| `web/src/lib/unitary.ts` | Types and Chinese versions of the template errors |
| `web/src/components/docs/pages.tsx`, `docs/zh/part1.tsx`, `app/Guides.tsx` | User docs |
| `backend/test/templates.test.ts` | 7 unit tests |
| `backend/scripts/e2e.ts` | New end-to-end step for templates |
| `backend/scripts/provider-live-test.ts` | `TEMPLATE=`, `MODEL=`, `MIN_VRAM=`, `READY_MINUTES=`, `FUNDER_PRIVATE_KEY=` |

## Testing

- Unit tests: 7 pass (`cd backend && npm test`).
- End-to-end on a local chain: 19 checks pass (`cd backend && npm run e2e`).
- Web: type check, lint and production build pass; Rent and My jobs viewed in a browser in English and Chinese, desktop and phone width.
- Real GPUs, through the testnet backend (2026-12-21):

| Template | RunPod | Shadeform |
|---|---|---|
| Jupyter + PyTorch | Passed 2 of 3 runs (see below) | Passed |
| ComfyUI | Passed twice (9.5 min to start the first time, about 3.5 min once the image was cached) | Passed (about 7 min to the page) |
| Open LLM API (Qwen 2.5 7B) | Passed twice (model answered in about 3 min) | Passed |

Every test job stopped and refunded onchain, and no machine was left at either provider.

One Jupyter run on RunPod failed a check: the page loaded, but the sign-in call with the link's token returned 404 a few seconds after the machine started. An identical rental two minutes later signed in on the first try, so it looks like the notebook server not being ready yet; it was not reproduced. The app now shows a "wait a few seconds and reload" hint under Open Jupyter, and the live test retries that check for 90 seconds.

The production API (`api.unitary.cloud`) was also checked with a throwaway wallet: it accepts all three templates on real listings and refuses a model too big for the card and a tampered model name. That check locks no credits and starts no machine.

To repeat a live test (spends real provider balance):

```bash
cd backend && npm run testnet          # terminal 1
TEMPLATE=llm PROVIDER=runpod MIN_VRAM=24 MINUTES=30 \
  node --env-file=../contracts/.env.testnet scripts/provider-live-test.ts
```

## Known limits

- **No paid template rental has been run on mainnet itself.** Tests used testnet with the same code and provider accounts.
- **Shadeform links are plain `http://` on an IP address**, so the LLM API key and Jupyter token travel unencrypted there. RunPod links are `https`. Fixing it needs a proxy in front.
- **Community GPUs** can run Jupyter and ComfyUI; the LLM template is datacenter-only until supplier machines update their node agent.
- **ComfyUI is excluded on RTX 50-series** cards (the image does not support them yet).
- A provider can be out of capacity for a GPU; the job is then cancelled and fully refunded automatically.
