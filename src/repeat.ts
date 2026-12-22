// Pure: repeating tasks, in the Tasks plugin's format: "🔁 every month 🛫 2027-01-10".
//
// A useful part of what Tasks understands: every (N) days / weeks / months / years, every weekday,
// every week on Monday, every month on the 15th / on the last, each with "when done" or not.
// A rule we can't read is left alone: the task just doesn't repeat.

import { startOf, withStart } from "./capture.ts";

type Unit = "day" | "week" | "month" | "year" | "weekday";
interface Rule {
	every: number;
	unit: Unit;
	/** Day of the week (1 Monday … 7 Sunday), or of the month (32 = the last). */
	on?: number;
	/** Counted from the day it was done, not from its date. */
	whenDone: boolean;
}

const REPEAT = /\s*🔁️?\s*([a-z0-9 ]+)/iu;
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const GIORNI = ["luned", "marted", "mercoled", "gioved", "venerd", "sabat", "domenic"];
const UNITS: [RegExp, Unit][] = [
	[/^(weekdays?|(giorn[oi] )?ferial[ei]|giorn[oi] lavorativ[oi])$/, "weekday"],
	[/^(days?|giorn[oi])$/, "day"],
	[/^(weeks?|settiman[ae])$/, "week"],
	[/^(months?|mes[ei])$/, "month"],
	[/^(years?|ann[oi])$/, "year"],
];

const weekday = (text: string) => {
	const i = DAYS.findIndex((d) => d.toLowerCase() === text);
	return (i < 0 ? GIORNI.findIndex((g) => text.startsWith(g)) : i) + 1;
};
const ordinal = (n: number) => n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th");

function read(input: string): Rule | null {
	let text = input.trim().toLowerCase().replace(/\s+/g, " ");
	const whenDone = / when done$/.test(text);
	text = text.replace(/ when done$/, "").replace(/^(every|ogni) /, "");
	if (weekday(text)) return { every: 1, unit: "week", on: weekday(text), whenDone };
	const m = text.match(/^(?:(\d{1,3}) )?(.+?)(?: (?:on(?: the)?|il|l'|di) ?(.+))?$/);
	const unit = m && UNITS.find(([re]) => re.test(m[2]))?.[1];
	if (!m || !unit) return null;
	const rule: Rule = { every: m[1] ? +m[1] : 1, unit, whenDone };
	if (!rule.every || (unit === "weekday" && rule.every > 1)) return null;
	if (m[3]) {
		const day = m[3].match(/^(\d{1,2})(?:st|nd|rd|th)?$/);
		if (unit === "week") rule.on = weekday(m[3]);
		else if (unit === "month") rule.on = /^(last( day)?|ultimo( giorno)?)$/.test(m[3]) ? 32 : day && +day[1] <= 31 ? +day[1] : 0;
		if (!rule.on) return null;
	}
	return rule;
}

/** How often, as typed ("every month", "3 months", "ogni lunedì", "mese il 15"), as Tasks writes it. Null if it can't be read. */
export function parseRepeat(input: string): string | null {
	const r = read(input);
	if (!r) return null;
	const on = !r.on ? "" : r.unit === "week" ? ` on ${DAYS[r.on - 1]}` : r.on === 32 ? " on the last" : ` on the ${ordinal(r.on)}`;
	return `every ${r.every > 1 ? `${r.every} ${r.unit}s` : r.unit}${on}${r.whenDone ? " when done" : ""}`;
}

/** The rule written on a task line, or null. */
export const repeatOf = (line: string) => REPEAT.exec(line)?.[1].trim() ?? null;

/** A task line with its rule set, or taken away when null. It goes before the dates we write (🛫) and a block id. */
export function withRepeat(line: string, rule: string | null): string {
	const start = startOf(line);
	const bare = withStart(line.replace(REPEAT, (all) => (/\s$/.test(all) ? " " : "")), null).replace(/\s+$/, "");
	const id = bare.match(/\s+\^[\w-]+$/)?.[0] ?? "";
	const out = bare.slice(0, bare.length - id.length) + (rule ? ` 🔁 ${rule}` : "") + id;
	return start ? withStart(out, start) : out;
}

const DAY = 86400000;
const parse = (day: string) => Date.parse(day + "T00:00:00Z");
const format = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * The day a repeating task comes back: the first one after both its date (`from`, if any) and
 * today, so one done late doesn't leave a trail of days already past. A month too short for the
 * day takes its last.
 */
export function nextDay(rule: string, from: string | null, today: string): string | null {
	const r = read(rule);
	if (!r) return null;
	const base = parse(r.whenDone || !from ? today : from);
	const floor = r.whenDone || !from || from < today ? parse(today) : parse(from);
	if (Number.isNaN(base) || Number.isNaN(floor)) return null;
	const d = new Date(base);
	const inWeek = (d.getUTCDay() + 6) % 7; // 0 Monday
	for (let k = 0; k < 40000; k++) {
		let day: number;
		if (r.unit === "day" || r.unit === "weekday") day = base + k * r.every * DAY;
		else if (r.unit === "week") day = base + (k * r.every * 7 + (r.on ? r.on - 1 - inWeek : 0)) * DAY;
		else {
			const month = d.getUTCMonth() + k * r.every * (r.unit === "year" ? 12 : 1);
			const last = new Date(Date.UTC(d.getUTCFullYear(), month + 1, 0)).getUTCDate();
			day = Date.UTC(d.getUTCFullYear(), month, Math.min(r.on ?? d.getUTCDate(), last));
		}
		if (day <= floor) continue;
		if (r.unit === "weekday" && [0, 6].includes(new Date(day).getUTCDay())) continue;
		return format(day);
	}
	return null;
}

/**
 * The task that follows a repeating one just ticked: the same, open, starting (🛫) on its next
 * day; its other dates (⏳ 📅) move by as much. Null when it doesn't repeat.
 */
export function nextTask(line: string, today: string): string | null {
	const rule = repeatOf(line);
	if (!rule) return null;
	const dateOf = (emoji: string) => line.match(new RegExp(`${emoji}\\uFE0F?\\s*(\\d{4}-\\d{2}-\\d{2})`, "u"))?.[1] ?? null;
	const from = startOf(line) ?? dateOf("⏳") ?? dateOf("📅");
	const next = nextDay(rule, from, today);
	if (!next) return null;
	const shift = from ? parse(next) - parse(from) : 0;
	const open = line
		.replace(/\s*✅️?\s*\d{4}-\d{2}-\d{2}/u, "")
		.replace(/\s+\^[\w-]+\s*$/, "") // a block id names one line only
		.replace(/^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)./, "$1 ")
		.replace(/((?:⏳|📅)️?\s*)(\d{4}-\d{2}-\d{2})/gu, (all, mark: string, day: string) => (Number.isNaN(parse(day)) ? all : mark + format(parse(day) + shift)));
	return withStart(open, next);
}
