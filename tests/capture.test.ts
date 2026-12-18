import assert from "node:assert/strict";
import { test } from "node:test";
import { insertAtTop, insertInSection, insertUnderHeading, notePath, parseSection, parseWhen, reminderLine, sectionSubpath, sentLines, startOf, tasksInSection, withStart } from "../src/capture.ts";

const task = "- [ ] call back";

test("insertAtTop: empty note, plain note, note that starts with tasks", () => {
	assert.equal(insertAtTop("", task), "- [ ] call back\n");
	assert.equal(insertAtTop("Some text\n", task), "- [ ] call back\nSome text\n");
	assert.equal(insertAtTop("- [ ] old\n- [x] done\n", task), "- [ ] call back\n- [ ] old\n- [x] done\n");
});

test("insertAtTop: goes below the properties and the title", () => {
	assert.equal(insertAtTop("---\ntags: [client]\n---\nBody\n", task), "---\ntags: [client]\n---\n- [ ] call back\nBody\n");
	assert.equal(insertAtTop("---\na: 1\n---", task), "---\na: 1\n---\n- [ ] call back\n");
	assert.equal(insertAtTop("# Acme\n\n- [ ] old\n", task), "# Acme\n\n- [ ] call back\n- [ ] old\n");
	assert.equal(insertAtTop("# Acme", task), "# Acme\n- [ ] call back\n");
	assert.equal(
		insertAtTop("---\na: 1\n---\n\n# Acme\n\nNotes\n\n## Later\n", task),
		"---\na: 1\n---\n\n# Acme\n\n- [ ] call back\nNotes\n\n## Later\n",
	);
	// A second-level heading is not the title: the task goes above it.
	assert.equal(insertAtTop("## Section\ntext\n", task), "- [ ] call back\n## Section\ntext\n");
	// A horizontal rule further down is not frontmatter.
	assert.equal(insertAtTop("Intro\n---\nmore\n", task), "- [ ] call back\nIntro\n---\nmore\n");
});

test("insertUnderHeading: day heading, then the task, at the top", () => {
	const day = "### [[2026-11-16]]";
	assert.equal(insertUnderHeading("", day, task), "### [[2026-11-16]]\n- [ ] call back\n");
	assert.equal(
		insertUnderHeading("### [[2026-11-10]]\n- [ ] old\n", day, task),
		"### [[2026-11-16]]\n- [ ] call back\n\n### [[2026-11-10]]\n- [ ] old\n",
	);
	assert.equal(
		insertUnderHeading("---\na: 1\n---\n# Acme\n\nNotes\n", day, task),
		"---\na: 1\n---\n# Acme\n\n### [[2026-11-16]]\n- [ ] call back\n\nNotes\n",
	);
});

test("insertUnderHeading: a second task on the same day joins the heading, newest first", () => {
	const day = "### [[2026-11-16]]";
	const once = insertUnderHeading("# Acme\n\n### [[2026-11-10]]\n- [ ] old\n", day, "- [ ] first");
	const twice = insertUnderHeading(once, day, "- [ ] second");
	assert.equal(twice, "# Acme\n\n### [[2026-11-16]]\n- [ ] second\n- [ ] first\n\n### [[2026-11-10]]\n- [ ] old\n");
});

test("notePath cleans a typed name and honours folders", () => {
	assert.equal(notePath("Acme", ""), "Acme.md");
	assert.equal(notePath("Acme", "Clients/"), "Clients/Acme.md");
	assert.equal(notePath("Clients/Acme.md", "Inbox"), "Clients/Acme.md");
	assert.equal(notePath(' Ac:me? [x] ', ""), "Acme x.md");
	assert.equal(notePath("///", ""), "");
});

// The task section ("## Tasks").
const day = "### [[2026-12-15]]";
const sectionTask = "- [ ] send F24";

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
	assert.equal(insertInSection(note, "## Tasks", sectionTask, day), "---\nclient: Rossi\n---\n# Rossi Srl\n\nGeneral info\n\n## Tasks\n### [[2026-12-15]]\n- [ ] send F24\n");
	assert.equal(insertInSection("", "## Tasks", sectionTask, null), "## Tasks\n- [ ] send F24\n");
});

test("same day: the task joins it, first in its list", () => {
	const note = "# Rossi\n\nInfo\n\n## Tasks\n### [[2026-12-15]]\n- [ ] older\n\n## Notes\nx\n";
	assert.equal(insertInSection(note, "## Tasks", sectionTask, day), "# Rossi\n\nInfo\n\n## Tasks\n### [[2026-12-15]]\n- [ ] send F24\n- [ ] older\n\n## Notes\nx\n");
});

test("a new day goes above the older ones", () => {
	const note = "# Rossi\n\n## Tasks\n### [[2026-12-10]]\n- [ ] older\n";
	assert.equal(insertInSection(note, "## Tasks", sectionTask, day), "# Rossi\n\n## Tasks\n### [[2026-12-15]]\n- [ ] send F24\n\n### [[2026-12-10]]\n- [ ] older\n");
});

