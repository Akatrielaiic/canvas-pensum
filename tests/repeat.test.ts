import assert from "node:assert/strict";
import { test } from "node:test";
import { doneStamps, postponeTasks, stampText, textTasks } from "../src/canvas-tasks.ts";
import { nextDay, nextTask, parseRepeat, repeatOf, withRepeat } from "../src/repeat.ts";

const today = "2026-12-22"; // a Tuesday

test("repeat: how often, as typed, written as Tasks does", () => {
	const cases: [string, string | null][] = [
		["every month", "every month"],
		["ogni mese", "every month"],
		["3 mesi", "every 3 months"],
		["every 2 weeks", "every 2 weeks"],
		["ogni lunedì", "every week on Monday"],
		["every week on Friday", "every week on Friday"],
		["ogni mese il 16", "every month on the 16th"],
		["every month on the 21st", "every month on the 21st"],
		["every month on the last", "every month on the last"],
		["ogni anno", "every year"],
		["every weekday", "every weekday"],
		["every month when done", "every month when done"],
		["every month on the 40th", null],
		["every 0 days", null],
		["sometimes", null],
		["", null],
	];
	for (const [typed, rule] of cases) {
		assert.equal(parseRepeat(typed), rule, typed);
		if (rule) assert.equal(parseRepeat(rule), rule, "reads what it writes");
	}
});

test("repeat: the next day is after the task's date and after today", () => {
	const cases: [string, string | null, string][] = [
		["every month", "2026-12-16", "2027-01-16"],
		["every month", "2026-09-16", "2027-01-16"], // late: no trail of past days
		["every month", "2027-01-10", "2027-02-10"], // done early
		["every month", "2027-01-31", "2027-02-28"],
		["every month on the last", "2027-01-31", "2027-02-28"],
		["every month on the 24th", null, "2026-12-24"],
		["every week on Monday", "2026-12-21", "2026-12-28"],
		["every 2 weeks", "2026-12-21", "2027-01-04"],
		["every weekday", "2026-12-25", "2026-12-28"],
		["every 3 days when done", "2026-12-01", "2026-12-25"],
		["every year", "2026-11-01", "2027-11-01"],
	];
	for (const [rule, from, next] of cases) assert.equal(nextDay(rule, from, today), next, `${rule} from ${from}`);
});

test("repeat: the next task is the same one, open, on its new day", () => {
	assert.equal(nextTask("- [x] pay VAT 🔁 every month 🛫 2026-12-16 ✅ 2026-12-22 ^b1", today), "- [ ] pay VAT 🔁 every month 🛫 2027-01-16");
	assert.equal(nextTask("- [ ] pay 🔁 every month 🛫 2026-12-10 📅 2026-12-16", today), "- [ ] pay 🔁 every month 📅 2027-01-16 🛫 2027-01-10");
	assert.equal(nextTask("- [ ] once 🛫 2026-12-16", today), null);
	assert.equal(nextTask("- [ ] odd 🔁 now and then", today), null);
});

test("repeat: set, changed and taken off a line", () => {
	assert.equal(withRepeat("- [ ] a 🛫 2027-01-10 ^b", "every month"), "- [ ] a 🔁 every month 🛫 2027-01-10 ^b");
	assert.equal(withRepeat("- [ ] a 🔁 every week 🛫 2027-01-10", "every month"), "- [ ] a 🔁 every month 🛫 2027-01-10");
	assert.equal(withRepeat("- [ ] a 🔁 every week 🛫 2027-01-10", null), "- [ ] a 🛫 2027-01-10");
	assert.equal(withRepeat("- [ ] a 🔁 every week", null), "- [ ] a");
	assert.equal(repeatOf("- [ ] a 🔁 every 2 weeks 🛫 2027-01-10"), "every 2 weeks");
});

test("repeat: ticked in a file, the next task is written above it, once", () => {
	const before = "- [ ] pay 🔁 every month 🛫 2026-12-16\n- [ ] other";
	const after = "- [x] pay 🔁 every month 🛫 2026-12-16\n- [x] other";
	const stamps = doneStamps(textTasks(before), textTasks(after), today);
	const out = stampText(after, stamps);
	assert.equal(out, "- [ ] pay 🔁 every month 🛫 2027-01-16\n- [x] pay 🔁 every month 🛫 2026-12-16 ✅ 2026-12-22\n- [x] other ✅ 2026-12-22");
	assert.equal(stampText(out, stamps), out, "written twice: nothing more");
	assert.deepEqual(doneStamps(textTasks(after), textTasks(out), today), []);
	// Reopened and ticked again: the next one is there already.
	const again = out.replace(/ ✅ 2026-12-22\n/, "\n");
	const redo = doneStamps(textTasks(again.replace("[x] pay", "[ ] pay")), textTasks(again), today);
	assert.equal(stampText(again, redo), out);
});

test("postpone: every open task waits at least until that day", () => {
	assert.equal(
		postponeTasks("# N\n- [ ] a\n- [x] b\n- [ ] c 🛫 2027-01-01\n- [ ] d 🛫 2027-09-01\n```\n- [ ] code\n```", "2027-02-01"),
		"# N\n- [ ] a 🛫 2027-02-01\n- [x] b\n- [ ] c 🛫 2027-02-01\n- [ ] d 🛫 2027-09-01\n```\n- [ ] code\n```",
	);
});
