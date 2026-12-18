// Pure: where a captured task goes in a note, and what it looks like.

/**
 * Puts `line` at the top of a note: after the properties (frontmatter) and after the title,
 * when the note opens with a `# Heading`. Everything else keeps its place below.
 */
export function insertAtTop(content: string, line: string): string {
	let head = content.match(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/)?.[0] ?? "";
	let body = content.slice(head.length);
	if (head && !head.endsWith("\n")) head += "\n";

	const title = body.match(/^(?:[ \t]*\r?\n)*# [^\n]*(?:\r?\n|$)(?:[ \t]*\r?\n)*/)?.[0];
	if (title) {
		head += title.endsWith("\n") ? title : title + "\n";
		body = body.slice(title.length);
	}
	return head + line + "\n" + body;
}

/** A note cut where insertAtTop would write: what stays above (frontmatter, title) and the rest. */
function splitTop(content: string): { head: string; body: string } {
	const marker = "\u0000";
	const placed = insertAtTop(content, marker);
	const at = placed.indexOf(marker);
	return { head: placed.slice(0, at), body: placed.slice(at + marker.length + 1) };
}

/**
 * Puts `line` at the top of a note under a heading for the day:
 *
 *     ### [[2026-11-16]]
 *     - [ ] the task
 *
 * If the note already opens with that heading, the task joins it (first in its list) instead
 * of repeating the heading.
 */
export function insertUnderHeading(content: string, heading: string, line: string): string {
	const { head, body } = splitTop(content);
	const first = body.match(/^[^\n]*/)?.[0] ?? "";
	if (first.trim() === heading.trim()) return head + first + "\n" + line + "\n" + body.slice(first.length).replace(/^\r?\n/, "");
	const gap = body && !/^\s*\n/.test(body) ? "\n" : "";
	return head + heading + "\n" + line + "\n" + gap + body;
}

/** A note name typed by hand, made safe as a path: `Clients/Acme` stays a folder and a file. */
export function notePath(name: string, defaultFolder: string): string {
	const clean = name
		.replace(/\.md$/i, "")
		.split("/")
		.map((part) => part.replace(/[\\:*?"<>|#^[\]]/g, "").trim())
		.filter(Boolean)
		.join("/");
	if (!clean) return "";
	const folder = defaultFolder.replace(/^\/+|\/+$/g, "");
	return (clean.includes("/") || !folder ? clean : `${folder}/${clean}`) + ".md";
}

/** A section heading as typed in the settings ("## Tasks"): its level and text, or null if it isn't one. */
export function parseSection(heading: string): { level: number; text: string } | null {
	const m = heading.trim().match(/^(#{1,6})[ \t]+(.*?)[ \t]*$/);
	return m && m[2] ? { level: m[1].length, text: m[2] } : null;
}

/** How a card links to a note's section, as Canvas stores it: "#Tasks". */
export const sectionSubpath = (section: { text: string }) => "#" + section.text;

const sameLine = (a: string, b: string) => a.trim() === b.trim();

/**
 * Puts `line` under the note's task section (`section`, e.g. "## Tasks"), first in it. With
 * `day` (e.g. "### [[2026-11-16]]") it goes under that day's heading, made if the section does
 * not open with it. A note without the section gets it at the end, so whatever the note says
 * about its subject stays at the top.
 */
export function insertInSection(content: string, section: string, line: string, day: string | null): string {
	const { head, body } = splitTop(content);
	const lines = body.split("\n");
	let fence = false;
	const index = lines.findIndex((l) => {
		if (/^\s*(```|~~~)/.test(l)) fence = !fence;
		return !fence && sameLine(l, section);
	});
	if (index < 0) {
		// The section goes at the end: the note keeps its general information at the top.
		const block = [section.trim(), ...(day ? [day] : []), line].join("\n") + "\n";
		const before = (head + body).replace(/\s*$/, "");
		return before ? before + "\n\n" + block : block;
	}
	// The first line with something on it, after the section's heading.
	let next = index + 1;
	while (next < lines.length && !lines[next].trim()) next++;
	if (day && next < lines.length && sameLine(lines[next], day)) lines.splice(next + 1, 0, line);
	else {
		const block = day ? [day, line] : [line];
		// Above an older day, or the next section: a blank line between them.
		if (next < lines.length && /^#{1,6}\s/.test(lines[next])) block.push("");
		lines.splice(index + 1, next - index - 1, ...block);
	}
	return head + lines.join("\n");
}

/** A reminder: a task that can't start before `day` (🛫, the start date in the Tasks plugin's format). */
export const reminderLine = (text: string, day: string) => `- [ ] ${text.trim()} 🛫 ${day}`;

/** A start date (🛫) on a task line: "2027-11-10", or null. */
export const startOf = (line: string) => line.match(/🛫️?\s*(\d{4}-\d{2}-\d{2})/u)?.[1] ?? null;

/**
 * A line of a note with its start date (🛫) set to `day`, or taken away when `day` is null. A
 * line that isn't a task becomes one: "- item" → "- [ ] item", "text" → "- [ ] text". The date
 * goes at the end, before a block id ("^abc") if there is one.
 */
export function withStart(line: string, day: string | null): string {
	let out = line.replace(/\s*🛫️?\s*\d{4}-\d{2}-\d{2}/u, "");
	if (!/^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[.\]/.test(out)) {
		const list = out.match(/^(\s*(?:>\s*)*)(?:([-*+]|\d+[.)])\s+)?(.*)$/) as RegExpMatchArray;
		out = `${list[1]}${list[2] ?? "-"} [ ] ${list[3]}`;
	}
	if (!day) return out;
	const id = out.match(/\s+\^[\w-]+\s*$/)?.[0] ?? "";
	const body = out.slice(0, out.length - id.length).replace(/\s+$/, "");
	return `${body} 🛫 ${day}${id}`;
}

const MONTHS = [
	["gen", "jan"],
	["feb"],
	["mar"],
	["apr"],
	["mag", "may"],
	["giu", "jun"],
	["lug", "jul"],
	["ago", "aug"],
	["set", "sep"],
	["ott", "oct"],
	["nov"],
	["dic", "dec"],
];

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/**
 * When a reminder comes back, as typed: "2027-11-10", "+3d" / "+3g" (days), "+2w" / "+2s"
 * (weeks), "+1m" (months), or a month, in Italian or English, with an optional day: "novembre",
 * "10 nov", "nov 10". A month alone means its first day; a month and day already past this year
 * mean next year. `today` is YYYY-MM-DD. Null if it can't be read, or isn't after today.
 */
export function parseWhen(input: string, today: string): string | null {
	const text = input.trim().toLowerCase();
	const [y, m, d] = today.split("-").map(Number);
	const now = new Date(Date.UTC(y, m - 1, d));
	let day: Date | null = null;

	const exact = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
	const rel = text.match(/^\+\s*(\d+)\s*([dgwsm])/);
	const words = text.match(/^(?:(\d{1,2})\s+)?([a-zà]+)\.?(?:\s+(\d{1,2}))?(?:\s+(\d{4}))?$/);
	if (exact) {
		day = new Date(Date.UTC(+exact[1], +exact[2] - 1, +exact[3]));
		if (day.getUTCMonth() !== +exact[2] - 1) return null; // 2027-02-31
	} else if (rel) {
		const n = +rel[1];
		day = new Date(now);
		if (rel[2] === "d" || rel[2] === "g") day.setUTCDate(day.getUTCDate() + n);
		else if (rel[2] === "w" || rel[2] === "s") day.setUTCDate(day.getUTCDate() + 7 * n);
		else {
			day.setUTCMonth(day.getUTCMonth() + n);
			if (day.getUTCDate() !== d) day.setUTCDate(0); // 31 Jan + 1 month: the end of February
		}
	} else if (words) {
		const month = MONTHS.findIndex((names) => names.some((name) => words[2].startsWith(name)));
		if (month < 0) return null;
		const date = +(words[1] ?? words[3] ?? 1);
		let year = words[4] ? +words[4] : y;
		const make = () => new Date(Date.UTC(year, month, date));
		day = make();
		if (day.getUTCMonth() !== month) return null; // 31 nov
		if (!words[4] && iso(day) <= today) {
			year++;
			day = make();
		}
	}
	if (!day) return null;
	const out = iso(day);
	return out > today ? out : null;
}

/**
 * Whether a note's tasks are all in its task section, so its card can show only that: the note
 * has the section's heading, and every task line (`taskLines`, 0-based) lies under it, before
 * the next heading of the same level or higher.
 */
export function tasksInSection(headings: { level: number; heading: string; line: number }[], taskLines: number[], section: { level: number; text: string }): boolean {
	const at = headings.findIndex((h) => h.level === section.level && h.heading.trim() === section.text);
	if (at < 0) return false;
	const start = headings[at].line;
	const end = headings.slice(at + 1).find((h) => h.level <= section.level)?.line ?? Infinity;
	return taskLines.every((line) => line > start && line < end);
}

/**
 * Lines sent from a scratch note to another note, as tasks: empty lines dropped, the common
 * indentation removed (nested items keep theirs), each line made a task (its 🛫 date kept), and
 * links to the note they go to (`isTarget`) taken out, an alias kept as text.
 */
export function sentLines(lines: string[], isTarget: (link: string) => boolean): string[] {
	const kept = lines.filter((l) => l.trim());
	const indent = Math.min(...kept.map((l) => l.match(/^[ \t]*/)![0].length));
	return kept.map((l) => {
		const text = l
			.slice(indent)
			.replace(/\[\[([^\]|#^]+)(?:[#^][^\]|]*)?(?:\|([^\]]*))?\]\]/g, (all, link: string, alias?: string) => (isTarget(link.trim()) ? (alias ?? "") : all))
			.replace(/[ \t]{2,}/g, " ")
			.replace(/[ \t]+$/, "");
		return withStart(text, startOf(text));
	});
}
