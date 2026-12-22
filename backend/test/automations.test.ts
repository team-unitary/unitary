import { test } from "node:test";
import assert from "node:assert/strict";
import { Schedule, fromZoned, minGapMinutes, nextRun, parseLocal, validTimeZone, zonedParts } from "../src/services/schedule.ts";
import { isPublicAddress, pageText, safeGet, SafeHttpError } from "../src/services/safe-http.ts";
import { AutomationError, isQuiet, readPlan } from "../src/services/automations.ts";

const iso = (d: Date | null) => d?.toISOString() ?? null;

test("wall-clock times follow the automation's time zone, daylight saving included", () => {
  assert.equal(iso(fromZoned(2026, 12, 24, 9, 0, "Asia/Kolkata")), "2026-12-24T03:30:00.000Z");
  assert.equal(iso(fromZoned(2026, 7, 1, 9, 0, "America/New_York")), "2026-07-01T13:00:00.000Z"); // EDT
  assert.equal(iso(fromZoned(2026, 1, 15, 9, 0, "America/New_York")), "2026-01-15T14:00:00.000Z"); // EST
  assert.deepEqual(zonedParts(new Date("2026-12-23T20:00:00Z"), "Asia/Kolkata"), { y: 2026, mo: 12, d: 24, h: 1, mi: 30, weekday: 4 });
  assert.equal(iso(parseLocal("2026-12-24T09:00", "Asia/Kolkata")!), "2026-12-24T03:30:00.000Z");
  assert.equal(validTimeZone("Not/AZone"), "UTC");
  assert.equal(validTimeZone("Asia/Dhaka"), "Asia/Dhaka");
});

test("next run: once, interval, daily, weekdays, days of the month", () => {
  const now = new Date("2026-12-22T10:00:00Z"); // a Tuesday; 15:30 in Kolkata
  assert.equal(iso(nextRun({ kind: "once", at: "2026-12-22T11:00:00.000Z" }, "UTC", now)), "2026-12-22T11:00:00.000Z");
  assert.equal(nextRun({ kind: "once", at: "2026-12-22T09:00:00.000Z" }, "UTC", now), null);
  assert.equal(iso(nextRun({ kind: "interval", everyMinutes: 90 }, "UTC", now)), "2026-12-22T11:30:00.000Z");
  // 09:00 has passed today in Kolkata, 18:00 has not
  assert.equal(iso(nextRun({ kind: "daily", times: ["18:00", "09:00"] }, "Asia/Kolkata", now)), "2026-12-22T12:30:00.000Z");
  assert.equal(iso(nextRun({ kind: "daily", times: ["09:00"] }, "Asia/Kolkata", now)), "2026-12-23T03:30:00.000Z");
  // Mondays only -> 28 Dec
  assert.equal(iso(nextRun({ kind: "daily", times: ["09:00"], weekdays: [1] }, "UTC", now)), "2026-12-28T09:00:00.000Z");
  // the 1st of the month -> 1 Jan; the 31st skips months without one
  assert.equal(iso(nextRun({ kind: "daily", times: ["08:00"], monthDays: [1] }, "UTC", now)), "2027-01-01T08:00:00.000Z");
  assert.equal(iso(nextRun({ kind: "daily", times: ["08:00"], monthDays: [31] }, "UTC", new Date("2027-01-31T09:00:00Z"))), "2027-03-31T08:00:00.000Z");
  // exactly on the slot counts as passed: a run is never started twice for one slot
  assert.equal(iso(nextRun({ kind: "daily", times: ["10:00"] }, "UTC", now)), "2026-12-23T10:00:00.000Z");
  assert.equal(minGapMinutes({ kind: "daily", times: ["09:00", "09:10", "23:55"] }), 10);
  assert.equal(minGapMinutes({ kind: "daily", times: ["23:55", "00:00"] }), 5);
  assert.equal(minGapMinutes({ kind: "daily", times: ["09:00"] }), 1440);
  assert.equal(Schedule.safeParse({ kind: "daily", times: ["25:00"] }).success, false);
});

