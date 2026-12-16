import assert from "node:assert/strict";
import { test } from "node:test";
import { serializeCanvas } from "../src/canvas.ts";
import { canvasHasTag, canvasTasks, countTasks, doneEdit, doneStamps, stampCanvas, stampText, textTasks, toggleInCanvas, toggleInText } from "../src/canvas-tasks.ts";

const text = (id: string, body: string, x = 0, y = 0) => ({ id, type: "text", text: body, x, y, width: 200, height: 100 });
const canvas = (...nodes: object[]) => serializeCanvas({ nodes: nodes as never, edges: [] });

test("tasks are read from text cards only, top to bottom then left to right", () => {
	const raw = canvas(
		text("b", "- [ ] second", 0, 200),
		{ id: "f", type: "file", file: "note.md", x: 0, y: 0, width: 200, height: 100 },
		text("a", "# Plan\n- [ ] first\n- [x] done one\nplain line", 0, 0),
		text("c", "* [ ] third", 300, 200),
	);
	assert.deepEqual(
		canvasTasks(raw).map((t) => [t.nodeId, t.line, t.text, t.done]),
		[
			["a", 1, "first", false],
			["a", 2, "done one", true],
			["b", 0, "second", false],
			["c", 0, "third", false],
		],
	);
});

test("numbered, nested and quoted tasks count; code blocks and plain brackets don't", () => {
	const raw = canvas(text("a", "1. [ ] one\n  - [/] half\n> - [ ] quoted\n```\n- [ ] in code\n```\n[ ] not a list\n- [-] cancelled"));
	assert.deepEqual(
		canvasTasks(raw).map((t) => [t.text, t.mark, t.done]),
		[
			["one", " ", false],
			["half", "/", false],
			["quoted", " ", false],
			["cancelled", "-", true],
		],
	);
});

test("count: open and done tasks", () => {
	const tasks = canvasTasks(canvas(text("a", "- [ ] a 📅 2026-12-10\n- [ ] b ⏳ 2026-12-05\n- [x] c 📅 2026-12-01\n- [ ] d")));
	assert.deepEqual(countTasks(tasks), { open: 3, done: 1, wake: null, doneAt: null });
});

test("count: a canvas wakes on its earliest start date, only when every open task has one", () => {
	const all = canvasTasks(canvas(text("a", "- [ ] a 🛫 2027-11-10\n- [ ] b 🛫 2027-03-01\n- [x] c")));
	assert.equal(countTasks(all).wake, "2027-03-01");
	const one = canvasTasks(canvas(text("a", "- [ ] a 🛫 2027-11-10\n- [ ] b")));
	assert.equal(countTasks(one).wake, null, "b can be done now");
});

test("a canvas that is not valid JSON has no tasks", () => {
	assert.deepEqual(canvasTasks("{ not json"), []);
	assert.deepEqual(canvasTasks(""), []);
});

test("tag: found in a text card, as a whole tag", () => {
	assert.equal(canvasHasTag(canvas(text("a", "Ideas #todo\n- [ ] x")), "#todo"), true);
	assert.equal(canvasHasTag(canvas(text("b", "#todolist and #todo/sub")), "#todo"), false);
});

test("ticking a task changes only its checkbox, and only if the line is still the same", () => {
	const body = "intro\n- [ ] call **Anna**\n  - [ ] sub";
	const [task] = canvasTasks(canvas(text("a", body)));
	assert.equal(toggleInText(body, task, true), "intro\n- [x] call **Anna**\n  - [ ] sub");
	assert.equal(toggleInText("intro\n- [ ] call Marco\n  - [ ] sub", task, true), null, "edited meanwhile");
	assert.equal(toggleInText("- [ ] call **Anna**", task, true), null, "moved to another line");
	const [done] = canvasTasks(canvas(text("a", "- [x] ok")));
	assert.equal(toggleInText("- [x] ok", done, false), "- [ ] ok");
});

