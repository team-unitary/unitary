/**
 * @unitary/agent-kit: give an AI agent GPUs.
 *
 *   const kit = createUnitaryTools({ unitary, maxSpendCC: 500 });      // unitary: a signed-in @unitary/sdk client
 *   const tools = toOpenAI(kit);                                       // or toAnthropic(kit), toAiSdk(kit, { tool, jsonSchema })
 *   const toolMessages = await runOpenAIToolCalls(kit, message.tool_calls);
 *
 * Or let the built-in loop drive it:
 *   const result = await runAgent({ kit, chat: (r) => unitary.ai.chat(r), model, prompt: "Rent the cheapest 24GB GPU for 30 minutes" });
 */
export { createUnitaryTools, filterListings, ToolError, DEFAULT_API, USD_PER_CC } from "./tools.ts";
export type { Kit, KitOptions, Tool, SpendRequest, UnitaryClient, Listing, Template, JobView, JsonSchema } from "./tools.ts";
export { toOpenAI, toOpenAIResponses, toAnthropic, toAiSdk, runOpenAIToolCalls, runAnthropicToolUses } from "./adapters.ts";
export type { OpenAIToolCall, AnthropicBlock } from "./adapters.ts";
export { runAgent, DEFAULT_SYSTEM } from "./agent.ts";
export type { Chat, Message, AgentStep, AgentResult } from "./agent.ts";
