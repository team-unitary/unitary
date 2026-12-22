// Saved conversations, so `unitary-agent --resume` picks up where the last session stopped.
// They live in ~/.unitary/sessions, readable by the owner only: a conversation can hold a machine's login link.
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Message } from "@unitary/agent-kit";
import { home } from "./store.ts";
import type { Usage } from "./usage.ts";

export type SavedSession = {
  id: string;
  /** When it was last written, in ms. */
  at: number;
  api: string;
  agent: string;
  model: string;
  budgetUsd: number;
  /** The first thing the user said, to recognise it in a list. */
  title: string;
  /** The conversation without its first (system) message: that one is rebuilt on resume. */
  messages: Message[];
  /** Jobs that session started. */
  started: string[];
  usage: Usage;
};

const KEEP = 20;
const dir = () => join(home(), "sessions");
const file = (id: string) => join(dir(), `${id}.json`);
const validId = (id: string) => /^[0-9a-z-]{6,40}$/.test(id);

export const newSessionId = (now = Date.now()) => `${new Date(now).toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")}-${Math.random().toString(36).slice(2, 6)}`;

export function titleOf(messages: Message[]): string {
  const first = messages.find((m) => m.role === "user" && typeof m.content === "string");
  const text = String(first?.content ?? "").replace(/\s+/g, " ").trim();
  return text.length > 70 ? `${text.slice(0, 69)}…` : text;
}

/** Writes the session, and drops the oldest ones beyond the last 20. Nothing is written for an empty conversation. */
export function saveHistory(s: SavedSession) {
  if (!validId(s.id) || !s.messages.some((m) => m.role === "user")) return;
  mkdirSync(dir(), { recursive: true, mode: 0o700 });
  writeFileSync(file(s.id), JSON.stringify(s) + "\n", { mode: 0o600 });
  chmodSync(file(s.id), 0o600);
  for (const old of listHistory().slice(KEEP)) rmSync(file(old.id), { force: true });
}

/** Saved sessions, newest first. A file that cannot be read is skipped. */
export function listHistory(): SavedSession[] {
  if (!existsSync(dir())) return [];
  const all: SavedSession[] = [];
  for (const name of readdirSync(dir())) {
    if (!name.endsWith(".json")) continue;
    try {
      const s = JSON.parse(readFileSync(join(dir(), name), "utf8")) as SavedSession;
      if (validId(s.id) && Array.isArray(s.messages)) all.push(s);
    } catch {
      // a half-written or foreign file: not ours to fix
    }
  }
  return all.sort((a, b) => b.at - a.at);
}

export function ago(at: number, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - at) / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h ago`;
  return `${Math.round(min / 1440)} days ago`;
}
