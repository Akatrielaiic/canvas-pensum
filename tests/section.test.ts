import assert from "node:assert/strict";
import { test } from "node:test";
import { insertInSection, parseSection, sectionSubpath } from "../src/capture.ts";
import { type SyncOptions, syncDesk } from "../src/sync.ts";

const day = "### [[2026-12-15]]";
const task = "- [ ] send F24";

test("parseSection: a heading, or nothing", () => {
	assert.deepEqual(parseSection("## Tasks"), { level: 2, text: "Tasks" });
	assert.deepEqual(parseSection("  ### Da fare  "), { level: 3, text: "Da fare" });
	assert.equal(parseSection("Tasks"), null);
	assert.equal(parseSection("##"), null);
	assert.equal(parseSection(""), null);
	assert.equal(sectionSubpath({ text: "Tasks" }), "#Tasks");
});

test("no section yet: it goes at the end, general information stays on top", () => {
	const note = "---\nclient: Rossi\n---\n# Rossi Srl\n\nGeneral info\n";
	assert.equal(insertInSection(note, "## Tasks", task, day), "---\nclient: Rossi\n---\n# Rossi Srl\n\nGeneral info\n\n## Tasks\n### [[2026-12-15]]\n- [ ] send F24\n");
	assert.equal(insertInSection("", "## Tasks", task, null), "## Tasks\n- [ ] send F24\n");
});

test("same day: the task joins it, first in its list", () => {
	const note = "# Rossi\n\nInfo\n\n## Tasks\n### [[2026-12-15]]\n- [ ] older\n\n## Notes\nx\n";
	assert.equal(insertInSection(note, "## Tasks", task, day), "# Rossi\n\nInfo\n\n## Tasks\n### [[2026-12-15]]\n- [ ] send F24\n- [ ] older\n\n## Notes\nx\n");
});

test("a new day goes above the older ones", () => {
	const note = "# Rossi\n\n## Tasks\n### [[2026-12-10]]\n- [ ] older\n";
	assert.equal(insertInSection(note, "## Tasks", task, day), "# Rossi\n\n## Tasks\n### [[2026-12-15]]\n- [ ] send F24\n\n### [[2026-12-10]]\n- [ ] older\n");
});

test("without day headings: first in the section; an empty section before another one", () => {
	assert.equal(insertInSection("## Tasks\n- [ ] older\n", "## Tasks", task, null), "## Tasks\n- [ ] send F24\n- [ ] older\n");
	assert.equal(insertInSection("Info\n\n## Tasks\n\n## Notes\nx\n", "## Tasks", task, null), "Info\n\n## Tasks\n- [ ] send F24\n\n## Notes\nx\n");
});

test("a heading inside a code block is not the section", () => {
	const note = "```\n## Tasks\n```\n";
	assert.equal(insertInSection(note, "## Tasks", task, null), "```\n## Tasks\n```\n\n## Tasks\n- [ ] send F24\n");
});

const opts: SyncOptions = { cardWidth: 400, cardHeight: 400, gap: 40, columns: 2, inboxLabel: "Inbox", onComplete: "mark", doneColor: "4" };

test("cards show the task section of the notes that have it, and follow the setting", () => {
	let n = 0;
	const withSection = { ...opts, newId: () => `st-${n++}`, section: { subpath: "#Tasks", has: (p: string) => p === "a.md" } };
	const notes = [
		{ path: "a.md", open: 1, done: 0 },
		{ path: "b.md", open: 1, done: 0 },
		{ path: "c.canvas", open: 1, done: 0 },
	];
	const first = syncDesk({ nodes: [], edges: [] }, notes, withSection);
	const card = (r: typeof first, path: string) => r.data.nodes.find((x) => x.file === path);
	assert.equal(card(first, "a.md")?.subpath, "#Tasks");
	assert.equal(card(first, "b.md")?.subpath, undefined);
	assert.equal(card(first, "c.canvas")?.subpath, undefined);
	assert.equal(syncDesk(first.data, notes, withSection).changed, false, "second run changes nothing");

	const off = syncDesk(first.data, notes, { ...opts });
	assert.equal(card(off, "a.md")?.subpath, undefined, "setting cleared: whole note again");
	assert.equal(syncDesk(off.data, notes, { ...opts }).changed, false);
});

test("a card added by hand keeps the section it shows", () => {
	const data = { nodes: [{ id: "mine", type: "file", file: "a.md", subpath: "#Other", x: 0, y: 0, width: 400, height: 400 }], edges: [] };
	const r = syncDesk(data, [{ path: "a.md", open: 1, done: 0 }], { ...opts, section: { subpath: "#Tasks", has: () => true } });
	assert.equal(r.data.nodes.find((x) => x.id === "mine")?.subpath, "#Other");
});
