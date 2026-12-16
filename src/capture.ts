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
