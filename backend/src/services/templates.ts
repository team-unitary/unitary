/**
 * One-click templates: ready-made setups a renter can start without knowing Docker.
 *
 * A template turns into an ordinary job spec (image, ports, env) plus, for some, a container command. Secrets a
 * template needs (the Jupyter token, the API key of a model server) are generated here, stored in the spec's
 * encrypted env, and handed back to the owner with the job's access details.
 *
 * Every image listed here must start its service from env and command alone: providers get nothing else.
 */
import { randomToken } from "../crypto.ts";
import type { Access } from "../providers/types.ts";

export type TemplateId = "jupyter" | "comfyui" | "llm";

export type TemplateModel = {
  /** Hugging Face repo id, served under this same name. */
  id: string;
  label: string;
  minVramGb: number;
  /** The repo is gated: the renter must pass a Hugging Face token that has access to it. */
  gated: boolean;
};

export type Template = {
  id: TemplateId;
  /** Empty: the platform's default GPU image. */
  image: string;
  ports: string[];
  minVramGb: number;
  /** Where it can run. Templates that need a container command run on datacenter GPUs only (see `launchExtras`). */
  sources: Array<"provider" | "community">;
  /** GPU names this image cannot run on. */
  excludeGpu?: RegExp;
  /** Whether the renter's SSH key is used. False for images that ship no SSH server. */
  ssh: boolean;
  models?: TemplateModel[];
};

// Models with open weights that vLLM serves as they are. VRAM is what the full-precision weights need, with room
// for context; a model that does not fit fails to load after the machine is already billing.
const LLM_MODELS: TemplateModel[] = [
  { id: "Qwen/Qwen2.5-7B-Instruct", label: "Qwen 2.5 7B Instruct", minVramGb: 24, gated: false },
  { id: "deepseek-ai/DeepSeek-R1-Distill-Qwen-14B", label: "DeepSeek R1 Distill 14B", minVramGb: 48, gated: false },
  { id: "meta-llama/Llama-3.1-8B-Instruct", label: "Llama 3.1 8B Instruct", minVramGb: 24, gated: true },
];

/** VRAM asked of a model the renter names themselves: enough for a 7B model, the smallest we would suggest. */
const CUSTOM_MODEL_MIN_VRAM_GB = 16;
const LLM_PORT = 8000;

export const TEMPLATES: Template[] = [
  {
    id: "jupyter",
    image: "",
    ports: ["22/tcp", "8888/http"],
    minVramGb: 0,
    sources: ["provider", "community"],
    ssh: true,
  },
  {
    id: "comfyui",
    // Runpod's maintained ComfyUI image: UI on 8188, JupyterLab on 8888 (JUPYTER_PASSWORD), SSH from PUBLIC_KEY.
    // Built for CUDA 12, which does not run on RTX 50-series cards.
    image: "runpod/comfyui:latest",
    ports: ["22/tcp", "8188/http", "8888/http"],
    minVramGb: 12,
    sources: ["provider", "community"],
    excludeGpu: /\b50[5-9]0\b/,
    ssh: true,
  },
  {
    id: "llm",
    // vLLM's OpenAI-compatible server. The image's entrypoint is `vllm serve`; the model comes from the command.
    image: "vllm/vllm-openai:latest",
    ports: [`${LLM_PORT}/http`],
    minVramGb: Math.min(...LLM_MODELS.map((m) => m.minVramGb), CUSTOM_MODEL_MIN_VRAM_GB),
    sources: ["provider"],
    ssh: false,
    models: LLM_MODELS,
  },
];

const BY_ID = new Map(TEMPLATES.map((t) => [t.id as string, t]));
export const templateById = (id: string | null | undefined): Template | undefined => (id ? BY_ID.get(id) : undefined);

/** What `GET /v1/templates` returns: the facts a client needs to offer a template and to pick a GPU that fits it. */
export function publicTemplates(defaultImage: string) {
  return TEMPLATES.map((t) => ({
    id: t.id,
    image: t.image || defaultImage,
    ports: t.ports,
    minVramGb: t.minVramGb,
    sources: t.sources,
    excludeGpu: t.excludeGpu?.source ?? null,
    ssh: t.ssh,
    models: t.models ?? null,
    customModelMinVramGb: t.id === "llm" ? CUSTOM_MODEL_MIN_VRAM_GB : null,
  }));
}

export class TemplateError extends Error {}

export type TemplateParams = { model?: string; hfToken?: string };
type ListingFacts = { source: string; gpu_name: string | null; vram_gb: number | string | null };

const HF_REPO = /^[A-Za-z0-9][\w.-]{0,95}\/[A-Za-z0-9][\w.-]{0,95}$/;
const HF_TOKEN = /^hf_[A-Za-z0-9]{20,80}$/;