test("the agent's web access stays on the public internet", async () => {
  for (const a of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::a00:1"]) {
    assert.equal(isPublicAddress(a), false, a);
  }
  for (const a of ["1.1.1.1", "93.184.216.34", "2606:4700:4700::1111", "::ffff:1.1.1.1"]) assert.equal(isPublicAddress(a), true, a);
  for (const url of ["http://127.0.0.1:8787/health", "http://localhost/", "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "file:///etc/passwd", "https://example.com:8443/", "https://user:pw@example.com/", "ftp://example.com/", "nonsense"]) {
    await assert.rejects(safeGet(url), SafeHttpError, url);
  }
});

test("pages are reduced to their text", () => {
  const html = `<!doctype html><html><head><title>T</title><style>p{color:red}</style><script>alert("x")</script></head><body><h1>GPU&nbsp;prices</h1><p>RTX 4090 &amp; A100 &#8212; $0.40</p><!-- hidden --></body></html>`;
  assert.equal(pageText(html, "text/html", 1000), "T\nGPU prices\nRTX 4090 & A100 — $0.40");
  assert.equal(pageText('{"a":1}', "application/json", 1000), '{"a":1}');
  assert.match(pageText("x".repeat(50), "text/plain", 10), /^x{10}\n\[cut/);
});

test("a plan from the model is checked before it becomes an automation", () => {
  const o = { prompt: "every day 9am post GPU prices to https://discord.com/api/webhooks/1/abc", tz: "Asia/Kolkata", now: new Date("2026-12-22T10:00:00Z"), minInterval: 15 };
  const plan = (x: unknown) => readPlan(typeof x === "string" ? x : JSON.stringify(x), o);
  const base = { ok: true, name: "GPU prices", summary: "Posts prices every morning", task: "Read gpu_prices and list the five cheapest." };

  const daily = plan("```json\n" + JSON.stringify({ ...base, schedule: { kind: "daily", times: ["9:00"], weekdays: null }, stopMachines: null, webhook: "https://discord.com/api/webhooks/1/abc" }) + "\n```");
  assert.deepEqual(daily.schedule, { kind: "daily", times: ["09:00"] });
  assert.equal(daily.firstRun.toISOString(), "2026-12-23T03:30:00.000Z");
  assert.equal(daily.webhook, "https://discord.com/api/webhooks/1/abc");
  assert.equal(daily.stopMachines, false);

  // a webhook the user never typed is dropped, so results cannot be sent somewhere the model made up
  assert.equal(plan({ ...base, schedule: { kind: "now" }, webhook: "https://evil.example/hook" }).webhook, undefined);
  assert.equal(plan({ ...base, schedule: { kind: "now" } }).firstRun.toISOString(), o.now.toISOString());
  // "today at 9" asked after 9 runs now, a future time waits
  assert.equal(plan({ ...base, schedule: { kind: "once", at: "2026-12-22T09:00" } }).firstRun.toISOString(), o.now.toISOString());
  assert.equal(plan({ ...base, schedule: { kind: "once", at: "2026-12-25T07:15" } }).firstRun.toISOString(), "2026-12-25T01:45:00.000Z");
  // an interval starts right away
  assert.equal(plan({ ...base, schedule: { kind: "interval", everyMinutes: 60 }, stopMachines: true }).stopMachines, true);

  const status = (x: unknown) => {
    try {
      plan(x);
    } catch (e) {
      assert.ok(e instanceof AutomationError);
      return [e.status, e.message] as const;
    }
    return [200, ""] as const;
  };
  assert.equal(status({ ...base, schedule: { kind: "interval", everyMinutes: 5 } })[0], 422);
  assert.equal(status({ ...base, schedule: { kind: "daily", times: ["09:00", "09:05"] } })[0], 422);
  assert.deepEqual(status({ ok: false, reason: "The agent cannot send email." }), [422, "The agent cannot send email."]);
  assert.equal(status("sure! here you go")[0], 502);
  assert.equal(status({ ...base, schedule: { kind: "cron", expr: "* * * * *" } })[0], 502);
  assert.equal(status({ ...base, schedule: { kind: "daily", times: ["soon"] } })[0], 502);
});

test("a run with nothing to tell stays quiet, whatever bare marker the model used", () => {
  for (const x of ["NOTHING_TO_REPORT", "`NOTHING_TO_REPORT`", "NOTHING_TO_REPORT.", "NO_ALERT", "no alert", "No changes.", "NO_UPDATE", "Nothing"]) assert.equal(isQuiet(x), true, x);
  for (const x of ["No alert: H100 is at 300 CC/hour", "Nothing was stopped. Balance: 9,350 CC", "NOTHING_TO_REPORT but the page was down", "No machines are running."]) assert.equal(isQuiet(x), false, x);
});