test("ticking in the canvas file keeps everything else", () => {
	const raw = serializeCanvas({ nodes: [text("a", "- [ ] one"), text("b", "- [ ] two", 0, 200)] as never, edges: [], extra: 1 });
	const [, two] = canvasTasks(raw);
	const next = toggleInCanvas(raw, two, true, serializeCanvas);
	assert.ok(next);
	const data = JSON.parse(next);
	assert.equal(data.nodes[0].text, "- [ ] one");
	assert.equal(data.nodes[1].text, "- [x] two");
	assert.equal(data.extra, 1);
	assert.equal(toggleInCanvas(raw, { ...two, nodeId: "gone" }, true, serializeCanvas), null);
});

test("done dates: a task just ticked gets today, one just reopened loses its date", () => {
	const today = "2026-12-16";
	const before = "# Note\n- [ ] call Anna\n- [ ] write ^b1\n- [x] old ✅ 2026-12-01\n- [ ] same\n- [ ] same";
	// Ticked: call Anna, write, one of the two "same"; reopened: old. A line added above shifts them.
	const after = "# Note\nnew line\n- [x] call Anna\n- [X] write ^b1\n- [ ] old ✅ 2026-12-01\n- [x] same\n- [ ] same";
	const stamps = doneStamps(textTasks(before), textTasks(after), today);
	assert.equal(
		stampText(after, stamps),
		"# Note\nnew line\n- [x] call Anna ✅ 2026-12-16\n- [X] write ✅ 2026-12-16 ^b1\n- [ ] old\n- [x] same ✅ 2026-12-16\n- [ ] same",
	);
	const stamped = stampText(after, stamps);
	assert.deepEqual(doneStamps(textTasks(after), textTasks(stamped), today), [], "writing the dates changes nothing more");
	assert.deepEqual(doneStamps([], textTasks("- [x] new and done"), today), [], "a task never seen open is left alone");
	assert.deepEqual(doneStamps(textTasks("- [ ] gone"), textTasks("- [-] gone"), today), [], "cancelled: no date");
	assert.equal(stampText("- [x] edited meanwhile", stamps), "- [x] edited meanwhile");
	const crlf = "- [x] a\r\n- [ ] b";
	assert.equal(stampText(crlf, doneStamps(textTasks("- [ ] a\r\n- [ ] b"), textTasks(crlf), today)), "- [x] a ✅ 2026-12-16\r\n- [ ] b", "Windows line ends kept");
});

test("done dates in a canvas's text cards", () => {
	const raw = canvas(text("a", "- [ ] one\n- [ ] two"));
	const ticked = canvas(text("a", "- [x] one\n- [ ] two"));
	const stamps = doneStamps(canvasTasks(raw), canvasTasks(ticked), "2026-12-16");
	const out = stampCanvas(ticked, stamps, (d) => JSON.stringify(d));
	assert.equal(canvasTasks(out!)[0].text, "one ✅ 2026-12-16");
});

test("done dates in the editor: one line ticked or unticked", () => {
	const today = "2026-12-16";
	const apply = (line: string, e: ReturnType<typeof doneEdit>) => (e ? line.slice(0, e.from) + e.insert + line.slice(e.to) : line);
	const tick = (a: string, b: string) => apply(b, doneEdit(a, b, today));
	assert.equal(tick("- [ ] call Anna", "- [x] call Anna"), "- [x] call Anna ✅ 2026-12-16");
	assert.equal(tick("- [ ] call Anna ^b1", "- [x] call Anna ^b1"), "- [x] call Anna ✅ 2026-12-16 ^b1");
	assert.equal(tick("- [x] call Anna ✅ 2026-12-01", "- [ ] call Anna ✅ 2026-12-01"), "- [ ] call Anna");
	assert.equal(doneEdit("- [ ] a", "- [x] b", today), null, "a different task");
	assert.equal(doneEdit("- [ ] a", "- [-] a", today), null, "cancelled");
	assert.equal(doneEdit("- [ ] a", "- [ ] ab", today), null, "just typing");
	assert.equal(doneEdit("- [x] a ✅ 2026-12-01", "- [X] a ✅ 2026-12-01", today), null);
});

test("count: the latest done date among the ticked tasks", () => {
	const tasks = canvasTasks(canvas(text("a", "- [x] a ✅ 2026-12-01\n- [x] b ✅ 2026-12-10\n- [-] c ✅ 2026-12-20\n- [x] d")));
	assert.equal(countTasks(tasks).doneAt, "2026-12-10", "cancelled tasks don't count");
});
