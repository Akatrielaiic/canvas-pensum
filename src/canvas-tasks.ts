// Pure: the tasks written in the text cards of a canvas, and ticking them.
//
// Neither Obsidian's metadata cache nor the Tasks plugin read canvases, so a canvas is read here.
// Only text cards count: a note card's tasks belong to the note, which is on the Pensatorium itself.

import type { CanvasData, CanvasNode } from "./zone-engine.ts";

export interface CanvasTask {
	/** The text card the task is written in. */
	nodeId: string;
	/** Line of the task inside the card's text. */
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
	/** Earliest due/scheduled day among the open tasks (Tasks emoji format), as YYYY-MM-DD. */
	due: string | null;
	/** When every open task has a start date (🛫): the earliest, as YYYY-MM-DD. Null otherwise. */
	wake: string | null;
}

export const DONE_MARKS = new Set(["x", "X", "-"]);

const TASK = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)(.)(\](?:\s+|$))(.*)$/;
const FENCE = /^\s*(```|~~~)/;
/** Tasks plugin dates: 📅 due, ⏳ scheduled. */
const DUE = /(?:📅|⏳)️?\s*(\d{4}-\d{2}-\d{2})/gu;
/** Tasks plugin start date: 🛫. */
const START = /🛫️?\s*(\d{4}-\d{2}-\d{2})/u;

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

/** Every task in the canvas's text cards, in reading order. Code blocks are skipped. */
export function canvasTasks(raw: string): CanvasTask[] {
	const data = parse(raw);
	if (!data) return [];
	const tasks: CanvasTask[] = [];
	for (const node of textCards(data)) {
		let fence: string | null = null;
		node.text.split("\n").forEach((text, line) => {
			const f = FENCE.exec(text);
			if (f) {
				if (!fence) fence = f[1];
				else if (f[1] === fence) fence = null;
				return;
			}
			if (fence) return;
			const m = TASK.exec(text);
			if (m) tasks.push({ nodeId: node.id, line, mark: m[2], done: DONE_MARKS.has(m[2]), text: m[4].trim() });
		});
	}
	return tasks;
}

export function countTasks(tasks: CanvasTask[]): CanvasTaskCount {
	const count: CanvasTaskCount = { open: 0, done: 0, due: null, wake: null };
	const starts: (string | null)[] = [];
	for (const task of tasks) {
		if (task.done) {
			count.done++;
			continue;
		}
		count.open++;
		for (const [, day] of task.text.matchAll(DUE)) if (!count.due || day < count.due) count.due = day;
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