/**
 * Checks that the template can run on this listing and returns what the job spec stores for it.
 * Throws TemplateError with a message meant for the renter.
 */
export function resolveTemplate(t: Template, listing: ListingFacts, params: TemplateParams = {}): { image: string | null; ports: string[]; env: Record<string, string> } {
  if (!t.sources.includes(listing.source as "provider" | "community")) throw new TemplateError("this template runs on datacenter GPUs only, pick one of those");
  if (t.excludeGpu && listing.gpu_name && t.excludeGpu.test(listing.gpu_name)) throw new TemplateError(`this template does not run on ${listing.gpu_name} yet, pick another GPU`);

  const env: Record<string, string> = {};
  let minVram = t.minVramGb;

  if (t.id === "jupyter" || t.id === "comfyui") {
    env.JUPYTER_PASSWORD = randomToken(24);
  }
  if (t.id === "comfyui") {
    // The image also runs a file browser with a well-known default password. Its port is not opened, and the
    // password is replaced anyway so it is never the default on a network we do not control.
    env.FILEBROWSER_PASSWORD = randomToken(24);
  }
  if (t.id === "llm") {
    const model = params.model ?? LLM_MODELS[0].id;
    if (!HF_REPO.test(model)) throw new TemplateError("model must be a Hugging Face repo id such as Qwen/Qwen2.5-7B-Instruct");
    const known = LLM_MODELS.find((m) => m.id === model);
    if (params.hfToken !== undefined && !HF_TOKEN.test(params.hfToken)) throw new TemplateError("that does not look like a Hugging Face token (it starts with hf_)");
    if (known?.gated && !params.hfToken) throw new TemplateError(`${known.label} is a gated model: add a Hugging Face token that has access to it`);
    minVram = known?.minVramGb ?? CUSTOM_MODEL_MIN_VRAM_GB;
    env.MODEL_ID = model;
    env.VLLM_API_KEY = `sk-${randomToken(32)}`;
    // Weights go to the large persistent disk where there is one; the container disk is too small for big models.
    env.HF_HOME = "/workspace/hf";
    if (params.hfToken) env.HF_TOKEN = params.hfToken;
  } else if (params.model !== undefined || params.hfToken !== undefined) {
    throw new TemplateError("this template takes no options");
  }

  const vram = Number(listing.vram_gb ?? 0);
  if (minVram > 0 && vram < minVram) throw new TemplateError(`this needs a GPU with at least ${minVram} GB of memory, the one you picked has ${vram} GB`);

  return { image: t.image || null, ports: t.ports, env };
}

/** Container command and shared memory for a template job, rebuilt from the spec's env at launch. */
export function launchExtras(templateId: string | null | undefined, env: Record<string, string>): { cmd?: string[]; shmGb?: number } {
  if (templateId !== "llm" || !env.MODEL_ID || !HF_REPO.test(env.MODEL_ID)) return {};
  return {
    cmd: ["--model", env.MODEL_ID, "--host", "0.0.0.0", "--port", String(LLM_PORT)],
    // vLLM's workers share tensors through /dev/shm; Docker's 64 MB default is not enough.
    shmGb: 8,
  };
}

export type TemplateAccess =
  | { id: "jupyter"; url?: string }
  | { id: "comfyui"; url?: string; jupyterUrl?: string }
  | { id: "llm"; baseUrl?: string; apiKey?: string; model?: string };

/** The JupyterLab page of a Jupyter URL, signed in with its token. */
function withToken(url: string | undefined, token: string | undefined): string | undefined {
  if (!url || !token) return url;
  try {
    const u = new URL(url);
    u.pathname = `${u.pathname.replace(/\/+$/, "")}/lab`;
    u.search = `?token=${encodeURIComponent(token)}`;
    return u.toString();
  } catch {
    return url;
  }
}

/** Ready-to-use links and secrets for the owner of a running template job. */
export function templateAccess(templateId: string | null | undefined, env: Record<string, string>, access: Access): TemplateAccess | undefined {
  const urls = access.urls ?? {};
  // Providers label the Jupyter port "jupyter" and others "http-<port>"; community nodes use the bare port number.
  const jupyter = urls.jupyter ?? urls["8888"];
  if (templateId === "jupyter") return { id: "jupyter", url: withToken(jupyter, env.JUPYTER_PASSWORD) };
  if (templateId === "comfyui") return { id: "comfyui", url: urls["http-8188"] ?? urls["8188"], jupyterUrl: withToken(jupyter, env.JUPYTER_PASSWORD) };
  if (templateId === "llm") {
    const base = urls[`http-${LLM_PORT}`] ?? urls[String(LLM_PORT)];
    return { id: "llm", baseUrl: base ? `${base.replace(/\/+$/, "")}/v1` : undefined, apiKey: env.VLLM_API_KEY, model: env.MODEL_ID };
  }
  return undefined;
}