test("without day headings: first in the section; an empty section before another one", () => {
	assert.equal(insertInSection("## Tasks\n- [ ] older\n", "## Tasks", sectionTask, null), "## Tasks\n- [ ] send F24\n- [ ] older\n");
	assert.equal(insertInSection("Info\n\n## Tasks\n\n## Notes\nx\n", "## Tasks", sectionTask, null), "Info\n\n## Tasks\n- [ ] send F24\n\n## Notes\nx\n");
});

test("a heading inside a code block is not the section", () => {
	const note = "```\n## Tasks\n```\n";
	assert.equal(insertInSection(note, "## Tasks", sectionTask, null), "```\n## Tasks\n```\n\n## Tasks\n- [ ] send F24\n");
});

test("reminders: when they come back, as typed", () => {
	const today = "2026-12-16";
	const cases: [string, string | null][] = [
		["2027-11-10", "2027-11-10"],
		["+3d", "2026-12-19"],
		["+3g", "2026-12-19"],
		["+2w", "2026-12-30"],
		["+1m", "2027-01-16"],
		["novembre", "2027-11-01"],
		["10 nov", "2027-11-10"],
		["Nov 10", "2027-11-10"],
		["17 dic", "2026-12-17"],
		["dicembre", "2027-12-01"], // the 1st of this month is past
		["dicembre 2027", "2027-12-01"],
		["2027-02-31", null],
		["31 nov", null],
		["2026-12-16", null], // today is not later
		["+0d", null],
		["domani", null],
	];
	for (const [typed, day] of cases) assert.equal(parseWhen(typed, today), day, typed);
	assert.equal(parseWhen("+1m", "2027-01-31"), "2027-02-28", "the end of a shorter month");
	assert.equal(reminderLine(" call Anna ", "2027-11-10"), "- [ ] call Anna 🛫 2027-11-10");
});

test("reminders: a start date set on, changed on, or taken off one line", () => {
	assert.equal(withStart("- [ ] call Anna", "2027-11-10"), "- [ ] call Anna 🛫 2027-11-10");
	assert.equal(withStart("- [ ] call Anna 🛫 2027-03-01 📅 2027-12-01", "2027-11-10"), "- [ ] call Anna 📅 2027-12-01 🛫 2027-11-10");
	assert.equal(withStart("- [ ] call Anna 🛫 2027-03-01", null), "- [ ] call Anna");
	assert.equal(withStart("- [ ] call Anna ^a1b2", "2027-11-10"), "- [ ] call Anna 🛫 2027-11-10 ^a1b2");
	assert.equal(withStart("\t- item", "2027-11-10"), "\t- [ ] item 🛫 2027-11-10", "a list item becomes a task");
	assert.equal(withStart("1. item", "2027-11-10"), "1. [ ] item 🛫 2027-11-10");
	assert.equal(withStart("text", "2027-11-10"), "- [ ] text 🛫 2027-11-10", "plain text too");
	assert.equal(withStart("> - [x] quoted", "2027-11-10"), "> - [x] quoted 🛫 2027-11-10");
	assert.equal(startOf("- [ ] a 🛫 2027-11-10"), "2027-11-10");
	assert.equal(startOf("- [ ] a"), null);
});

test("a card shows the task section only when every task is in it", () => {
	const section = { level: 2, text: "Tasks" };
	const headings = [
		{ level: 1, heading: "Note", line: 0 },
		{ level: 2, heading: "About", line: 2 },
		{ level: 2, heading: "Tasks", line: 5 },
		{ level: 3, heading: "[[2026-12-16]]", line: 6 },
		{ level: 2, heading: "Links", line: 10 },
	];
	assert.equal(tasksInSection(headings, [7, 8], section), true, "under a day heading inside it");
	assert.equal(tasksInSection(headings, [3, 7], section), false, "one under About");
	assert.equal(tasksInSection(headings, [7, 11], section), false, "one after the section");
	assert.equal(tasksInSection(headings.slice(0, 2), [3], section), false, "no section");
	assert.equal(tasksInSection(headings.slice(0, 4), [7, 40], section), true, "the section runs to the end");
});

test("lines sent to a note become tasks, without links to that note", () => {
	const isRossi = (link: string) => link === "Cliente Rossi";
	assert.deepEqual(
		sentLines(["\tcall for the quote [[Cliente Rossi]]", "", "\t\t- detail", "\t- [ ] already a task 🛫 2027-11-10", "\tsee [[Cliente Rossi|Mario]] and [[Other]]"], isRossi),
		["- [ ] call for the quote", "\t- [ ] detail", "- [ ] already a task 🛫 2027-11-10", "- [ ] see Mario and [[Other]]"],
	);
});
