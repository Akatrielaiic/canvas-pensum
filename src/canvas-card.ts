// The card of a canvas on the Pensatorium: Canvas's own picture of it, with its tasks listed
// below, ready to tick.
//
// Canvas draws a file card through Obsidian's embed registry, by file extension. For canvases on
// the Pensatorium we hand it our card instead; every other canvas embed (in notes, on other
// canvases) is left to Canvas. The registry is not documented API: everything is feature-checked,
// and without it a canvas's card is simply Canvas's own.

import { type App, Component, MarkdownRenderer, Notice, type TFile, debounce } from "obsidian";
import { type CanvasTask, canvasTasks, toggleInCanvas, toggleInText } from "./canvas-tasks.ts";
import { serializeCanvas } from "./canvas.ts";

/** What Obsidian passes to an embed. */
interface EmbedContext {
	app: App;
	containerEl: HTMLElement;
	sourcePath: string;
	[key: string]: unknown;
}

type Embed = Component & { loadFile(): Promise<void> | void };
type EmbedFactory = (ctx: EmbedContext, file: TFile, subpath?: string) => Embed;

interface EmbedRegistry {
	embedByExtension?: Record<string, EmbedFactory | undefined>;
}

/** A text card on an open canvas: ticked through the view, so its unsaved changes are kept. */
interface LiveTextNode {
	text?: string;
	setText?(text: string): void;
	isEditing?: boolean;
}

export interface CanvasCardHost {
	/** Whether an embed shown on this canvas (by path) should be our card. */
	wants(sourcePath: string): boolean;
	/** Whether the card shows Canvas's picture of the canvas. */
	preview(): boolean;
	/** The open canvas view of a path, if any. */
	liveCanvas(path: string): { nodes?: Map<string, unknown>; requestSave(): void } | null;
}

/**
 * Puts our card in place of Canvas's embed for canvases shown on the Pensatorium. Returns the
 * function that puts Canvas's back, or null when the registry is not there.
 */
export function installCanvasCards(app: App, host: CanvasCardHost): (() => void) | null {
	const registry = (app as unknown as { embedRegistry?: EmbedRegistry }).embedRegistry;
	const byExtension = registry?.embedByExtension;
	const original = byExtension?.canvas;
	if (!byExtension || typeof original !== "function") return null;
	const ours: EmbedFactory = (ctx, file, subpath) =>
		host.wants(ctx.sourcePath) ? new CanvasCard(app, host, ctx, file, subpath, original) : original(ctx, file, subpath);
	byExtension.canvas = ours;
	return () => {
		// Only if nobody replaced it since (Canvas re-registers its own when it is turned off and on).
		if (byExtension.canvas === ours) byExtension.canvas = original;
	};
}

class CanvasCard extends Component {
	private containerEl: HTMLElement;
	private titleEl: HTMLElement;
	private previewEl: HTMLElement;
	private listEl: HTMLElement;
	private preview: Embed | null = null;
	/** Owns what the Markdown renderer adds for the current list; replaced on each render. */
	private rendered: Component | null = null;
	private tasks: CanvasTask[] = [];
	private refresh = debounce(() => void this.loadFile(), 300, true);

	constructor(
		private app: App,
		private host: CanvasCardHost,
		private ctx: EmbedContext,
		private file: TFile,
		private subpath: string | undefined,
		private original: EmbedFactory,
	) {
		super();
		this.containerEl = ctx.containerEl;
		this.containerEl.addClass("pensum-canvas-card");
		this.titleEl = this.containerEl.createDiv({ cls: "pensum-canvas-title", text: file.basename });
		this.previewEl = this.containerEl.createDiv("pensum-canvas-preview");
		this.listEl = this.containerEl.createDiv("pensum-canvas-tasks");
	}

	onload() {
		// The canvas's name, as a title: a click opens the canvas.
		this.registerDomEvent(this.titleEl, "click", (evt) => {
			evt.stopPropagation();
			void this.app.workspace.openLinkText(this.file.path, this.ctx.sourcePath, evt.ctrlKey || evt.metaKey);
		});
		// Canvas's own picture of the canvas, if wanted; a click on it opens the canvas too.
		if (!this.host.preview()) this.previewEl.remove();
		else {
			try {
				this.preview = this.addChild(this.original({ ...this.ctx, containerEl: this.previewEl }, this.file, this.subpath));
			} catch (e) {
				console.error("Canvas Pensum", e);
				this.previewEl.remove();
			}
		}
		this.registerEvent(
			this.app.vault.on("modify", (f) => {
				if (f.path === this.file.path) this.refresh();
			}),
		);
		this.registerDomEvent(this.listEl, "click", (evt) => this.onClick(evt));
	}

	async loadFile() {
		const raw = await this.app.vault.cachedRead(this.file);
		await this.preview?.loadFile();
		this.tasks = canvasTasks(raw);
		this.rendered?.unload();
		this.rendered = null;
		this.listEl.empty();
		if (!this.tasks.length) {
			this.listEl.createDiv({ cls: "pensum-canvas-empty", text: "No tasks in this canvas's cards." });
			return;
		}
		this.rendered = this.addChild(new Component());
		const md = this.tasks.map((t) => `- [${t.mark}] ${t.text}`).join("\n");
		await MarkdownRenderer.render(this.app, md, this.listEl.createDiv("markdown-rendered"), this.file.path, this.rendered);
	}

	/** A checkbox ticked or unticked: write it to the text card it comes from. */
	private onClick(evt: MouseEvent) {
		const box = evt.target as HTMLInputElement | null;
		// A tag check, not instanceof: DOM classes may come from another window (see CLAUDE.md).
		if (!box || box.tagName !== "INPUT" || !box.hasClass("task-list-item-checkbox")) return;
		evt.stopPropagation();
		// Each task is one line of the rendered list, numbered from 0 in its order.
		const index = Number(box.closest("li")?.getAttribute("data-line") ?? box.getAttribute("data-line"));
		const task = this.tasks[index];
		if (!task) return;
		const done = box.checked;
		box.closest("li")?.toggleClass("is-checked", done);
		void this.write(task, done).then((ok) => {
			if (ok) return;
			box.checked = !done;
			box.closest("li")?.toggleClass("is-checked", !done);
			new Notice("This task has changed in its canvas: open the canvas to tick it.");
			this.refresh();
		});
	}

	private async write(task: CanvasTask, done: boolean): Promise<boolean> {
		// The canvas is open: change the card through the view, which saves it with the rest.
		const live = this.host.liveCanvas(this.file.path);
		if (live) {
			const node = live.nodes?.get(task.nodeId) as LiveTextNode | undefined;
			if (!node?.setText || typeof node.text !== "string" || node.isEditing) return false;
			const text = toggleInText(node.text, task, done);
			if (text === null) return false;
			node.setText(text);
			live.requestSave();
			return true;
		}
		let ok = false;
		await this.app.vault.process(this.file, (raw) => {
			const next = toggleInCanvas(raw, task, done, serializeCanvas);
			ok = next !== null;
			return next ?? raw;
		});
		return ok;
	}

	onunload() {
		this.containerEl.removeClass("pensum-canvas-card");
	}
}
