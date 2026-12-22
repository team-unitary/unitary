// Everything drawn on screen: the banner, boxes, the spinner, menus and prompts. Plain ANSI, no dependencies.
// Colors turn off by themselves when the output is not a terminal or NO_COLOR is set.
import { emitKeypressEvents } from "node:readline";
import { createInterface } from "node:readline/promises";

const stdout = process.stdout;
const stdin = process.stdin;

export const isTTY = () => Boolean(stdout.isTTY && stdin.isTTY);
const useColor = () => Boolean(stdout.isTTY) && !process.env.NO_COLOR && process.env.TERM !== "dumb";

const esc = (code: string) => (s: string) => (useColor() ? `\x1b[${code}m${s}\x1b[0m` : s);
const rgb = (r: number, g: number, b: number) => esc(`38;2;${r};${g};${b}`);
export const c = {
  dim: esc("2"),
  bold: esc("1"),
  blue: rgb(122, 162, 255),
  sky: rgb(160, 200, 255),
  green: rgb(120, 220, 160),
  yellow: rgb(240, 200, 110),
  red: rgb(255, 120, 120),
  gray: rgb(130, 140, 160),
};

/** Printed width of a string: ANSI codes take no room. */
export const width = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "").length;
export const cols = () => Math.max(40, Math.min(stdout.columns || 80, 100));

export const out = (s = "") => void stdout.write(s + "\n");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- banner

const LOGO = [
  "██╗   ██╗███╗   ██╗██╗████████╗ █████╗ ██████╗ ██╗   ██╗",
  "██║   ██║████╗  ██║██║╚══██╔══╝██╔══██╗██╔══██╗╚██╗ ██╔╝",
  "██║   ██║██╔██╗ ██║██║   ██║   ███████║██████╔╝ ╚████╔╝ ",
  "██║   ██║██║╚██╗██║██║   ██║   ██╔══██║██╔══██╗  ╚██╔╝  ",
  "╚██████╔╝██║ ╚████║██║   ██║   ██║  ██║██║  ██║   ██║   ",
  " ╚═════╝ ╚═╝  ╚═══╝╚═╝   ╚═╝   ╚═╝  ╚═╝╚═╝  ╚═╝   ╚═╝   ",
];
const SMALL_LOGO = ["▞▞  U N I T A R Y"];

/** Soft blue running left to right, with a bright band at `shine` (a column) for the sweep effect. */
function paint(line: string, shine: number): string {
  if (!useColor()) return line;
  let s = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === " ") {
      s += ch;
      continue;
    }
    const t = i / (line.length - 1);
    const glow = Math.max(0, 1 - Math.abs(i - shine) / 6);
    const mix = (a: number, b: number) => Math.round(a + (b - a) * t + (255 - (a + (b - a) * t)) * glow);
    s += `\x1b[38;2;${mix(96, 170)};${mix(140, 205)};${mix(255, 255)}m${ch}`;
  }
  return s + "\x1b[0m";
}

/** The Unitary wordmark. In a terminal it is drawn with a light sweeping across it once. */
export async function banner(opts: { animate?: boolean } = {}) {
  const logo = cols() >= LOGO[0].length + 2 ? LOGO : SMALL_LOGO;
  const animate = (opts.animate ?? true) && useColor() && isTTY();
  out();
  if (!animate) {
    for (const l of logo) out(" " + paint(l, -99));
    out();
    return;
  }
  const w = logo[0].length;
  stdout.write("\x1b[?25l");
  try {
    for (const l of logo) out(" " + paint(l, -99));
    for (let x = -6; x <= w + 6; x += 3) {
      stdout.write(`\x1b[${logo.length}A`);
      for (const l of logo) out(" " + paint(l, x));
      await sleep(16);
    }
  } finally {
    stdout.write("\x1b[?25h");
  }
  out();
}

// ---------------------------------------------------------------- boxes and lines

/** A rounded box around some lines, as wide as the widest line. */
export function box(lines: string[], color: (s: string) => string = c.blue): string {
  const inner = Math.min(cols() - 4, Math.max(...lines.map(width)));
  const row = (l: string) => `${color("│")} ${l}${" ".repeat(Math.max(0, inner - width(l)))} ${color("│")}`;
  return [color(`╭${"─".repeat(inner + 2)}╮`), ...lines.map(row), color(`╰${"─".repeat(inner + 2)}╯`)].join("\n");
}

/** Wraps plain text to the terminal, keeping an indent on every line. */
export function wrap(text: string, indent = 2): string {
  const max = cols() - indent - 1;
  const pad = " ".repeat(indent);
  return text
    .split("\n")
    .map((para) => {
      const lines: string[] = [];
      let line = "";
      for (const word of para.split(" ")) {
        if (line && width(line) + 1 + width(word) > max) {
          lines.push(line);
          line = word;
        } else line = line ? `${line} ${word}` : word;
      }
      lines.push(line);
      return lines.map((l) => pad + l).join("\n");
    })
    .join("\n");
}

/** One tool call, the way it shows while the agent works: a dot, what it did, and the result under it. */
export const toolLine = (title: string, result: string, ok = true) => `${(ok ? c.green : c.red)("●")} ${c.bold(title)}\n  ${c.gray("⎿")} ${c.dim(result)}`;

// ---------------------------------------------------------------- spinner

