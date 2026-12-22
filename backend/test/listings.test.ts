import assert from "node:assert/strict";
import { test } from "node:test";
import { pickOffers, withinSizeLimit } from "../src/services/listings.ts";

const offer = (gpuName: string, vramGb: number, costUsdPerHour: number, providerRef = gpuName) => ({ providerRef, gpuName, vramGb, region: "x", costUsdPerHour, available: true });

test("cloud providers list small GPUs only: nothing above the memory limit", () => {
  const all = [offer("RTX 4090 24GB", 24, 0.4), offer("RTX A4000 16GB", 16, 0.1), offer("A6000 48GB", 48, 0.5), offer("H100 80GB", 80, 2), offer("2x A6000", 96, 1)];
  for (const p of ["runpod", "shadeform"]) assert.deepEqual(withinSizeLimit(p, all, 24).map((o) => o.gpuName), ["RTX 4090 24GB", "RTX A4000 16GB"]);
  assert.equal(withinSizeLimit("runpod", all, 0).length, 5, "0 switches the limit off");
  assert.equal(withinSizeLimit("mock", all, 24).length, 5, "the test provider is left alone");
  // The limit applies before the cheapest-per-model pick, so a big machine never takes a listing slot.
  assert.deepEqual(pickOffers(withinSizeLimit("runpod", all, 24), 40).map((o) => o.gpuName), ["RTX A4000 16GB", "RTX 4090 24GB"]);
});
