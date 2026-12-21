import { test } from "node:test";
import assert from "node:assert/strict";
import { TEMPLATES, TemplateError, launchExtras, publicTemplates, resolveTemplate, templateAccess, templateById } from "../src/services/templates.ts";

const big = { source: "provider", gpu_name: "RTX 4090", vram_gb: 24 };
const tpl = (id: string) => templateById(id)!;

test("every template is listed publicly with a usable image", () => {
  const pub = publicTemplates("default/image:1");
  assert.deepEqual(pub.map((t) => t.id), TEMPLATES.map((t) => t.id));
  assert.equal(pub.find((t) => t.id === "jupyter")!.image, "default/image:1");
  for (const t of pub) assert.match(t.image, /^[\w./:@-]+$/);
});

test("jupyter: default image, a fresh token each time, and a link that carries it", () => {
  const a = resolveTemplate(tpl("jupyter"), big);
  const b = resolveTemplate(tpl("jupyter"), big);
  assert.equal(a.image, null);
  assert.deepEqual(a.ports, ["22/tcp", "8888/http"]);
  assert.ok(a.env.JUPYTER_PASSWORD.length >= 24);
  assert.notEqual(a.env.JUPYTER_PASSWORD, b.env.JUPYTER_PASSWORD);
  assert.deepEqual(launchExtras("jupyter", a.env), {});
  const acc = templateAccess("jupyter", a.env, { urls: { jupyter: "https://x-8888.proxy.runpod.net/" } });
  assert.deepEqual(acc, { id: "jupyter", url: `https://x-8888.proxy.runpod.net/lab?token=${encodeURIComponent(a.env.JUPYTER_PASSWORD)}` });
  // Community nodes label ports by number.
  assert.match((templateAccess("jupyter", a.env, { urls: { "8888": "http://1.2.3.4:40001" } }) as { url: string }).url, /^http:\/\/1\.2\.3\.4:40001\/lab\?token=/);
});

test("comfyui: never leaves the file browser on its default password, and skips RTX 50-series", () => {
  const r = resolveTemplate(tpl("comfyui"), big);
  assert.equal(r.image, "runpod/comfyui:latest");
  assert.ok(r.env.FILEBROWSER_PASSWORD.length >= 24);
  assert.ok(!r.ports.includes("8080/http"));
  assert.throws(() => resolveTemplate(tpl("comfyui"), { ...big, gpu_name: "RTX 5090" }), TemplateError);
  assert.throws(() => resolveTemplate(tpl("comfyui"), { ...big, vram_gb: 8 }), /at least 12 GB/);
  assert.equal((templateAccess("comfyui", r.env, { urls: { "http-8188": "https://x-8188.proxy.runpod.net" } }) as { url: string }).url, "https://x-8188.proxy.runpod.net");
});

test("llm: model becomes the container command, the API key stays in env", () => {
  const r = resolveTemplate(tpl("llm"), big, { model: "Qwen/Qwen2.5-7B-Instruct" });
  assert.equal(r.image, "vllm/vllm-openai:latest");
  assert.deepEqual(r.ports, ["8000/http"]);
  assert.match(r.env.VLLM_API_KEY, /^sk-/);
  const x = launchExtras("llm", r.env);
  assert.deepEqual(x.cmd, ["--model", "Qwen/Qwen2.5-7B-Instruct", "--host", "0.0.0.0", "--port", "8000"]);
  assert.ok(!x.cmd!.join(" ").includes(r.env.VLLM_API_KEY));
  assert.equal(x.shmGb, 8);
  assert.deepEqual(templateAccess("llm", r.env, { urls: { "http-8000": "http://1.2.3.4:8000" } }), {
    id: "llm",
    baseUrl: "http://1.2.3.4:8000/v1",
    apiKey: r.env.VLLM_API_KEY,
    model: "Qwen/Qwen2.5-7B-Instruct",
  });
});

test("llm: refuses what would fail after the machine is already billing", () => {
  const llm = tpl("llm");
  assert.throws(() => resolveTemplate(llm, { ...big, source: "community" }), /datacenter GPUs only/);
  assert.throws(() => resolveTemplate(llm, big, { model: "deepseek-ai/DeepSeek-R1-Distill-Qwen-14B" }), /at least 48 GB/);
  assert.throws(() => resolveTemplate(llm, big, { model: "meta-llama/Llama-3.1-8B-Instruct" }), /gated model/);
  assert.throws(() => resolveTemplate(llm, big, { model: "Qwen/Qwen2.5-7B-Instruct", hfToken: "nope" }), /Hugging Face token/);
  assert.equal(resolveTemplate(llm, big, { model: "meta-llama/Llama-3.1-8B-Instruct", hfToken: `hf_${"a".repeat(30)}` }).env.HF_TOKEN, `hf_${"a".repeat(30)}`);
});

test("llm: a model name can never smuggle extra arguments or shell text into the command", () => {
  const llm = tpl("llm");
  for (const model of ["a/b --trust-remote-code", "a/b;rm -rf /", "a/b$(id)", "../../etc/passwd", "a/b c", "noslash", "a/b\n--x"]) {
    assert.throws(() => resolveTemplate(llm, big, { model }), TemplateError, model);
  }
  // Even if a bad value reached the stored env, no command is built from it.
  assert.deepEqual(launchExtras("llm", { MODEL_ID: "a/b --evil" }), {});
});

test("options are refused on templates that take none, and unknown templates do nothing", () => {
  assert.throws(() => resolveTemplate(tpl("jupyter"), big, { model: "a/b" }), /takes no options/);
  assert.equal(templateById("nope"), undefined);
  assert.equal(templateAccess("nope", {}, {}), undefined);
  assert.deepEqual(launchExtras(null, {}), {});
});