const FRAMES = ["✶", "✸", "✹", "✺", "✹", "✷"];

/** A small animated line while something is in flight. Returns the function that clears it. */
export function spinner(label: () => string): () => void {
  if (!isTTY() || !useColor()) return () => {};
  let i = 0;
  const started = Date.now();
  const draw = () => {
    const secs = Math.floor((Date.now() - started) / 1000);
    stdout.write(`\r\x1b[2K${c.blue(FRAMES[i++ % FRAMES.length])} ${c.sky(label())}${c.dim(`… (${secs}s)`)}`);
  };
  stdout.write("\x1b[?25l");
  draw();
  const timer = setInterval(draw, 120);
  return () => {
    clearInterval(timer);
    stdout.write("\r\x1b[2K\x1b[?25h");
  };
}

// ---------------------------------------------------------------- prompts

export class Cancelled extends Error {}
let piped: AsyncIterator<string> | undefined;

/** One line of typed input. Ctrl+C or Ctrl+D rejects with Cancelled. */
export async function ask(prompt: string): Promise<string> {
  if (!stdin.isTTY) {
    stdout.write(prompt);
    piped ??= createInterface({ input: stdin })[Symbol.asyncIterator]();
    const next = await piped.next();
    if (next.done) throw new Cancelled();
    return next.value;
  }
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    return await new Promise<string>((resolve, reject) => {
      rl.on("SIGINT", () => reject(new Cancelled()));
      rl.on("close", () => reject(new Cancelled()));
      rl.question(prompt).then(resolve, reject);
    });
  } finally {
    rl.close();
  }
}

export async function confirm(question: string, fallback = false): Promise<boolean> {
  const a = (await ask(`${question} ${c.dim(fallback ? "[Y/n]" : "[y/N]")} `)).trim().toLowerCase();
  return a === "" ? fallback : a === "y" || a === "yes";
}

/** Reads a secret without showing it. Each typed or pasted character prints a dot. From a pipe, reads one line. */
export async function askSecret(prompt: string): Promise<string> {
  if (!stdin.isTTY) return (await ask("")).trim();
  stdout.write(prompt);
  return new Promise((resolve, reject) => {
    let s = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const done = (fn: () => void) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
      stdout.write("\n");
      fn();
    };
    const onData = (d: string) => {
      for (const ch of d) {
        if (ch === "\r" || ch === "\n") return done(() => resolve(s.trim()));
        if (ch === "\u0003" || ch === "\u0004") return done(() => reject(new Cancelled()));
        if (ch === "\u007f" || ch === "\b") {
          if (s.length) {
            s = s.slice(0, -1);
            stdout.write("\b \b");
          }
        } else if (ch >= " ") {
          s += ch;
          stdout.write(c.dim("•"));
        }
      }
    };
    stdin.on("data", onData);
  });
}

export type Choice<T> = { value: T; label: string; hint?: string };

/**
 * A menu moved with the arrow keys (or j/k, or the item's number) and chosen with Enter.
 * Without a terminal it reads a number from a line of input, or takes the first item.
 */
export async function select<T>(title: string, choices: Choice<T>[], start = 0): Promise<T> {
  if (!choices.length) throw new Error("nothing to choose from");
  const line = (ch: Choice<T>, i: number, on: boolean) =>
    `${on ? c.blue("❯") : " "} ${on ? c.bold(`${i + 1}. ${ch.label}`) : `${i + 1}. ${ch.label}`}${ch.hint ? c.dim(`  ${ch.hint}`) : ""}`;
  out(c.bold(title));
  if (!isTTY()) {
    choices.forEach((ch, i) => out(line(ch, i, false)));
    const n = Number((await ask("Number: ").catch(() => "")).trim());
    return choices[Number.isInteger(n) && n >= 1 && n <= choices.length ? n - 1 : start].value;
  }
  let at = Math.min(start, choices.length - 1);
  const draw = (first: boolean) => {
    if (!first) stdout.write(`\x1b[${choices.length}A`);
    choices.forEach((ch, i) => stdout.write(`\x1b[2K${line(ch, i, i === at)}\n`));
  };
  emitKeypressEvents(stdin);
  stdin.setRawMode(true);
  stdin.resume();
  stdout.write("\x1b[?25l");
  draw(true);
  return new Promise<T>((resolve, reject) => {
    const finish = (fn: () => void) => {
      stdin.removeListener("keypress", onKey);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\x1b[?25h");
      fn();
    };
    const onKey = (s: string | undefined, key: { name?: string; ctrl?: boolean }) => {
      if (key.ctrl && (key.name === "c" || key.name === "d")) return finish(() => reject(new Cancelled()));
      if (key.name === "return") {
        // Fold the menu down to the line that was chosen, so the screen keeps a short record of the setup.
        stdout.write(`\x1b[${choices.length}A\x1b[0J`);
        out(`  ${c.green("✓")} ${choices[at].label}`);
        return finish(() => resolve(choices[at].value));
      }
      if (key.name === "up" || key.name === "k") at = (at + choices.length - 1) % choices.length;
      else if (key.name === "down" || key.name === "j" || key.name === "tab") at = (at + 1) % choices.length;
      else if (s && /^[1-9]$/.test(s) && Number(s) <= choices.length) at = Number(s) - 1;
      else return;
      draw(false);
    };
    stdin.on("keypress", onKey);
  });
}
