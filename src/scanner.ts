import { type App, TFile, getAllTags } from "obsidian";
import type { CanvasPensumSettings } from "./settings.ts";
import type { TaskNote } from "./sync.ts";
import { type CanvasTask, type DoneStamp, canvasHasTag, canvasTasks, countTasks, doneStamps, textTasks } from "./canvas-tasks.ts";

function excludedFolders(settings: CanvasPensumSettings): string[] {
	return settings.excludeFolders
		.split("\n")
		.map((f) => f.trim().replace(/^\/+|\/+$/g, ""))
		.filter(Boolean);
}

const inFolders = (path: string, folders: string[]) => folders.some((f) => path === f || path.startsWith(f + "/"));

const requiredTag = (settings: CanvasPensumSettings) => settings.requiredTag.trim().replace(/^#?/, "#").toLowerCase();

/** What was read from each note with tasks, by modification time, so an unchanged note is not read again. */
export type NoteCache = Map<string, { mtime: number; tasks: CanvasTask[] }>;

/** Done dates to write, by path (see `doneStamps`): tasks ticked or reopened since the last scan. */
export type Stamps = Map<string, DoneStamp[]>;

/**
 * Lists the notes that have tasks. Obsidian's metadata cache says which notes have any; only
 * those are read, and only when they changed since the last scan. With `stamps` (and `today`),
 * tasks ticked or reopened since then are collected there, for their done dates.
 */
export async function scanVault(app: App, settings: CanvasPensumSettings, cache: NoteCache, stamps?: Stamps, today?: string): Promise<TaskNote[]> {
	const excluded = excludedFolders(settings);
	const tag = requiredTag(settings);
	const notes: TaskNote[] = [];
	const seen = new Set<string>();
	for (const file of app.vault.getMarkdownFiles()) {
		const meta = app.metadataCache.getFileCache(file);
		if (!meta?.listItems?.some((item) => item.task !== undefined)) continue;
		if (inFolders(file.path, excluded)) continue;
		if (meta.frontmatter?.pensum === false) continue; // per-note opt-out
		if (tag !== "#" && !getAllTags(meta)?.some((t) => t.toLowerCase() === tag)) continue;
		seen.add(file.path);
		let entry = cache.get(file.path);
		if (!entry || entry.mtime !== file.stat.mtime) {
			const tasks = textTasks(await app.vault.cachedRead(file));
			if (entry && stamps && today) {
				const list = doneStamps(entry.tasks, tasks, today);
				if (list.length) stamps.set(file.path, list);
			}
			entry = { mtime: file.stat.mtime, tasks };
			cache.set(file.path, entry);
		}
		const count = countTasks(entry.tasks);
		if (count.open + count.done > 0) notes.push({ path: file.path, ...count });
	}
	for (const path of [...cache.keys()]) if (!seen.has(path)) cache.delete(path);
	return notes;
}

/** What was read from each canvas, by modification time, so an unchanged canvas is not read again. */
export type CanvasCache = Map<string, { mtime: number; tasks: CanvasTask[]; tagged: boolean; tag: string }>;

/**
 * Lists the canvases whose text cards have tasks, the Pensatorium itself excepted. A canvas is
 * read only when it changed since the last scan. The required tag, if any, must be written in
 * one of its text cards.
 */
export async function scanCanvases(app: App, settings: CanvasPensumSettings, deskPath: string, cache: CanvasCache, stamps?: Stamps, today?: string): Promise<TaskNote[]> {
	const excluded = excludedFolders(settings);
	const tag = requiredTag(settings);
	const notes: TaskNote[] = [];
	const seen = new Set<string>();
	for (const file of app.vault.getFiles()) {
		if (file.extension !== "canvas" || file.path === deskPath || inFolders(file.path, excluded)) continue;
		seen.add(file.path);
		let entry = cache.get(file.path);
		if (!entry || entry.mtime !== file.stat.mtime || entry.tag !== tag) {
			const raw = await app.vault.cachedRead(file);
			const tasks = canvasTasks(raw);
			if (entry && stamps && today) {
				const list = doneStamps(entry.tasks, tasks, today);
				if (list.length) stamps.set(file.path, list);
			}
			entry = { mtime: file.stat.mtime, tasks, tagged: tag === "#" || canvasHasTag(raw, tag), tag };
			cache.set(file.path, entry);
		}
		if (!entry.tagged) continue;
		const count = countTasks(entry.tasks);
		if (count.open + count.done > 0) notes.push({ path: file.path, ...count });
	}
	for (const path of [...cache.keys()]) if (!seen.has(path)) cache.delete(path);
	return notes;
}
