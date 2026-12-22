import assert from "node:assert/strict";
import { test } from "node:test";
import { EditorState } from "@codemirror/state";
import { doneFilter } from "../src/done-filter.ts";

/** Changes the box of the first line; "|" in the result is the cursor. */
function tick(doc: string, mark: string, cursor = 8, day: string | null = "2026-12-22") {
	const state = EditorState.create({ doc, selection: { anchor: cursor }, extensions: [doneFilter(() => day)] });
	const next = state.update({ changes: { from: 3, to: 4, insert: mark } }).state;
	const at = next.selection.main.head;
	const text = next.doc.toString();
	return text.slice(0, at) + "|" + text.slice(at);
}

test("editor: ticked, the date comes in the same edit and the cursor goes after it", () => {
	assert.equal(tick("- [ ] call Anna\nnext", "x"), "- [x] call Anna ✅ 2026-12-22|\nnext");
	assert.equal(tick("- [ ] call Anna\nnext", "x", 18), "- [x] call Anna ✅ 2026-12-22\nne|xt", "a cursor elsewhere stays");
	assert.equal(tick("- [x] call Anna ✅ 2026-12-01", " "), "- [ ] ca|ll Anna");
	assert.equal(tick("- [ ] call Anna", "x", 8, null), "- [x] ca|ll Anna", "off");
});

test("editor: a repeating task gets the next one on the line above, once", () => {
	const line = "pay 🔁 every month 🛫 2026-12-16";
	const next = "- [ ] pay 🔁 every month 🛫 2027-01-16";
	assert.equal(tick(`- [ ] ${line}\nend`, "x"), `${next}\n- [x] ${line} ✅ 2026-12-22|\nend`);
	assert.equal(tick(`- [ ] ${line}\n${next}`, "x"), `- [x] ${line} ✅ 2026-12-22|\n${next}`);
});
