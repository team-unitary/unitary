// Compile-time checks that the real @unitary/sdk client fits the kit as it is. `npm run typecheck` is the test.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Unitary } from "@unitary/sdk";
import { createUnitaryTools, type Chat, type UnitaryClient } from "../src/index.ts";

const asClient = (u: Unitary): UnitaryClient => u;
const asKit = (u: Unitary) => createUnitaryTools({ unitary: u });
const asChat = (u: Unitary): Chat => (request) => u.ai.chat(request);

test("the SDK client type fits the kit", () => {
  assert.equal(typeof asClient, "function");
  assert.equal(typeof asKit, "function");
  assert.equal(typeof asChat, "function");
});
