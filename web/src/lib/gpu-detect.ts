// Reads the GPU of the computer this browser runs on, and matches it to a GPU family Unitary accepts.
// This is a first look only: the node agent reads the real model on the machine (nvidia-smi) before anything is listed.

export type DetectedGpu = {
  /** What the browser reports, cleaned up for display, e.g. "NVIDIA GeForce RTX 4090". Empty if the browser hides it. */
  name: string;
  nvidia: boolean;
  os: "linux" | "windows" | "mac" | "phone" | "other";
};

/** "ANGLE (NVIDIA, NVIDIA GeForce RTX 4090 (0x00002684) Direct3D11 vs_5_0 ps_5_0, D3D11)" -> "NVIDIA GeForce RTX 4090" */
function clean(renderer: string): string {
  let r = renderer.trim();
  const angle = /^ANGLE \((.*)\)$/.exec(r);
  if (angle) {
    const parts = angle[1].split(",").map((p) => p.trim());
    r = parts.length >= 2 ? parts[1] : parts[0];
  }
  return r
    .replace(/^ANGLE Metal Renderer:\s*/i, "")
    .replace(/\(0x[0-9a-f]+\)/gi, "")
    .replace(/\s(Direct3D|OpenGL|Metal|Vulkan|D3D)\S*.*$/i, "")
    .replace(/^Vulkan .*$/i, "")
    .replace(/\/PCIe.*$/i, "")
    .replace(/,? or similar$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function os(): DetectedGpu["os"] {
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return "phone";
  if (/Windows/i.test(ua)) return "windows";
  if (/Mac OS X|Macintosh/i.test(ua)) return "mac";
  if (/Linux|X11|CrOS/i.test(ua)) return "linux";
  return "other";
}

function webglRenderer(): string {
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return "";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return typeof r === "string" ? r : "";
  } catch {
    return "";
  }
}

async function webgpuName(): Promise<string> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<{ info?: { vendor?: string; description?: string; device?: string } } | null> } }).gpu;
    const info = (await gpu?.requestAdapter())?.info;
    if (!info) return "";
    return info.description || [info.vendor, info.device].filter(Boolean).join(" ");
  } catch {
    return "";
  }
}

export async function detectGpu(): Promise<DetectedGpu> {
  let name = clean(webglRenderer());
  // Some browsers answer WebGL with a generic name; WebGPU sometimes knows more.
  if (!name || /^(Apple GPU|WebKit WebGL|Mozilla|Google SwiftShader|llvmpipe)/i.test(name)) name = clean(await webgpuName()) || name;
  return { name, nvidia: /nvidia|geforce|quadro|tesla|\brtx\b|\bgtx\b/i.test(name), os: os() };
}

const words = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim().split(" ");

/**
 * The accepted GPU family that `name` is, e.g. "NVIDIA GeForce RTX 4070 Ti SUPER" -> "RTX 4070 Ti 12GB".
 * `families` are names like "RTX 4090 24GB"; the memory size at the end is not part of the model.
 * Longer models are tried first, so "RTX 4070 Ti" wins over "RTX 4070" and "L40S" over "L40".
 */
export function matchGpu<T extends { name: string }>(name: string, families: T[]): T | undefined {
  const have = words(name);
  const model = (f: T) => words(f.name.replace(/\s*\d+\s*GB$/i, ""));
  return [...families]
    .sort((a, b) => model(b).join(" ").length - model(a).join(" ").length)
    .find((f) => {
      const want = model(f);
      return have.some((_, i) => want.every((w, j) => have[i + j] === w));
    });
}
