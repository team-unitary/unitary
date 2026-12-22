/**
 * Schedules for agent automations. The agent picks one of these from the user's prompt; this file only does the
 * clock arithmetic. Wall-clock times ("09:00") are in the automation's own time zone, daylight saving included.
 */
import { z } from "zod";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const Schedule = z.discriminatedUnion("kind", [
  /** One run at a fixed instant (ISO, UTC). */
  z.object({ kind: z.literal("once"), at: z.string().datetime() }),
  /** Every N minutes, counted from the previous run. */
  z.object({ kind: z.literal("interval"), everyMinutes: z.number().int().min(1).max(60 * 24 * 31) }),
  /** At these times of day; optionally only on some weekdays (0 = Sunday) or days of the month. */
  z.object({
    kind: z.literal("daily"),
    times: z.array(hhmm).min(1).max(24),
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    monthDays: z.array(z.number().int().min(1).max(31)).max(31).optional(),
  }),
]);
export type Schedule = z.infer<typeof Schedule>;

export function validTimeZone(tz: string | undefined): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

type Parts = { y: number; mo: number; d: number; h: number; mi: number; weekday: number };

/** The wall-clock reading of an instant in a time zone. */
export function zonedParts(at: Date, tz: string): Parts {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { y: Number(p.year), mo: Number(p.month), d: Number(p.day), h: Number(p.hour), mi: Number(p.minute), weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday!) };
}

/** The instant at which a time zone's clocks read the given wall time. */
export function fromZoned(y: number, mo: number, d: number, h: number, mi: number, tz: string): Date {
  const want = Date.UTC(y, mo - 1, d, h, mi);
  let guess = want;
  for (let i = 0; i < 3; i++) {
    const p = zonedParts(new Date(guess), tz);
    const diff = want - Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

/** "2026-12-24T09:00" in a time zone -> the instant. Also accepts a full ISO string with an offset. */
export function parseLocal(text: string, tz: string): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(text.trim());
  if (m) return fromZoned(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), tz);
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/** The first run strictly after `after`, or null when the schedule has nothing left. */
export function nextRun(s: Schedule, tz: string, after: Date): Date | null {
  if (s.kind === "once") {
    const at = new Date(s.at);
    return at.getTime() > after.getTime() ? at : null;
  }
  if (s.kind === "interval") return new Date(after.getTime() + s.everyMinutes * 60_000);
  const times = [...s.times].sort();
  const start = zonedParts(after, tz);
  // Walk the calendar day by day from today (in the automation's zone). 400 days covers "the 31st" and leap days.
  for (let i = 0; i < 400; i++) {
    const day = new Date(Date.UTC(start.y, start.mo - 1, start.d + i));
    const [y, mo, d] = [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()];
    if (s.weekdays?.length && !s.weekdays.includes(day.getUTCDay())) continue;
    if (s.monthDays?.length && !s.monthDays.includes(d)) continue;
    for (const t of times) {
      const at = fromZoned(y, mo, d, Number(t.slice(0, 2)), Number(t.slice(3)), tz);
      if (at.getTime() > after.getTime()) return at;
    }
  }
  return null;
}

/** Shortest gap between two runs, in minutes: what the "not more often than" limit is checked against. */
export function minGapMinutes(s: Schedule): number {
  if (s.kind === "once") return Infinity;
  if (s.kind === "interval") return s.everyMinutes;
  const mins = [...new Set(s.times)].map((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))).sort((a, b) => a - b);
  if (mins.length < 2) return 24 * 60;
  let gap = mins[0]! + 24 * 60 - mins.at(-1)!;
  for (let i = 1; i < mins.length; i++) gap = Math.min(gap, mins[i]! - mins[i - 1]!);
  return gap;
}
