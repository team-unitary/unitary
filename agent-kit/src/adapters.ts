// The same tools in the shape each model API expects, and helpers that run the calls a model asks for.
import type { Kit, Tool } from "./tools.ts";

/** Tools for OpenAI-style chat completions (also OpenRouter, Groq, vLLM, Ollama and Unitary's own AI models). */
export function toOpenAI(kit: Kit | Tool[]) {
  return list(kit).map((t) => ({ type: "function" as const, function: { name: t.name, description: t.description, parameters: t.parameters } }));
}

/** Tools for the OpenAI Responses API. */
export function toOpenAIResponses(kit: Kit | Tool[]) {
  return list(kit).map((t) => ({ type: "function" as const, name: t.name, description: t.description, parameters: t.parameters }));
}

/** Tools for the Anthropic Messages API. */
export function toAnthropic(kit: Kit | Tool[]) {
  return list(kit).map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
}

/**
 * Tools for the Vercel AI SDK. Pass the SDK's own `tool` and `jsonSchema` so this package needs no dependency on it:
 *   import { tool, jsonSchema } from "ai";
 *   const tools = toAiSdk(kit, { tool, jsonSchema });
 */
export function toAiSdk<T>(kit: Kit, ai: { tool: (def: never) => T; jsonSchema: (schema: never) => unknown }): Record<string, T> {
  return Object.fromEntries(
    kit.tools.map((t) => [
      t.name,
      // AI SDK 5 reads `inputSchema`, AI SDK 4 reads `parameters`; giving both keeps one helper working on either.
      ai.tool({
        description: t.description,
        inputSchema: ai.jsonSchema(t.parameters as never),
        parameters: ai.jsonSchema(t.parameters as never),
        execute: (args: Record<string, unknown>) => kit.call(t.name, args),
      } as never),
    ]),
  );
}

export type OpenAIToolCall = { id: string; type?: string; function: { name: string; arguments: string } };
export type AnthropicBlock = { type: string; id?: string; name?: string; input?: unknown };

/** Runs the tool calls of an OpenAI-style assistant message and returns the `tool` messages to send back. */
export async function runOpenAIToolCalls(kit: Kit, toolCalls: OpenAIToolCall[] | undefined | null) {
  return Promise.all(
    (toolCalls ?? []).map(async (c) => ({ role: "tool" as const, tool_call_id: c.id, content: JSON.stringify(await kit.call(c.function.name, c.function.arguments)) })),
  );
}

/** Runs the `tool_use` blocks of an Anthropic response and returns the `tool_result` blocks for the next user message. */
export async function runAnthropicToolUses(kit: Kit, content: AnthropicBlock[]) {
  return Promise.all(
    content
      .filter((b) => b.type === "tool_use")
      .map(async (b) => {
        const result = (await kit.call(b.name ?? "", (b.input ?? {}) as Record<string, unknown>)) as { error?: string } | unknown;
        const failed = typeof result === "object" && result !== null && "error" in result;
        return { type: "tool_result" as const, tool_use_id: b.id ?? "", content: JSON.stringify(result), ...(failed ? { is_error: true } : {}) };
      }),
  );
}

const list = (kit: Kit | Tool[]) => (Array.isArray(kit) ? kit : kit.tools);
