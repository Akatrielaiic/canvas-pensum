// Done dates while writing. Only CodeMirror's state, no Obsidian imports: runs under `node --test`.

import { ChangeSet, EditorSelection, EditorState, type Extension, type TransactionSpec } from "@codemirror/state";
import { doneEdit } from "./canvas-tasks.ts";
import { nextTask } from "./repeat.ts";

/**
 * A task ticked or reopened in an editor gets or loses its done date in the same edit (one undo
 * takes both), and a repeating one gets the next task on the line above. `day`: today as
 * YYYY-MM-DD, or null when done dates are off.
 */
export function doneFilter(day: () => string | null): Extension {
	return EditorState.transactionFilter.of((tr) => {
		if (!tr.docChanged) return tr;
		const today = day();
		if (!today) return tr;
		const edits: { from: number; to: number; insert: string }[] = [];
		const lines = new Set<number>();
		/** Lines just ticked (where they start and end, before the date): the cursor goes to their end. */
		const ticked: { from: number; to: number }[] = [];
		tr.changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
			if (inserted.lines > 1) return; // a tick changes one character, within one line
			const before = tr.startState.doc.lineAt(fromA);
			if (toA > before.to) return;
			const after = tr.newDoc.lineAt(fromB);
			if (lines.has(after.from)) return;
			lines.add(after.from);
			const e = doneEdit(before.text, after.text, today);
			if (!e) return;
			edits.push({ from: after.from + e.from, to: after.from + e.to, insert: e.insert });
			if (!e.insert) return;
			ticked.push({ from: after.from, to: after.to });
			// Unless it is there already (reopened, then ticked again).
			const next = nextTask(before.text, today);
			if (next && !tr.newDoc.toString().split("\n").includes(next)) edits.push({ from: after.from, to: after.from, insert: next + "\n" });
		});
		if (!edits.length) return tr;
		const spec: TransactionSpec = { changes: edits, sequential: true };
		// Ticked with the cursor on the line: it goes to the end, after the date, so Enter starts a
		// new task instead of taking the date down with it.
		const main = tr.newSelection.main;
		const line = main.empty ? ticked.find((l) => main.head >= l.from && main.head <= l.to) : undefined;
		if (line) spec.selection = EditorSelection.cursor(ChangeSet.of(edits, tr.newDoc.length).mapPos(line.to, 1));
		return [tr, spec];
	});
}
