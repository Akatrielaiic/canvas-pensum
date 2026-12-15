import assert from "node:assert/strict";
import { test } from "node:test";
import { serializeCanvas } from "../src/canvas.ts";
import { canvasHasTag, canvasTasks, countTasks, toggleInCanvas, toggleInText } from "../src/canvas-tasks.ts";
import { INBOX_ID, syncDesk } from "../src/sync.ts";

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

test("count: open, done and the earliest due or scheduled day of the open tasks", () => {
	const tasks = canvasTasks(canvas(text("a", "- [ ] a 📅 2026-12-10\n- [ ] b ⏳ 2026-12-05\n- [x] c 📅 2026-12-01\n- [ ] d")));
	assert.deepEqual(countTasks(tasks), { open: 3, done: 1, due: "2026-12-05" });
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

test("a canvas with open tasks lands in the Inbox like a note, and is done like one", () => {
	const opts = { cardWidth: 400, cardHeight: 400, gap: 40, columns: 2, inboxLabel: "Inbox", onComplete: "mark" as const, doneColor: "4", newId: () => "st-c" };
	const first = syncDesk({ nodes: [], edges: [] }, [{ path: "Projects/Plan.canvas", open: 2, done: 0 }], opts);
	assert.ok(first.data.nodes.find((n) => n.file === "Projects/Plan.canvas"));
	assert.deepEqual(first.added, ["Projects/Plan.canvas"]);
	assert.ok(first.data.nodes.some((n) => n.id === INBOX_ID));
	const done = syncDesk(first.data, [{ path: "Projects/Plan.canvas", open: 0, done: 2 }], opts);
	assert.deepEqual(done.completed, ["Projects/Plan.canvas"]);
	assert.equal(syncDesk(done.data, [{ path: "Projects/Plan.canvas", open: 0, done: 2 }], opts).changed, false);
});
