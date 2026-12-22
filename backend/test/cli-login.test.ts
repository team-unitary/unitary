import assert from "node:assert/strict";
import { test } from "node:test";
import { CLI_LOGIN_TTL_MS, createCliLogins, normalizeCode } from "../src/services/cli-login.ts";

test("browser sign-in: a code is approved once, the key is handed over once, and nothing outlives ten minutes", async () => {
  let t = 1_000_000;
  const revoked: string[] = [];
  const logins = createCliLogins({ now: () => t, revoke: (_w, id) => void revoked.push(id) });
  let made = 0;
  const makeKey = async () => ({ id: `k${++made}`, key: `uni_key${made}` });

  const a = logins.start("unitary-agent")!;
  assert.match(a.code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(a.expiresIn, 600);
  assert.equal(logins.poll(a.pollToken), "pending");
  assert.equal(logins.poll("x".repeat(40)), "gone");
  assert.equal(logins.poll(a.code), "gone", "the code shown on screen is not the secret");
  assert.deepEqual(logins.info(a.code.toLowerCase().replace("-", " ")), { code: a.code, client: "unitary-agent", expiresIn: 600 });
  assert.equal(normalizeCode("abc"), "");

  assert.equal(await logins.approve("ZZZZ-ZZZZ", "0xaa", makeKey), false);
  const both = await Promise.all([logins.approve(a.code, "0xaa", makeKey), logins.approve(a.code, "0xbb", makeKey)]);
  assert.deepEqual(both, [true, false], "two approvals at once make one key");
  assert.equal(made, 1);
  assert.equal(logins.info(a.code), undefined, "an approved code is no longer on offer");
  assert.deepEqual(logins.poll(a.pollToken), { apiKey: "uni_key1", wallet: "0xaa" });
  assert.equal(logins.poll(a.pollToken), "gone", "handed over once");
  assert.equal(logins.size, 0);

  // A failed key creation leaves the code usable.
  const b = logins.start("unitary-agent")!;
  await assert.rejects(logins.approve(b.code, "0xaa", async () => Promise.reject(new Error("too many keys"))), /too many keys/);
  assert.equal(await logins.approve(b.code, "0xaa", makeKey), true);
  // Approved but never collected: gone after ten minutes, and its key is revoked.
  t += CLI_LOGIN_TTL_MS + 1;
  assert.equal(logins.poll(b.pollToken), "gone");
  logins.sweep();
  assert.deepEqual(revoked, ["k2"]);

  const c = logins.start("unitary-agent")!;
  t += CLI_LOGIN_TTL_MS + 1;
  assert.equal(await logins.approve(c.code, "0xaa", makeKey), false, "an expired code cannot be approved");
  assert.equal(made, 2);
});
