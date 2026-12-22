// Pure: the tasks written in notes and in the text cards of a canvas, ticking them, and their
// done dates.
//
// Tasks are read from the text itself (Obsidian's metadata cache knows a task's checkbox, not its
// text or dates, and doesn't read canvases). In a canvas only text cards count: a note card's
// tasks belong to the note, which is on the Pensatorium itself.

import { startOf, withStart } from "./capture.ts";
import { nextTask } from "./repeat.ts";
import type { CanvasData, CanvasNode } from "./zone-engine.ts";

export interface CanvasTask {
	/** The text card the task is written in ("" in a note). */
	nodeId: string;
	/** Line of the task inside the card's text, or the note's. */
	line: number;
	/** The character between the brackets: " " for an open task, "x" for a done one. */
	mark: string;
	done: boolean;
	/** The task's text, without the checkbox. */
	text: string;
}

export interface CanvasTaskCount {
	open: number;
	done: number;
	/** When every open task has a start date (🛫): the earliest, as YYYY-MM-DD. Null otherwise. */
	wake: string | null;
	/** The latest done date (✅) among the ticked tasks, as YYYY-MM-DD. Null if none has one. */
	doneAt: string | null;
}

export const DONE_MARKS = new Set(["x", "X", "-"]);

const TASK = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)(.)(\](?:\s+|$))(.*)$/;
const FENCE = /^\s*(```|~~~)/;
/** Start date, in the Tasks plugin's format: 🛫 2027-11-10. */
const START = /🛫️?\s*(\d{4}-\d{2}-\d{2})/u;
/** Done date, in the Tasks plugin's format: ✅ 2026-12-16. */
const DONE_DATE = /\s*✅️?\s*\d{4}-\d{2}-\d{2}/u;
const DONE_DAY = /✅️?\s*(\d{4}-\d{2}-\d{2})/u;
/** Ticked, as opposed to cancelled ("-"): only these get a done date. */
const TICKED = new Set(["x", "X"]);

function parse(raw: string): CanvasData | null {
	try {
		const data = raw.trim() ? JSON.parse(raw) : {};
		return { ...data, nodes: Array.isArray(data.nodes) ? data.nodes : [], edges: Array.isArray(data.edges) ? data.edges : [] };
	} catch {
		return null; // being written, or not a canvas: no tasks
	}
}

/** Text cards in reading order: top to bottom, then left to right. */
function textCards(data: CanvasData): (CanvasNode & { text: string })[] {
	return (data.nodes.filter((n) => n.type === "text" && typeof n.text === "string") as (CanvasNode & { text: string })[]).sort(
		(a, b) => a.y - b.y || a.x - b.x,
	);
}

/** Every task in a text (a note, or a card's), with its line. Code blocks are skipped. */
export function textTasks(content: string, nodeId = ""): CanvasTask[] {
	const tasks: CanvasTask[] = [];
	let fence: string | null = null;
	content.split("\n").forEach((text, line) => {
		const f = FENCE.exec(text);
		if (f) {
			if (!fence) fence = f[1];
			else if (f[1] === fence) fence = null;
			return;
		}
		if (fence) return;
		const m = TASK.exec(text.replace(/\r$/, ""));
		if (m) tasks.push({ nodeId, line, mark: m[2], done: DONE_MARKS.has(m[2]), text: m[4].trim() });
	});
	return tasks;
}

/** Every task in the canvas's text cards, in reading order. */
export function canvasTasks(raw: string): CanvasTask[] {
	const data = parse(raw);
	return data ? textCards(data).flatMap((node) => textTasks(node.text, node.id)) : [];
}

export function countTasks(tasks: CanvasTask[]): CanvasTaskCount {
	const count: CanvasTaskCount = { open: 0, done: 0, wake: null, doneAt: null };
	const starts: (string | null)[] = [];
	for (const task of tasks) {
		if (task.done) {
			count.done++;
			const day = TICKED.has(task.mark) ? DONE_DAY.exec(task.text)?.[1] : undefined;
			if (day && (!count.doneAt || day > count.doneAt)) count.doneAt = day;
			continue;
		}
		count.open++;
		starts.push(START.exec(task.text)?.[1] ?? null);
	}
	count.wake = wakeDay(starts);
	return count;
}

/**
 * The day a note "wakes": given the start date of each of its open tasks (null for none), the
 * earliest one when every task has one, else null (something can be done now, whatever the dates).
 */
export function wakeDay(starts: (string | null)[]): string | null {
	if (!starts.length || starts.some((s) => !s)) return null;
	return (starts as string[]).reduce((a, b) => (b < a ? b : a));
}

/** A task's identity across edits: where it is written and what it says, done date aside. */
const keyOf = (t: CanvasTask) => t.nodeId + "\u0000" + t.text.replace(DONE_DATE, "").trim();
const hasDoneDate = (t: CanvasTask) => DONE_DATE.test(t.text);

/** A change of done date: `day` to add it, null to take it away. */
export interface DoneStamp {
	task: CanvasTask;
	day: string | null;
}

/**
 * Done dates to write, comparing the tasks of a text before and after a change: a task just
 * ticked gets `today`, a task just reopened loses its date. A task is followed by what it says,
 * so lines moving around don't matter; a task ticked without being seen open first (a new line,
 * or the first read) is left alone.
 */
export function doneStamps(before: CanvasTask[], after: CanvasTask[], today: string): DoneStamp[] {
	const count = (list: CanvasTask[], pick: (t: CanvasTask) => boolean) => {
		const m = new Map<string, number>();
		for (const t of list) if (pick(t)) m.set(keyOf(t), (m.get(keyOf(t)) ?? 0) + 1);
		return m;
	};
	const wasOpen = count(before, (t) => !t.done);
	const isOpen = count(after, (t) => !t.done);
	const wasTicked = count(before, (t) => TICKED.has(t.mark));
	const isTicked = count(after, (t) => TICKED.has(t.mark));
	const stamps: DoneStamp[] = [];
	const ticked = new Map<string, number>();
	const reopened = new Map<string, number>();
	for (const t of after) {
		const key = keyOf(t);
		if (TICKED.has(t.mark) && !hasDoneDate(t)) {
			const n = ticked.get(key) ?? Math.max(0, (wasOpen.get(key) ?? 0) - (isOpen.get(key) ?? 0));
			if (n > 0) stamps.push({ task: t, day: today });
			ticked.set(key, n - 1);
		} else if (!t.done && hasDoneDate(t)) {
			const n = reopened.get(key) ?? Math.max(0, (wasTicked.get(key) ?? 0) - (isTicked.get(key) ?? 0));
			if (n > 0) stamps.push({ task: t, day: null });
			reopened.set(key, n - 1);
		}
	}
	return stamps;
}

/**
 * A text with done dates written: added at the end of the task (before a block id), or taken
 * away. A repeating task (🔁) just ticked gets the next one on the line above, unless it is there
 * already. A stamp whose task is no longer on its line (the text changed meanwhile) is skipped.
 */
export function stampText(content: string, stamps: DoneStamp[]): string {
	const lines = content.split("\n");
	for (const { task, day } of stamps) {
		const raw = lines[task.line] ?? "";
		const cr = raw.endsWith("\r") ? "\r" : "";
		const line = raw.slice(0, raw.length - cr.length);
		const m = TASK.exec(line);
		if (!m || m[2] !== task.mark || m[4].trim() !== task.text) continue;
		let out = line.replace(DONE_DATE, "");
		if (day) {
			const id = out.match(/\s+\^[\w-]+\s*$/)?.[0] ?? "";
			out = out.slice(0, out.length - id.length).replace(/\s+$/, "") + ` ✅ ${day}` + id;
			const next = nextTask(line, day);
			if (next && !content.split(/\r?\n/).includes(next)) out = next + cr + "\n" + out;
		}
		lines[task.line] = out + cr;
	}
	return lines.join("\n");
}

/**
 * The done date for one line just edited in an editor (a box ticked or unticked there): where to
 * write what, inside the new line, or null when there is nothing to do. Ticked: " ✅ today" at the
 * end (before a block id); unticked: its date taken away. The rest of the task must be unchanged.
 */
export function doneEdit(before: string, after: string, today: string): { from: number; to: number; insert: string } | null {
	const a = TASK.exec(before);
	const b = TASK.exec(after);
	if (!a || !b || a[2] === b[2]) return null;
	if (a[4].replace(DONE_DATE, "").trim() !== b[4].replace(DONE_DATE, "").trim()) return null;
	const date = DONE_DATE.exec(after);
	if (TICKED.has(b[2]) && !DONE_MARKS.has(a[2]) && !date) {
		const id = after.match(/\s+\^[\w-]+\s*$/)?.[0] ?? "";
		const end = after.slice(0, after.length - id.length).replace(/\s+$/, "").length;
		return { from: end, to: end, insert: ` ✅ ${today}` };
	}
	if (TICKED.has(a[2]) && !DONE_MARKS.has(b[2]) && date) return { from: date.index, to: date.index + date[0].length, insert: "" };
	return null;
}

/** A note with every open task starting (🛫) on `day` or later; those that start later already are left as they are. */
export function postponeTasks(content: string, day: string): string {
	const lines = content.split("\n");
	for (const task of textTasks(content)) {
		const start = startOf(task.text);
		if (task.done || (start && start >= day)) continue;
		const cr = lines[task.line].endsWith("\r") ? "\r" : "";
		lines[task.line] = withStart(lines[task.line].slice(0, lines[task.line].length - cr.length), day) + cr;
	}
	return lines.join("\n");
}

/** The canvas file with done dates written in its text cards; null if nothing could be. */
export function stampCanvas(raw: string, stamps: DoneStamp[], serialize: (data: CanvasData) => string): string | null {
	const data = parse(raw);
	if (!data) return null;
	let changed = false;
	for (const node of data.nodes) {
		const mine = stamps.filter((s) => s.task.nodeId === node.id);
		if (!mine.length || node.type !== "text" || typeof node.text !== "string") continue;
		const text = stampText(node.text, mine);
		if (text !== node.text) {
			node.text = text;
			changed = true;
		}
	}
	return changed ? serialize(data) : null;
}

/** Whether a tag (like "#todo") is written in one of the canvas's text cards. */
export function canvasHasTag(raw: string, tag: string): boolean {
	const data = parse(raw);
	if (!data) return false;
	const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const re = new RegExp(`(^|[\\s(])${escaped}(?![\\w/-])`, "i");
	return textCards(data).some((n) => re.test(n.text));
}

/**
 * The text of a card with one task ticked or unticked, or null when the task is no longer there
 * (the card was edited in the meantime): nothing is changed then.
 */
export function toggleInText(text: string, task: Pick<CanvasTask, "line" | "mark" | "text">, done: boolean): string | null {
	const lines = text.split("\n");
	const m = TASK.exec(lines[task.line] ?? "");
	if (!m || m[2] !== task.mark || m[4].trim() !== task.text) return null;
	lines[task.line] = m[1] + (done ? "x" : " ") + m[3] + m[4];
	return lines.join("\n");
}

/** The canvas file with one task ticked or unticked; null when it changed and the task is gone. */
export function toggleInCanvas(raw: string, task: CanvasTask, done: boolean, serialize: (data: CanvasData) => string): string | null {
	const data = parse(raw);
	const node = data?.nodes.find((n) => n.id === task.nodeId && n.type === "text" && typeof n.text === "string");
	if (!data || !node) return null;
	const text = toggleInText(node.text as string, task, done);
	if (text === null) return null;
	node.text = text;
	return serialize(data);
}
