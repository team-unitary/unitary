"use client";
// One-click templates on the Rent tab: pick what to run, and the image, ports and secrets are set up for you.
// The list of templates and what each needs comes from the backend (GET /v1/templates); the words live here.
import clsx from "clsx";
import { useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { L, type Loc, type Translate } from "@/lib/locale";
import type { Listing, RentTemplate, TemplateAccess } from "@/lib/unitary";
import { haptic } from "@/components/ui/Button";
import { Badge, Field, Select, inputCls } from "./kit";

/** "" is a plain machine: the renter's own image or the default one. */
export type TemplateChoice = "" | RentTemplate["id"];
export const CUSTOM_MODEL = "custom";

const COPY: Record<TemplateChoice, { name: Loc; what: Loc; ready: Loc; icon: string }> = {
  "": {
    name: L("Blank machine", "空白机器"),
    what: L("A GPU with SSH. Bring your own image, or use the default PyTorch one.", "一台带 SSH 的 GPU。可以用自己的镜像，也可以用默认的 PyTorch 镜像。"),
    ready: L("You set it up", "自行配置"),
    icon: "M4 6h16v10H4zM8 20h8M12 16v4",
  },
  jupyter: {
    name: L("Jupyter + PyTorch", "Jupyter + PyTorch"),
    what: L("A notebook in your browser with PyTorch and CUDA ready. Opens with one link, no password to type.", "浏览器里的 Notebook，PyTorch 和 CUDA 已装好。一个链接直接打开，无需输入密码。"),
    ready: L("Ready in about 2 min", "约 2 分钟就绪"),
    icon: "M5 4h14v16H5zM9 8h6M9 12h6M9 16h3",
  },
  comfyui: {
    name: L("ComfyUI", "ComfyUI"),
    what: L("Make images and video with node workflows. ComfyUI and its manager come installed; add your models.", "用节点工作流生成图片和视频。ComfyUI 及其管理器已装好，添加你的模型即可。"),
    ready: L("Ready in about 10 min", "约 10 分钟就绪"),
    icon: "M4 5h7v6H4zM13 13h7v6h-7zM11 8h4v5M9 11v5h4",
  },
  llm: {
    name: L("Open LLM API", "开源大模型 API"),
    what: L("Run Qwen, DeepSeek, Llama or any open model as your own private API. Works with any OpenAI-style client.", "把 Qwen、DeepSeek、Llama 或任意开源模型跑成你专属的 API，兼容所有 OpenAI 风格的客户端。"),
    ready: L("Ready in 5 to 15 min", "5 到 15 分钟就绪"),
    icon: "M12 3l7 4v10l-7 4-7-4V7zM12 12l7-4M12 12v9M12 12L5 8",
  },
};

export const templateName = (id: TemplateChoice | string | null | undefined, t: Translate) => (id && id in COPY ? t(COPY[id as TemplateChoice].name) : "");

/** VRAM the chosen setup needs, in GB (0: any). */
export function neededVram(tpl: RentTemplate | undefined, model: string): number {
  if (!tpl) return 0;
  if (tpl.id !== "llm") return tpl.minVramGb;
  if (model === CUSTOM_MODEL) return tpl.customModelMinVramGb ?? tpl.minVramGb;
  return tpl.models?.find((m) => m.id === model)?.minVramGb ?? tpl.minVramGb;
}

/** Why this GPU cannot run the template, or undefined when it can. */
export function whyNot(tpl: RentTemplate | undefined, l: Listing, model: string, t: Translate): string | undefined {
  if (!tpl) return undefined;
  if (!tpl.sources.includes(l.source as "provider" | "community")) return t("Datacenter GPUs only", "仅限数据中心 GPU");
  if (tpl.excludeGpu && new RegExp(tpl.excludeGpu).test(l.gpu)) return t("Not supported on this card yet", "暂不支持这款显卡");
  const need = neededVram(tpl, model);
  if (need && (l.vramGb ?? 0) < need) return t(`Needs ${need} GB or more`, `需要 ${need} GB 及以上显存`);
  return undefined;
}

export function TemplatePicker({ templates, value, onChange }: { templates: RentTemplate[]; value: TemplateChoice; onChange: (v: TemplateChoice) => void }) {
  const t = useT();
  const ids: TemplateChoice[] = ["", ...templates.map((x) => x.id).filter((id) => id in COPY)];
  return (
    <div role="radiogroup" aria-label={t("What do you want to run?", "你想运行什么？")} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {ids.map((id) => {
        const c = COPY[id];
        const on = value === id;
        return (
          <button
            key={id || "blank"}
            role="radio"
            aria-checked={on}
            onClick={() => {
              haptic(6);
              onChange(id);
            }}
            className={clsx(
              "flex h-full flex-col rounded-[16px] border p-4 text-left transition",
              on ? "border-cyan/50 bg-lp-blue/[0.14]" : "border-transparent bg-white/[0.04] hover:bg-white/[0.06]",
            )}
          >
            <span className="flex items-center gap-2.5">
              <svg viewBox="0 0 24 24" className={clsx("size-5 shrink-0", on ? "text-cyan" : "text-muted")} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d={c.icon} />
              </svg>
              <span className="text-[15px] font-medium text-fg">{t(c.name)}</span>
            </span>
            <span className="mt-2 text-[13px] leading-relaxed text-muted">{t(c.what)}</span>
            <span className="mt-auto pt-3">
              <Badge tone={id ? "info" : "dim"}>{id ? t("One click", "一键启动") + " · " + t(c.ready) : t(c.ready)}</Badge>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** The model choice and the optional Hugging Face token of the LLM template. */
export function LlmOptions({
  tpl,
  model,
  onModel,
  custom,
  onCustom,
  hfToken,
  onHfToken,
}: {
  tpl: RentTemplate;
  model: string;
  onModel: (v: string) => void;
  custom: string;
  onCustom: (v: string) => void;
  hfToken: string;
  onHfToken: (v: string) => void;
}) {
  const t = useT();
  const models = tpl.models ?? [];
  const picked = models.find((m) => m.id === model);
  const needsToken = picked?.gated ?? false;
  return (
    <>
      <Field
        label={t("Model", "模型")}
        hint={t(
          `Needs a GPU with ${neededVram(tpl, model)} GB or more. GPUs that are too small are greyed out in the list.`,
          `需要 ${neededVram(tpl, model)} GB 及以上显存的 GPU。列表中显存不足的 GPU 会变灰。`,
        )}
      >
        <Select
          value={model}
          onChange={onModel}
          options={[
            ...models.map((m) => ({ value: m.id, label: `${m.label} · ${m.minVramGb} GB${m.gated ? t(" · needs a token", " · 需要令牌") : ""}` })),
            { value: CUSTOM_MODEL, label: t("Another model from Hugging Face…", "Hugging Face 上的其他模型…") },
          ]}
        />
      </Field>
      {model === CUSTOM_MODEL && (
        <Field
          label={t("Hugging Face model", "Hugging Face 模型")}
          hint={t("The repo id as written on its Hugging Face page. Check that it fits the GPU's memory before you rent.", "填写 Hugging Face 页面上的仓库 ID。租用前请确认它能装进这台 GPU 的显存。")}
        >
          <input className={clsx(inputCls, "font-mono text-[13px]")} placeholder="Qwen/Qwen2.5-Coder-7B-Instruct" value={custom} onChange={(e) => onCustom(e.target.value.trim())} />
        </Field>
      )}
      {(needsToken || model === CUSTOM_MODEL) && (
        <Field
          label={needsToken ? t("Hugging Face token", "Hugging Face 令牌") : t("Hugging Face token (only for gated models)", "Hugging Face 令牌（仅受限模型需要）")}
          hint={t(
            "A read token from an account that has been granted access to this model. Stored encrypted and passed only to your machine.",
            "来自已获得该模型访问权限的账户的只读令牌。加密存储，只会传给你自己的机器。",
          )}
        >
          <input className={clsx(inputCls, "font-mono text-[13px]")} type="password" autoComplete="off" placeholder="hf_…" value={hfToken} onChange={(e) => onHfToken(e.target.value.trim())} />
        </Field>
      )}
    </>
  );
}

/** A short line under the form saying what this template will give the renter. */
export function TemplateNote({ id }: { id: TemplateChoice }) {
  const t = useT();
  if (!id) return null;
  const text: Record<Exclude<TemplateChoice, "">, ReactNode> = {
    jupyter: t(
      "When it is running, press Connect in My jobs and open Jupyter with one link. Files in /workspace are kept until you stop the job.",
      "运行后，在「我的任务」中点击「连接」，一个链接即可打开 Jupyter。/workspace 中的文件会保留到你停止任务为止。",
    ),
    comfyui: t(
      "When it is running, press Connect in My jobs and open ComfyUI. The first start takes about 10 minutes. Anyone who has the link can use it, so do not share it, and stop the job when you are done.",
      "运行后，在「我的任务」中点击「连接」打开 ComfyUI。首次启动大约需要 10 分钟。任何拿到链接的人都能使用，请不要分享链接，用完记得停止任务。",
    ),
    llm: t(
      "When it is running, press Connect in My jobs for your API address and key. The model downloads on first start, so the API answers a few minutes after the machine turns running. You pay for the GPU by the minute, not per token.",
      "运行后，在「我的任务」中点击「连接」获取 API 地址和密钥。首次启动要下载模型，机器显示运行中之后再过几分钟 API 才会响应。按 GPU 使用分钟计费，不按 token 计费。",
    ),
  };
  return <p className="rounded-[12px] bg-white/[0.03] px-4 py-3 text-[13px] leading-relaxed text-muted">{text[id]}</p>;
}

function Copy({ label, text, secret }: { label: string; text: string; secret?: boolean }) {
  const t = useT();
  const [done, setDone] = useState(false);
  const [shown, setShown] = useState(!secret);
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="shrink-0 font-sans text-[12.5px] text-muted">{label}</span>
      <code className="min-w-0 flex-1 truncate text-right text-fg">{shown ? text : "•".repeat(Math.min(28, text.length))}</code>
      {secret && (
        <button className="shrink-0 font-sans text-[12px] text-muted" onClick={() => setShown((v) => !v)}>
          {shown ? t("Hide", "隐藏") : t("Show", "显示")}
        </button>
      )}
      <button
        className="shrink-0 font-sans text-[12px] text-cyan"
        onClick={() => {
          void navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        }}
      >
        {done ? t("Copied", "已复制") : t("Copy", "复制")}
      </button>
    </div>
  );
}

const openCls = "inline-flex h-10 items-center justify-center rounded-[12px] bg-fg px-4 font-sans text-[14px] font-medium text-black transition hover:opacity-90";

/** Ready-made links and keys of a running template job, shown above the raw SSH line and ports. */
export function TemplateAccessView({ access }: { access: TemplateAccess }) {
  const t = useT();
  if (access.id === "jupyter") {
    return access.url ? (
      <div className="space-y-2">
        <a href={access.url} target="_blank" rel="noreferrer" className={openCls}>
          {t("Open Jupyter", "打开 Jupyter")}
        </a>
        <p className="font-sans text-[12.5px] leading-relaxed text-muted">
          {t(
            "If the page shows an error right after the machine starts, Jupyter is still starting: wait a few seconds and reload.",
            "如果机器刚启动时页面报错，说明 Jupyter 仍在启动：等几秒再刷新。",
          )}
        </p>
      </div>
    ) : (
      <Wait />
    );
  }
  if (access.id === "comfyui") {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {access.url ? (
            <a href={access.url} target="_blank" rel="noreferrer" className={openCls}>
              {t("Open ComfyUI", "打开 ComfyUI")}
            </a>
          ) : (
            <Wait />
          )}
          {access.jupyterUrl && (
            <a href={access.jupyterUrl} target="_blank" rel="noreferrer" className={clsx(openCls, "bg-white/10 text-fg")}>
              {t("Open files (Jupyter)", "打开文件（Jupyter）")}
            </a>
          )}
        </div>
        <p className="font-sans text-[12.5px] leading-relaxed text-muted">
          {t(
            "If the page does not load yet, ComfyUI is still starting: wait a minute and reload. Put models in /workspace/runpod-slim/ComfyUI/models.",
            "如果页面还打不开，说明 ComfyUI 仍在启动：等一分钟再刷新。模型请放到 /workspace/runpod-slim/ComfyUI/models。",
          )}
        </p>
      </div>
    );
  }
  if (!access.baseUrl) return <Wait />;
  const curl = `curl ${access.baseUrl}/chat/completions -H "Authorization: Bearer ${access.apiKey ?? ""}" -H "Content-Type: application/json" -d '{"model":"${access.model ?? ""}","messages":[{"role":"user","content":"Hello"}]}'`;
  return (
    <div className="space-y-2">
      <Copy label={t("API address", "API 地址")} text={access.baseUrl} />
      {access.apiKey && <Copy label={t("API key", "API 密钥")} text={access.apiKey} secret />}
      {access.model && <Copy label={t("Model", "模型")} text={access.model} />}
      <Copy label={t("Test call", "测试调用")} text={curl} />
      <p className="font-sans text-[12.5px] leading-relaxed text-muted">
        {t(
          "Use these in any OpenAI-style client. The model downloads and loads on first start: until it is ready the address answers with an error, usually for 5 to 15 minutes.",
          "可用于任何 OpenAI 风格的客户端。首次启动要下载并加载模型：就绪之前该地址会返回错误，通常需要 5 到 15 分钟。",
        )}
      </p>
    </div>
  );
}

function Wait() {
  const t = useT();
  return <p className="font-sans text-[13px] text-muted">{t("The link is not ready yet. Press Connect again in a moment.", "链接还没准备好，请稍后再点一次「连接」。")}</p>;
}
