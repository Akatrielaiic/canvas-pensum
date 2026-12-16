import { type App, TFile, getAllTags } from "obsidian";
import type { CanvasPensumSettings } from "./settings.ts";
import type { TaskNote } from "./sync.ts";
import { getTasksPlugin, tasksReady } from "./tasks-plugin.ts";
import { type CanvasTask, DONE_MARKS, canvasHasTag, canvasTasks, countTasks, wakeDay } from "./canvas-tasks.ts";

function excludedFolders(settings: CanvasPensumSettings): string[] {
	return settings.excludeFolders
		.split("\n")
		.map((f) => f.trim().replace(/^\/+|\/+$/g, ""))
		.filter(Boolean);
}

const inFolders = (path: string, folders: string[]) => folders.some((f) => path === f || path.startsWith(f + "/"));

const requiredTag = (settings: CanvasPensumSettings) => settings.requiredTag.trim().replace(/^#?/, "#").toLowerCase();

/**
 * Lists the notes that have tasks. Returns null when the Tasks plugin is installed but still indexing.
 *
 * With Tasks installed we use its index, so its global filter, custom statuses and dates apply.
 * Otherwise we read Obsidian's metadata cache. Either way there is no file I/O.
 */
export function scanVault(app: App, settings: CanvasPensumSettings): TaskNote[] | null {
	const excluded = excludedFolders(settings);
	const tag = requiredTag(settings);

	const allowed = (file: TFile) => {
		if (inFolders(file.path, excluded)) return false;
		const cache = app.metadataCache.getFileCache(file);
		if (cache?.frontmatter?.pensum === false) return false; // per-note opt-out
		if (tag !== "#" && !(cache && getAllTags(cache)?.some((t) => t.toLowerCase() === tag))) return false;
		return true;
	};

	const tasks = getTasksPlugin(app);
	if (tasks) {
		if (!tasksReady(tasks)) return null;
		const byPath = new Map<string, TaskNote>();
		const starts = new Map<string, (string | null)[]>();
		for (const task of tasks.getTasks()) {
			const path = task.path ?? task.taskLocation?.path;
			if (!path) continue;
			let note = byPath.get(path);
			if (!note) byPath.set(path, (note = { path, open: 0, done: 0, due: null }));
			if (task.isDone) {
				note.done++;
				continue;
			}
			note.open++;
			for (const date of [task.dueDate, task.scheduledDate]) {
				const day = date?.format("YYYY-MM-DD");
				if (day && (!note.due || day < note.due)) note.due = day;
			}
			const list = starts.get(path) ?? [];
			list.push(task.startDate?.format("YYYY-MM-DD") ?? null);
			starts.set(path, list);
		}
		for (const note of byPath.values()) note.wake = wakeDay(starts.get(note.path) ?? []);
		return [...byPath.values()].filter((note) => {
			const file = app.vault.getAbstractFileByPath(note.path);
			return file instanceof TFile && allowed(file);
		});
	}

	const notes: TaskNote[] = [];
	for (const file of app.vault.getMarkdownFiles()) {
		const items = app.metadataCache.getFileCache(file)?.listItems;
		if (!items || !allowed(file)) continue;
		let open = 0;
		let done = 0;
		for (const item of items) {
			if (item.task === undefined) continue;
			if (DONE_MARKS.has(item.task)) done++;
			else open++;
		}
		if (open + done > 0) notes.push({ path: file.path, open, done });
	}
	return notes;
}

/** What was read from each canvas, by modification time, so an unchanged canvas is not read again. */
export type CanvasCache = Map<string, { mtime: number; tasks: CanvasTask[]; tagged: boolean; tag: string }>;

/**
 * Lists the canvases whose text cards have tasks, the Pensatorium itself excepted. A canvas is
 * read only when it changed since the last scan. The required tag, if any, must be written in
 * one of its text cards.
 */
export async function scanCanvases(app: App, settings: CanvasPensumSettings, deskPath: string, cache: CanvasCache): Promise<TaskNote[]> {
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
			entry = { mtime: file.stat.mtime, tasks: canvasTasks(raw), tagged: tag === "#" || canvasHasTag(raw, tag), tag };
			cache.set(file.path, entry);
		}
		if (!entry.tagged) continue;
		const count = countTasks(entry.tasks);
		if (count.open + count.done > 0) notes.push({ path: file.path, ...count });
	}
	for (const path of [...cache.keys()]) if (!seen.has(path)) cache.delete(path);
	return notes;
}
