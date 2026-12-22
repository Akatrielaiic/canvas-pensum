import {
	type App,
	type Editor,
	type KeymapEventHandler,
	type Scope,
	type EventRef,
	ItemView,
	type Menu,
	Modal,
	Notice,
	Plugin,
	Setting,
	SuggestModal,
	TFile,
	addIcon,
	debounce,
	editorInfoField,
	moment,
	normalizePath,
	prepareFuzzySearch,
	setIcon,
	setTooltip,
} from "obsidian";
import { EditorView } from "@codemirror/view";
import { type CanvasData, type CanvasNode, parseCanvas, serializeCanvas } from "./canvas.ts";
import { insertAtTop, insertInSection, insertUnderHeading, notePath, parseSection, parseWhen, reminderLine, sectionSubpath, sentLines, startOf, tasksInSection, withStart } from "./capture.ts";
import { type HelpRow, commandKeys, keyText, watchCanvasHelp } from "./help.ts";
import { type CanvasCache, type NoteCache, type Stamps, readNote, readsNote, scanCanvases, scanVault } from "./scanner.ts";
import { postponeTasks, stampCanvas, stampText } from "./canvas-tasks.ts";
import { doneFilter } from "./done-filter.ts";
import { parseRepeat, repeatOf, withRepeat } from "./repeat.ts";
import { installCanvasCards } from "./canvas-card.ts";
import { ADD_KEY, DEFAULT_SETTINGS, MOVE_KEY, type CanvasPensumSettings, CanvasPensumSettingTab } from "./settings.ts";
import { DONE_ID, INBOX_ID, LATER_ID, type Home, type Layout, type SyncOptions, type SyncResult, addMapZone, addZone, balanceZoneMaps, linkZonesTo, moveMapZone, moveToZone, subtrees, syncDesk, zonesOrbitInbox } from "./sync.ts";
import { type GlideNode, glide, motionHooks, settle } from "./motion.ts";
import { computeZones } from "./zones.ts";

/** The parts of Obsidian's (undocumented) canvas view we rely on. Always feature-checked. */
interface LiveCanvas {
	getData(): CanvasData;
	setData(data: CanvasData): void;
	requestSave(): void;
	selection?: Set<{ id: string }>;
	nodes?: Map<string, LiveNode>;
	isDragging?: boolean;
	zoomToBbox?(box: BBox): void;
	panIntoView?(box: BBox): void;
	selectOnly?(node: LiveNode): void;
	edges?: Map<string, unknown>;
	removeEdge?(edge: unknown): void;
	wrapperEl?: HTMLElement;
}

/** A small temple with a tick: the Pensatorium as a place. Drawn on a 24-unit grid, edge to edge like Obsidian's own icons, scaled to its 100. */
const PENSATORIUM_ICON = "pensatorium";
const PENSATORIUM_SVG =
	'<g transform="scale(4.1667)" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
	'<path d="M1.2 8.95 12 2.35l10.8 6.6"/><path d="M3 8.95h18"/><path d="M5.4 12.55v6.6M18.6 12.55v6.6"/>' +
	'<path d="M1.8 22.15h20.4"/><path d="m9 15.8 2.16 2.16 4.08-4.32"/></g>';

const GUIDE_ID = "pensum-guide";
const SCRATCH_ID = "pensum-scratch";

/** The card that explains the Pensatorium, put on a new one. Plain text: the user can edit or delete it. */
function guideText(addTask: string, moveToZone: string): string {
	const key = (keys: string) => (keys ? ` (${keys})` : "");
	return [
		"## Welcome to the Pensatorium",
		"",
		"Every note with open tasks (`- [ ]`) lands here as a card. The cards are the notes themselves: tick and edit them right here.",
		"",
		"- **Inbox**: new cards arrive there. Drag them wherever you like.",
		`- **Zones**: named groups, like *Today* or *Waiting*. Select cards and use *Move to zone…*${key(moveToZone)}; type a new name to create a zone. A zone wraps its cards and gives them its colour.`,
		"- **Zone map**: zones joined to the Inbox by arrows sit around it, evenly spaced, and make room for each other as they grow. Select a zone and press Shift+Tab for a zone beside it, Shift+Enter for one below it; Alt+Up / Alt+Down move it round the Inbox.",
		"- **🛫 Later**: a note whose open tasks all start on a day still to come (`🛫 2027-11-10`) waits there, soonest first, and comes back to the Inbox on that day. *Remind me…* in a card's menu writes such a task.",
		"- **Done**: when a note has no open tasks left, its card turns green and moves there. Delete cards from Done freely: the notes stay.",
		`- **New task**: *Add task to a note*${key(addTask)}, or the button among the canvas controls. Pick a note and type.`,
		"- **Arrows**: cards joined by arrows travel together.",
		"",
		"The keys are also in the canvas help (the **?** among the canvas controls). Delete this card when you no longer need it.",
	].join("\n");
}

interface LiveNode {
	isEditing?: boolean;
	file?: TFile;
	startEditing?(): void;
	getBBox?(): BBox;
	/** The embedded note, once the card is on screen: its text as loaded, and its editor while editing. */
	child?: { editor?: Editor; text?: string } | null;
	moveAndResize?(rect: { x: number; y: number; width: number; height: number }): void;
	setColor?(color: string): void;
	/** Drops the card's content; render() makes it again. */
	unloadChild?(): void;
	/** File cards: the section shown ("#Tasks"), and where the content is drawn. */
	subpath?: string;
	contentEl?: HTMLElement;
	/** Groups: open the label for typing (once the node is attached and rendered). */
	focusLabel?(): void;
	labelEl?: HTMLElement;
	attach?(): void;
	render?(): void;
	blur?(): void;
}

/** The canvas data, with any glide finished first: half-way through one, positions are not real yet. */
function dataOf(live: LiveCanvas): CanvasData {
	settle();
	return live.getData();
}

type BBox = { minX: number; minY: number; maxX: number; maxY: number };

/** Something went wrong: the details to the console, a short word to the user. */
function fail(what: string, e: unknown) {
	console.error("Canvas Pensum", e);
	new Notice(`Canvas Pensum: could not ${what} (see console).`);
}

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/**
 * Updates an open canvas. Position, size and colour changes go node by node, which does not
 * disturb a card being typed in. Anything bigger reloads the canvas data, so it waits until
 * nobody is typing. Returns false when the change has to be retried later.
 */
function applyLive(live: LiveCanvas, next: CanvasData): boolean {
	if (live.isDragging) return false;
	const current = dataOf(live);
	const rest = ({ x, y, width, height, color, ...other }: CanvasNode) => JSON.stringify(other);
	const nodes = live.nodes;
	const light =
		!!nodes &&
		current.nodes.length === next.nodes.length &&
		JSON.stringify(current.edges) === JSON.stringify(next.edges) &&
		next.nodes.every((n, i) => {
			const c = current.nodes[i];
			const node = nodes.get(n.id);
			return c.id === n.id && rest(c) === rest(n) && !!node?.moveAndResize && !!node.setColor;
		});
	if (light && nodes) {
		next.nodes.forEach((n, i) => {
			const c = current.nodes[i];
			const node = nodes.get(n.id) as LiveNode;
			if (c.x !== n.x || c.y !== n.y || c.width !== n.width || c.height !== n.height) {
				// Glides when the setting allows it (motion.ts); otherwise a plain move.
				glide(node as unknown as GlideNode, { x: c.x, y: c.y, width: c.width, height: c.height }, { x: n.x, y: n.y, width: n.width, height: n.height });
			}
			if (c.color !== n.color) node.setColor?.(n.color ?? "");
		});
	} else {
		if ([...(nodes?.values() ?? [])].some((n) => n.isEditing)) return false;
		// setData keeps the arrows it already has in their old order, and the order of the arrows
		// between zones is the order of the zone map: when it changes, take them out first.
		const nextIds = new Set(next.edges.map((e) => e.id));
		const both = new Set(current.edges.map((e) => e.id).filter((id) => nextIds.has(id)));
		const order = (edges: CanvasData["edges"]) => edges.filter((e) => both.has(e.id)).map((e) => e.id).join();
		if (live.edges && live.removeEdge && order(current.edges) !== order(next.edges)) {
			for (const [id, edge] of [...live.edges]) if (nextIds.has(id)) live.removeEdge(edge);
		}
		live.setData(next);
	}
	live.requestSave();
	return true;
}

/** Undocumented workspace events fired by the canvas for its context menus. */
type CanvasMenuEvents = {
	on(name: "canvas:node-menu", cb: (menu: Menu, node: { id: string; canvas?: unknown; file?: unknown }) => void): EventRef;
	on(name: "canvas:selection-menu", cb: (menu: Menu, canvas: unknown) => void): EventRef;
	on(name: string, cb: () => void): EventRef;
};

export default class CanvasPensumPlugin extends Plugin {
	settings: CanvasPensumSettings = DEFAULT_SETTINGS;
	/** Notes with a task being written in their card: kept on the desk even while the task is still empty. */
	private capturing = new Map<string, number>();
	/** Which zone each card was in at the last sync, so a zone dropped over another doesn't take its cards. */
	private homes?: Map<string, Home>;
	/** Re-run the sync shortly (the desk changed, or an update had to wait). */
	private syncSoon = debounce(() => this.sync(false), 1000, true);
	/** Tasks read from other canvases, by modification time. */
	private canvasCache: CanvasCache = new Map();
	/** Tasks read from notes, by modification time. */
	private noteCache: NoteCache = new Map();
	/**
	 * Up to 0.18 cards were coloured red/orange by due date. Those colours are taken back once,
	 * at the first sync, so they don't stay as if picked by hand.
	 */
	private clearDueColors = false;
	/** Pensatorium views already watched for cards being drawn (see `watchDesk`). */
	private watched = new WeakSet<HTMLElement>();

	async onload() {
		const saved = ((await this.loadData()) ?? {}) as Partial<CanvasPensumSettings> & { colorByDue?: boolean };
		if ("colorByDue" in saved) {
			this.clearDueColors = saved.colorByDue !== false;
			delete saved.colorByDue;
		}
		this.settings = { ...DEFAULT_SETTINGS, ...saved };
		this.addSettingTab(new CanvasPensumSettingTab(this.app, this));
		const reduced = (this.app.workspace.containerEl.ownerDocument.defaultView ?? window).matchMedia?.("(prefers-reduced-motion: reduce)");
		motionHooks.enabled = (canvas) => this.settings.animate && !reduced?.matches && !!canvas.canvasEl?.isShown();

		addIcon(PENSATORIUM_ICON, PENSATORIUM_SVG);
		this.addRibbonIcon(PENSATORIUM_ICON, "Open Pensatorium", () => this.openDesk());
		this.addCommand({ id: "open-desk", name: "Open Pensatorium", icon: PENSATORIUM_ICON, callback: () => this.openDesk() });
		this.addCommand({ id: "sync-desk", name: "Sync Pensatorium now", callback: () => this.sync(true) });
		this.addCommand({ id: "add-task", name: "Add task to the scratch note", callback: () => this.addTask() });
		this.addCommand({ id: "add-scratch", name: "Add the scratch note card", callback: () => this.addScratch() });
		this.addCommand({
			id: "add-task-to-note",
			name: "Add task to a note",
			icon: "list-plus",
			// No default hotkey (Obsidian asks plugins not to set any): the key works on every canvas
			// through the view's own scope, and the settings offer to bind it everywhere.
			callback: () => this.addTaskToNote(),
		});
		this.addCommand({
			id: "remind-me",
			name: "Remind me…",
			icon: "plane-takeoff",
			callback: () => new NotePicker(this.app, this.selectedNote(), (pick) => this.remindIn(pick)).open(),
		});
		this.addCommand({
			id: "remind-me-task",
			name: "Remind me: this task",
			icon: "plane-takeoff",
			// Inside the editor, notes and canvas cards alike. No default key: bind one in Hotkeys.
			editorCallback: (editor) => this.remindLine(editor),
		});
		// Done dates. In an editor (a note, a card being written in), in the same edit as the tick:
		// at once, one undo, and no "changed outside" merge. Elsewhere (reading view, a card on the
		// Pensatorium, Pensum's canvas cards) the file is written first: the date follows right after.
		this.registerEditorExtension(
			doneFilter(() => (this.settings.doneDate ? moment().format("YYYY-MM-DD") : null)),
		);
		this.registerEvent(
			this.app.vault.on("modify", (file) => {
				if (this.settings.doneDate && file instanceof TFile) void this.stampNow(file);
			}),
		);
		this.addCommand({
			id: "send-to-note",
			name: "Send to note…",
			icon: "send",
			// The line under the cursor, or the selected lines. Alt+M while writing (below).
			editorCallback: (editor, ctx) => this.sendToNote(editor, ctx.file ?? null),
		});
		// Alt+R while writing, in every editor (notes, canvas cards): the same, without a hotkey to set.
		// By the physical key, so it works whatever Alt+R types on the keyboard (® on a Mac).
		this.registerEditorExtension(
			EditorView.domEventHandlers({
				keydown: (evt, view) => {
					if (!evt.altKey || evt.metaKey || evt.ctrlKey || evt.shiftKey || evt.isComposing) return false;
					const remind = evt.code === "KeyR" && this.settings.remindKey;
					const send = evt.code === "KeyM" && this.settings.sendKey;
					if (!remind && !send) return false;
					const info = view.state.field(editorInfoField, false);
					const editor = info?.editor ?? this.app.workspace.activeEditor?.editor;
					if (!editor) return false;
					evt.preventDefault();
					if (remind) void this.remindLine(editor);
					else void this.sendToNote(editor, info?.file ?? this.app.workspace.activeEditor?.file ?? null);
					return true;
				},
			}),
		);
		this.addCommand({
			id: "postpone",
			name: "Postpone the selected cards",
			icon: "calendar-clock",
			checkCallback: (checking) => {
				const notes = this.settings.laterZone && this.deskIsActive() ? this.notesOf(this.selectedIds()) : [];
				if (!notes.length) return false;
				if (!checking) void this.postpone(notes);
				return true;
			},
		});
		this.addCommand({ id: "add-guide", name: "Add the guide card", callback: () => this.addGuide() });
		this.addCommand({ id: "new-zone", name: "New zone", callback: () => this.newZone() });
		this.addCommand({ id: "arrange-zones", name: "Arrange zones around Inbox", callback: () => this.arrangeZones() });
		this.addCommand({
			id: "move-to-zone",
			name: "Move selected cards to zone",
			// If the user binds the same hotkey to this command and to Canvas Arbor's, Obsidian runs
			// only the first of the two, even where it does not apply: so each hands over to the other.
			checkCallback: (checking) => this.zoneCommand(checking) || (!checking && !!this.arbor()?.zoneCommand?.(false)),
		});

		const events = this.app.workspace as unknown as CanvasMenuEvents;
		const addMenuItem = (menu: Menu, ids: string[]) => {
			menu.addItem((item) =>
				item
					.setTitle("Move to zone…")
					.setIcon("folder-input")
					.onClick(() => this.moveToZone(ids)),
			);
			const notes = this.notesOf(ids);
			if (!notes.length || !this.settings.laterZone) return;
			menu.addItem((item) =>
				item
					.setTitle("Postpone…")
					.setIcon("calendar-clock")
					.onClick(() => this.postpone(notes)),
			);
		};
		this.registerEvent(
			events.on("canvas:node-menu", (menu, node) => {
				if (!node?.id || node.canvas !== this.liveCanvas(this.deskPath())) return;
				const note = node.file;
				if (note instanceof TFile && note.extension === "md") {
					menu.addItem((item) =>
						item
							.setTitle("Add task to this note")
							.setIcon("list-plus")
							.onClick(() => this.captureTo(note, true)),
					);
					menu.addItem((item) =>
						item
							.setTitle("Remind me…")
							.setIcon("plane-takeoff")
							.onClick(() => this.remindIn(note)),
					);
				}
				addMenuItem(menu, [node.id]);
			}),
		);
		this.registerEvent(
			events.on("canvas:selection-menu", (menu, canvas) => {
				if (canvas === this.liveCanvas(this.deskPath())) addMenuItem(menu, this.selectedIds());
			}),
		);

		// Shift+Tab / Shift+Enter on a selected zone of the Pensatorium: a new zone in the map.
		// A key or a click while cards glide: finish the glide first, so nothing starts from half-way.
		const listenKeys = (win: Window) => {
			this.registerDomEvent(win, "pointerdown", () => settle(), { capture: true });
			this.registerDomEvent(win, "keydown", (evt) => (settle(), this.onZoneKey(evt)), { capture: true });
		};
		// The real window: the global `window` a plugin sees may be another object, to which Obsidian
		// forwards key events but not pointer events (seen in Obsidian 1.15). See CLAUDE.md.
		const appWin = this.app.workspace.containerEl.win;
		listenKeys(appWin);
		this.registerEvent(this.app.workspace.on("window-open", (_w, win) => listenKeys(win)));

		const autoSync = debounce(() => this.settings.autoSync && this.sync(false), 2000, true);
		const watchHelp = (win: Window) => this.register(watchCanvasHelp(win.document, "pensum-help", "Canvas Pensum", () => this.helpRows()));
		watchHelp(appWin);
		this.registerEvent(this.app.workspace.on("window-open", (_w, win) => watchHelp(win)));

		// A button for it among the canvas controls, on the Pensatorium only.
		this.registerEvent(
			this.app.workspace.on("layout-change", () => {
				this.addCanvasButton();
				this.watchDesk();
			}),
		);
		this.register(() => this.markSectionCards(true));
		this.register(() => this.app.workspace.containerEl.ownerDocument.querySelectorAll(".pensum-controls").forEach((el) => el.remove()));
		this.register(() => this.releaseCanvasKeys());

		// Wait for the layout: before that, the cache fires "changed" for every file in the vault.
		this.app.workspace.onLayoutReady(() => {
			// Up to 0.21 the capture note was Inbox.md by default; never used, it becomes the scratch note.
			if (this.settings.captureNote === "Inbox.md" && !this.app.vault.getAbstractFileByPath("Inbox.md")) {
				this.settings.captureNote = DEFAULT_SETTINGS.captureNote;
				void this.saveSettings();
			}
			this.addCanvasButton();
			// Canvases on the Pensatorium show their tasks below their picture.
			const restore = installCanvasCards(this.app, {
				wants: (sourcePath) => this.settings.includeCanvases && sourcePath === this.deskPath(),
				preview: () => this.settings.canvasPreview,
				liveCanvas: (path) => this.liveCanvas(path),
			});
			this.watchDesk();
			if (restore) {
				this.redrawCanvasCards();
				this.register(() => {
					restore();
					this.redrawCanvasCards();
				});
			}
			this.registerEvent(this.app.metadataCache.on("changed", autoSync));
			this.registerEvent(this.app.vault.on("delete", autoSync));
			// Cards in Later come back on their day, even if no file changes.
			this.registerInterval(window.setInterval(autoSync, 60 * 60 * 1000));
			this.registerEvent(
				this.app.vault.on("modify", (file) => {
					// A card was dragged or resized, a zone recoloured: re-apply the zone rules.
					if (file.path === this.deskPath()) this.syncSoon();
					// Another canvas: its text cards may have gained or closed a task.
					else if (file instanceof TFile && file.extension === "canvas" && this.settings.includeCanvases) autoSync();
				}),
			);
			this.registerEvent(
				this.app.vault.on("rename", (file) => {
					if (file instanceof TFile && file.extension === "canvas" && this.settings.includeCanvases) autoSync();
				}),
			);
		});
	}

	/** The canvases setting changed: redraw their cards and add or drop them. */
	canvasPreviewChanged() {
		this.redrawCanvasCards();
	}

	canvasesChanged() {
		this.redrawCanvasCards();
		void this.sync(false);
	}

	/** The task section setting changed: cards follow it at the next sync. */
	sectionChanged() {
		this.syncSoon();
	}

	/** The task section, when set: how cards link to it, and which notes have it. */
	private taskSection(): SyncOptions["section"] {
		const section = parseSection(this.settings.taskSection);
		if (!section) return undefined;
		return {
			subpath: sectionSubpath(section),
			// Only when every task is in it: a task elsewhere would be hidden on the card.
			has: (path) => {
				const file = this.app.vault.getAbstractFileByPath(path);
				const meta = file instanceof TFile ? this.app.metadataCache.getFileCache(file) : null;
				const headings = (meta?.headings ?? []).map((h) => ({ level: h.level, heading: h.heading, line: h.position.start.line }));
				const tasks = (meta?.listItems ?? []).filter((i) => i.task !== undefined).map((i) => i.position.start.line);
				return tasksInSection(headings, tasks, section);
			},
		};
	}

	/**
	 * A card that shows the task section would open with the section's heading, not the note's
	 * name: it gets the note's name as its title instead (styles.css), drawn like the title of
	 * a card that shows the whole note, and the section's heading is hidden.
	 */
	private markSectionCards(clear = false) {
		const nodes = this.liveCanvas(this.deskPath())?.nodes;
		if (!nodes) return;
		const section = clear ? null : parseSection(this.settings.taskSection);
		const subpath = section ? sectionSubpath(section) : null;
		for (const node of nodes.values()) {
			const el = node.contentEl;
			if (!el) continue;
			if (section && node.file?.extension === "md" && node.subpath === subpath) {
				const title = JSON.stringify(node.file.basename);
				if (el.style.getPropertyValue("--pensum-title") !== title) el.style.setProperty("--pensum-title", title);
				if (el.getAttribute("data-pensum-section") !== String(section.level)) el.setAttribute("data-pensum-section", String(section.level));
			} else if (el.hasAttribute("data-pensum-section")) {
				el.removeAttribute("data-pensum-section");
				el.style.removeProperty("--pensum-title");
			}
		}
	}

	/** Canvas draws cards as they come into view: mark the new ones as they appear. */
	private watchDesk() {
		const el = this.liveCanvas(this.deskPath())?.wrapperEl;
		if (el && !this.watched.has(el)) {
			this.watched.add(el);
			let queued = false;
			const observer = new MutationObserver(() => {
				if (queued) return;
				queued = true;
				(el.ownerDocument.defaultView ?? window).requestAnimationFrame(() => {
					queued = false;
					this.markSectionCards();
				});
			});
			observer.observe(el, { childList: true, subtree: true });
			this.register(() => observer.disconnect());
		}
		this.markSectionCards();
	}

	/** Makes Canvas draw the canvas cards on the Pensatorium again (ours or its own, as the setting says). */
	private redrawCanvasCards() {
		for (const node of this.liveCanvas(this.deskPath())?.nodes?.values() ?? []) {
			if (node.file?.extension !== "canvas" || !node.unloadChild || !node.render) continue;
			node.unloadChild();
			node.render();
		}
	}

	/**
	 * For other plugins (Canvas Arbor): true when this canvas is the Pensatorium, whose zones
	 * Canvas Pensum looks after. Whoever else handles zones should leave that canvas alone.
	 */
	ownsCanvas(path: string): boolean {
		return path === this.deskPath();
	}

	/** "Move selected cards to zone" on the Pensatorium. Public so Canvas Arbor can hand the key over. */
	zoneCommand(checking: boolean): boolean {
		if (!this.deskIsActive()) return false;
		const ids = this.selectedIds();
		if (!ids.length) return false;
		if (!checking) this.moveToZone(ids);
		return true;
	}

	/** The Pensatorium is the canvas in front, not merely open in another tab. */
	private deskIsActive(): boolean {
		const active = this.app.workspace.getActiveViewOfType(ItemView) as (ItemView & { file?: TFile }) | null;
		return active?.file?.path === this.deskPath() && !!this.liveCanvas(this.deskPath());
	}

	/** The canvas key for "Move to zone", when it is on and applies here. Public for Canvas Arbor, as above. */
	zoneKey(): boolean {
		return this.settings.canvasKeys && this.zoneCommand(false);
	}

	private arbor(): { zoneCommand?(checking: boolean): boolean; zoneKey?(): boolean } | undefined {
		type Other = { zoneCommand?(checking: boolean): boolean; zoneKey?(): boolean };
		type Plugins = { plugins?: { plugins?: Record<string, Other | undefined> } };
		return (this.app as unknown as Plugins).plugins?.plugins?.["canvas-arbor"];
	}

	async saveSettings() {
		await this.saveData(this.settings);
		this.claimCanvasKeys();
	}

	private deskPath(): string {
		const path = normalizePath(this.settings.deskPath);
		return path.endsWith(".canvas") ? path : path + ".canvas";
	}

	/** Creates the folder a new file at `path` goes in, if it isn't there. */
	private async ensureFolderOf(path: string) {
		const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
		if (folder && !this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
	}

	private async getDesk(create: boolean): Promise<TFile | null> {
		const path = this.deskPath();
		const existing = this.app.vault.getAbstractFileByPath(path);
		if (existing instanceof TFile) return existing;
		if (!create) return null;
		await this.ensureFolderOf(path);
		// A new Pensatorium starts with a card that explains it, and the scratch note beside it.
		const data: CanvasData = { nodes: [this.guideNode({ nodes: [], edges: [] })], edges: [] };
		const scratch = await this.scratchNode(data);
		if (scratch) data.nodes.push(scratch);
		return this.app.vault.create(path, serializeCanvas(data));
	}

	private async openDesk() {
		try {
			const desk = await this.sync(true);
			if (desk) await this.app.workspace.getLeaf(false).openFile(desk);
		} catch (e) {
			fail("open the Pensatorium", e);
		}
	}

	/** If the desk is open in a canvas view, edit it through the view so unsaved moves are not lost. */
	private liveCanvas(path: string): LiveCanvas | null {
		for (const leaf of this.app.workspace.getLeavesOfType("canvas")) {
			const view = leaf.view as unknown as { file?: TFile; canvas?: Partial<LiveCanvas> };
			const c = view.canvas;
			if (view.file?.path === path && c?.getData && c.setData && c.requestSave) return c as LiveCanvas;
		}
		return null;
	}

	private keysOf(command: string, canvasKey: string[]): string {
		return this.keysFor(command, canvasKey).map(keyText).join(" / ");
	}

	/** The guide card, placed above everything already on the canvas. */
	private guideNode(data: CanvasData): CanvasNode {
		const width = 520;
		const height = 560;
		const nodes = data.nodes;
		return {
			id: GUIDE_ID,
			type: "text",
			text: guideText(this.keysOf("add-task-to-note", ADD_KEY), this.keysOf("move-to-zone", MOVE_KEY)),
			x: nodes.length ? Math.min(...nodes.map((n) => n.x)) : 0,
			y: (nodes.length ? Math.min(...nodes.map((n) => n.y)) : 0) - height - 160,
			width,
			height,
		};
	}

	private scratchPath(): string {
		return normalizePath(this.settings.captureNote.replace(/(\.md)?$/, ".md"));
	}

	/** The scratch note's card (the note made if missing), to the left of everything; null if it can't be. */
	private async scratchNode(data: CanvasData): Promise<CanvasNode | null> {
		const path = this.scratchPath();
		if (!(this.app.vault.getAbstractFileByPath(path) instanceof TFile)) {
			await this.ensureFolderOf(path);
			await this.app.vault.create(path, "");
		}
		const nodes = data.nodes;
		const { cardWidth: width, cardHeight } = this.layout();
		const height = cardHeight * 1.5;
		return {
			id: SCRATCH_ID,
			type: "file",
			file: path,
			x: (nodes.length ? Math.min(...nodes.map((n) => n.x)) : 0) - width - 160,
			y: nodes.length ? Math.min(...nodes.map((n) => n.y)) : 0,
			width,
			height,
		};
	}

	private async addScratch() {
		try {
			const desk = await this.getDesk(true);
			if (!desk) return;
			const path = this.scratchPath();
			let node: CanvasNode | null = null;
			const live = this.liveCanvas(desk.path);
			const current = live ? live.getData() : parseCanvas(await this.app.vault.read(desk));
			if (!current.nodes.some((n) => n.type === "file" && n.file === path)) node = await this.scratchNode(current);
			if (node) {
				const add = node;
				await this.editDesk(desk, (data) => (data.nodes.some((n) => n.type === "file" && n.file === path) ? null : { ...data, nodes: [...data.nodes, add] }));
			}
			const card = this.liveCanvas(desk.path)?.nodes && [...this.liveCanvas(desk.path)!.nodes!.values()].find((n) => n.file?.path === path);
			const box = card?.getBBox?.();
			if (box) this.liveCanvas(desk.path)?.zoomToBbox?.(box);
		} catch (e) {
			fail("add the scratch note card", e);
		}
	}

	private async addGuide() {
		const desk = await this.getDesk(true);
		if (!desk) return;
		await this.editDesk(desk, (data) => (data.nodes.some((n) => n.id === GUIDE_ID) ? null : { ...data, nodes: [...data.nodes, this.guideNode(data)] }));
		const guide = this.liveCanvas(desk.path)?.nodes?.get(GUIDE_ID)?.getBBox?.();
		if (guide) this.liveCanvas(desk.path)?.zoomToBbox?.(guide);
	}

	/** Our keys, for the canvas help: adding a task works on any canvas, zones are the Pensatorium's. */
	private helpRows(): HelpRow[] {
		const rows: HelpRow[] = [{ label: "Add task to a note", keys: this.keysFor("add-task-to-note", ADD_KEY) }];
		if (this.deskIsActive()) {
			rows.push({
				label: "Move the selected cards to a zone (a new name creates it)",
				keys: this.keysFor("move-to-zone", MOVE_KEY),
			});
			rows.push({ label: "New zone beside the selected zone", keys: [["Shift", "Tab"]] });
			rows.push({ label: "New zone below the selected zone", keys: [["Shift", "Enter"]] });
			rows.push({ label: "Move the selected zone up or down; round the Inbox at the top and bottom", keys: [["Alt", "↑ ↓"]] });
		}
		return rows;
	}

	/** Applies `edit` to the desk; `edit` returns null to leave it untouched. */
	private async editDesk(desk: TFile, edit: (data: CanvasData) => CanvasData | null): Promise<void> {
		const live = this.liveCanvas(desk.path);
		if (live) {
			const next = edit(dataOf(live));
			if (next && !applyLive(live, next)) this.syncSoon(); // busy: try again in a moment
		} else {
			await this.app.vault.process(desk, (raw) => {
				const next = edit(parseCanvas(raw));
				return next ? serializeCanvas(next) : raw;
			});
		}
	}

	private layout(): Layout {
		const { cardWidth, cardHeight, columns } = this.settings;
		return { cardWidth, cardHeight, columns, gap: 40 };
	}

	private selectedIds(): string[] {
		const selection = this.liveCanvas(this.deskPath())?.selection;
		return selection ? [...selection].map((n) => n.id).filter(Boolean) : [];
	}

	private async newZone() {
		try {
			const zone = await promptZone(this.app);
			if (!zone) return;
			const desk = await this.getDesk(true);
			if (!desk) return;
			let created: CanvasNode | undefined;
			await this.editDesk(desk, (data) => {
				const result = this.addZoneTo(data, zone);
				created = result.zone;
				return result.data;
			});
			if (created) {
				const { x, y, width, height } = created;
				this.liveCanvas(desk.path)?.zoomToBbox?.({ minX: x, minY: y, maxX: x + width, maxY: y + height });
			}
			new Notice(`Zone “${zone.label}” added.`);
		} catch (e) {
			fail("add the zone", e);
		}
	}

	/** A new zone: joined to the Inbox when the zones orbit it, else beside it. */
	private addZoneTo(data: CanvasData, zone: { label: string; color?: string }): { data: CanvasData; zone: CanvasNode } {
		const layout = this.layout();
		const mapped = zonesOrbitInbox(data) ? addMapZone(data, INBOX_ID, "child", layout, zone) : null;
		return mapped ?? addZone(data, zone, layout, { anchorId: INBOX_ID });
	}

	/**
	 * Joins every zone to the Inbox with an arrow, so they all sit around it, and evens out the two
	 * sides (from five zones on), as Canvas Arbor's Tidy does with a mind map.
	 */
	private async arrangeZones() {
		const desk = await this.getDesk(true);
		if (!desk) return;
		let linked = false;
		await this.editDesk(desk, (data) => {
			let next = linkZonesTo(data, INBOX_ID);
			// Not Later: it floats on its own.
			if (next) next.edges = next.edges.filter((e) => e.toNode !== LATER_ID);
			if (next && next.edges.length === data.edges.length) next = null;
			linked = !!next;
			const out = next ?? structuredClone(data);
			const before = JSON.stringify(out);
			balanceZoneMaps(out, this.layout());
			return next || JSON.stringify(out) !== before ? out : null;
		});
		await this.sync(false);
		new Notice(linked ? "Zones arranged around the Inbox." : "The zones around the Inbox are in order.");
	}

	/**
	 * On the Pensatorium, with one zone selected: Shift+Tab adds a zone beside it (its child in the
	 * map), Shift+Enter one below it (its sibling); the new zone is selected with its name open for
	 * typing. Alt+Up / Alt+Down move the zone one step, round the Inbox at the top and bottom.
	 */
	private onZoneKey(evt: KeyboardEvent) {
		if (evt.defaultPrevented || evt.isComposing || evt.ctrlKey || evt.metaKey) return;
		const arrow = { ArrowUp: "up", ArrowDown: "down" }[evt.key] as "up" | "down" | undefined;
		const add = evt.shiftKey && !evt.altKey && (evt.key === "Tab" || evt.key === "Enter");
		const move = evt.altKey && !evt.shiftKey && !!arrow;
		if (!add && !move) return;
		if (!this.deskIsActive()) return;
		const live = this.liveCanvas(this.deskPath());
		const selection = live?.selection;
		if (!live || selection?.size !== 1) return;
		const [picked] = selection;
		const from = dataOf(live).nodes.find((n) => n.id === picked.id);
		if (from?.type !== "group") return;
		const target = evt.target as HTMLElement | null;
		if (target?.closest("input, textarea, [contenteditable='true']")) return;
		const doc = target?.ownerDocument ?? activeDocument;
		if (doc.querySelector(".modal-container, .suggestion-container, .menu")) return;
		if (move && arrow) {
			const next = moveMapZone(dataOf(live), from.id, arrow, this.layout());
			evt.preventDefault();
			evt.stopPropagation();
			if (next && !applyLive(live, next)) this.syncSoon();
			return;
		}
		evt.preventDefault();
		evt.stopPropagation();
		void this.addMapZoneFrom(from.id, evt.key === "Tab" ? "child" : "sibling");
	}

	private async addMapZoneFrom(fromId: string, kind: "child" | "sibling") {
		try {
			const desk = await this.getDesk(false);
			if (!desk) return;
			// A card left in edit mode (Esc keeps it so) would hold the change back: close it.
			for (const n of this.liveCanvas(desk.path)?.nodes?.values() ?? []) if (n.isEditing) n.blur?.();
			let created: string | undefined;
			await this.editDesk(desk, (data) => {
				const result = addMapZone(data, fromId, kind, this.layout());
				created = result?.zone.id;
				return result?.data ?? null;
			});
			const live = this.liveCanvas(desk.path);
			const node = created ? live?.nodes?.get(created) : undefined;
			if (!live || !node) return;
			const box = node.getBBox?.();
			if (box) live.panIntoView?.(box);
			live.selectOnly?.(node);
			// As Canvas does for a group it creates: attach and render it, then open its label.
			const focus = (zone: LiveNode) => {
				zone.attach?.();
				zone.render?.();
				zone.focusLabel?.();
			};
			focus(node);
			// Not open after all (a sync redrew the canvas a moment later): try once more.
			const id = created ?? "";
			window.setTimeout(() => {
				const again = live.nodes?.get(id);
				const label = again?.labelEl;
				if (again && label && label.ownerDocument.activeElement !== label) {
					live.selectOnly?.(again);
					focus(again);
				}
			}, 150);
		} catch (e) {
			fail("add the zone", e);
		}
	}

	private moveToZone(ids: string[]) {
		const live = this.liveCanvas(this.deskPath());
		if (!live || !ids.length) return;
		const zones = dataOf(live)
			.nodes.filter((n) => n.type === "group" && n.id !== DONE_ID && typeof n.label === "string" && n.label.trim());
		new ZonePicker(this.app, zones, async (pick) => {
			try {
				const desk = await this.getDesk(false);
				if (!desk) return;
				await this.editDesk(desk, (data) => {
					// The moved cards, with what hangs off them, belong to that zone now, whatever it overlaps.
					const keep = (zoneId: string) => {
						this.homes ??= new Map();
						const subtree = subtrees(data);
						for (const id of ids) {
							const card = data.nodes.find((n) => n.id === id && n.type !== "group");
							for (const n of card ? subtree(card) : []) this.homes.set(n.id, { zone: zoneId });
						}
					};
					if (typeof pick !== "string") {
						keep(pick.id);
						return moveToZone(data, ids, pick.id, this.layout());
					}
					const created = this.addZoneTo(data, { label: pick });
					keep(created.zone.id);
					return moveToZone(created.data, ids, created.zone.id, this.layout()) ?? created.data;
				});
				await this.sync(false); // zone colour, zone property
			} catch (e) {
				fail("move the cards", e);
			}
		}).open();
	}

	/** The last sync asked for, and the automatic one still waiting its turn, if any. */
	private lastSync: Promise<unknown> = Promise.resolve();
	private waitingSync: Promise<TFile | null> | null = null;

	/**
	 * `manual` = triggered by the user: creates the desk if missing and reports what changed.
	 * One at a time: two at once would start from the same positions and undo each other. An
	 * automatic sync that hasn't started yet serves everyone who asks for one meanwhile.
	 */
	sync(manual: boolean): Promise<TFile | null> {
		if (!manual && this.waitingSync) return this.waitingSync;
		const run: Promise<TFile | null> = this.lastSync.then(() => {
			if (this.waitingSync === run) this.waitingSync = null;
			return this.runSync(manual);
		});
		if (!manual) this.waitingSync = run;
		this.lastSync = run.catch(() => undefined); // a failed one doesn't stop the next
		return run;
	}

	private async runSync(manual: boolean): Promise<TFile | null> {
		const desk = await this.getDesk(manual);
		if (!desk) return null;

		const today = moment().format("YYYY-MM-DD");
		const stamps: Stamps | undefined = this.settings.doneDate ? new Map() : undefined;
		const notes = await scanVault(this.app, this.settings, this.noteCache, stamps, today);
		if (this.settings.includeCanvases) notes.push(...(await scanCanvases(this.app, this.settings, desk.path, this.canvasCache, stamps, today)));
		if (stamps?.size) await this.writeDoneDates(stamps);
		for (const [path, until] of this.capturing) {
			const note = notes.find((n) => n.path === path);
			if ((note && note.open > 0) || Date.now() > until) this.capturing.delete(path);
			else if (note) note.open = 1;
			else notes.push({ path, open: 1, done: 0 });
		}
		const keepFrom = moment().startOf("day").subtract(this.settings.doneDays, "days");
		const run = (data: CanvasData) =>
			syncDesk(data, notes, {
				...this.layout(),
				inboxLabel: "Inbox",
				doneLabel: "Done",
				growZones: this.settings.growZones,
				pinned: this.selectedIds(),
				stay: this.homes,
				inheritZoneColor: this.settings.inheritZoneColor,
				onComplete: this.settings.onComplete,
				doneColor: "4",
				scratch: this.scratchPath(),
				clearDone: this.settings.doneDays > 0 ? { day: keepFrom.format("YYYY-MM-DD"), ms: keepFrom.valueOf() } : undefined,
				later: this.settings.laterZone ? { label: "🛫 Later", today, color: "5" } : undefined, // cyan, like the plane
				formerColors: this.clearDueColors ? ["1", "2"] : undefined,
				exists: (p) => this.app.vault.getAbstractFileByPath(p) instanceof TFile,
				section: this.taskSection(),
			});

		let result: SyncResult | undefined;
		await this.editDesk(desk, (data) => {
			result = run(data);
			return result.changed ? result.data : null;
		});
		if (!result) return desk;
		if (this.clearDueColors) {
			this.clearDueColors = false;
			await this.saveData(this.settings); // without the old setting: done once
		}
		if (result.homes) this.homes = result.homes;

		this.watchDesk();
		if (this.settings.writeZones) await this.writeZones(result.data);
		if (manual) {
			const { added, completed, removed } = result;
			new Notice(
				result.changed
					? `Pensatorium: ${added.length} new, ${completed.length} completed, ${removed.length} removed.`
					: "Pensatorium is up to date.",
			);
		}
		return desk;
	}

	/** Keys registered on canvas views, per view, so they can be given back. */
	private viewKeys = new Map<{ scope?: Scope | null }, KeymapEventHandler[]>();

	private releaseCanvasKeys() {
		for (const [view, handlers] of this.viewKeys) for (const handler of handlers) view.scope?.unregister(handler);
		this.viewKeys.clear();
	}

	/**
	 * Our keys live on each canvas view's own scope, not among Obsidian's global hotkeys: they
	 * only exist while a canvas is in front, so they can't clash with keys used elsewhere.
	 * A scope runs only the first handler registered for a key. Canvas Arbor registers the same
	 * "Move to zone" key, so whichever of the two gets it hands over to the other when needed.
	 */
	private claimCanvasKeys() {
		this.releaseCanvasKeys();
		if (!this.settings.canvasKeys) return;
		for (const leaf of this.app.workspace.getLeavesOfType("canvas")) {
			const view = leaf.view as unknown as { scope?: Scope | null };
			if (!view.scope) continue;
			this.viewKeys.set(view, [
				view.scope.register(["Mod", "Shift"], "a", () => {
					this.addTaskToNote();
					return false;
				}),
				view.scope.register(["Mod", "Shift"], "m", () => (this.zoneKey() || this.arbor()?.zoneKey?.() ? false : undefined)),
			]);
		}
	}

	/** Binds "Add task to a note" to Cmd/Ctrl+Shift+A everywhere, at the user's request (a settings button). */
	async bindAddTaskEverywhere(): Promise<void> {
		type Hotkey = { modifiers: string[]; key: string };
		type Manager = {
			customKeys?: Record<string, Hotkey[]>;
			defaultKeys?: Record<string, Hotkey[]>;
			setHotkeys?(id: string, keys: Hotkey[]): void;
			save?(): Promise<void>;
		};
		const app = this.app as unknown as {
			hotkeyManager?: Manager;
			commands?: { findCommand?(id: string): { name?: string } | undefined };
			setting?: { open?(): void; openTabById?(id: string): void };
		};
		const id = `${this.manifest.id}:add-task-to-note`;
		const manager = app.hotkeyManager;
		const wanted: Hotkey = { modifiers: ["Mod", "Shift"], key: "A" };
		const same = (h: Hotkey) =>
			h.key?.toLowerCase() === "a" && [...(h.modifiers ?? [])].sort().join() === [...wanted.modifiers].sort().join();
		if (!manager?.setHotkeys || !manager.save) {
			// Obsidian changed under us: let the user do it by hand.
			app.setting?.open?.();
			app.setting?.openTabById?.("hotkeys");
			return;
		}
		const custom = manager.customKeys ?? {};
		const taken = Object.entries({ ...manager.defaultKeys, ...custom }).find(([other, keys]) => other !== id && keys?.some(same));
		if (taken) {
			const name = app.commands?.findCommand?.(taken[0])?.name ?? taken[0];
			new Notice(`${keyText(ADD_KEY)} is already used by “${name}”. Choose another key in Settings → Hotkeys.`, 8000);
			return;
		}
		manager.setHotkeys(id, [wanted]);
		await manager.save();
		new Notice(`“Add task to a note” now answers to ${keyText(ADD_KEY)} everywhere.`);
	}

	/** The keys that run a command: the canvas key (when on) and any hotkey bound to it. */
	private keysFor(command: string, canvasKey: string[]): string[][] {
		const all = [...(this.settings.canvasKeys ? [canvasKey] : []), ...commandKeys(this.app, `${this.manifest.id}:${command}`)];
		const seen = new Set<string>();
		return all.filter((keys) => {
			const text = keyText(keys).toLowerCase();
			return !seen.has(text) && !!seen.add(text);
		});
	}

	private addCanvasButton() {
		this.claimCanvasKeys();
		const path = this.deskPath();
		for (const leaf of this.app.workspace.getLeavesOfType("canvas")) {
			const view = leaf.view as unknown as { file?: TFile; containerEl?: HTMLElement };
			const controls = view.containerEl?.querySelector(".canvas-controls");
			if (!controls) continue;
			const existing = controls.querySelector(".pensum-controls");
			if (view.file?.path !== path) {
				existing?.remove(); // the tab now shows another canvas
				continue;
			}
			if (existing) continue;
			const group = controls.createDiv({ cls: "canvas-control-group mod-raised pensum-controls" });
			const item = group.createDiv({ cls: "canvas-control-item" });
			setIcon(item, "list-plus");
			const keys = this.keysFor("add-task-to-note", ADD_KEY)[0];
			setTooltip(item, keys ? `Add task to a note (${keyText(keys)})` : "Add task to a note", { placement: "left" });
			item.addEventListener("click", () => this.addTaskToNote());
		}
	}

	/** The note of the one selected card, if any: the likeliest target for a new task. */
	private selectedNote(): TFile | null {
		const live = this.liveCanvas(this.deskPath());
		const ids = this.selectedIds();
		if (!live || ids.length !== 1) return null;
		const node = dataOf(live).nodes.find((n) => n.id === ids[0]);
		const file = node?.type === "file" && node.file ? this.app.vault.getAbstractFileByPath(node.file) : null;
		return file instanceof TFile && file.extension === "md" ? file : null;
	}

	/** Done dates for one file just written: compared with how it was read last time. */
	private async stampNow(file: TFile) {
		const today = moment().format("YYYY-MM-DD");
		const stamps: Stamps = new Map();
		try {
			if (file.extension === "md") {
				if (readsNote(this.app, this.settings, file)) await readNote(this.app, file, this.noteCache, stamps, today);
			} else if (file.extension === "canvas" && this.settings.includeCanvases && file.path !== this.deskPath()) {
				await scanCanvases(this.app, this.settings, this.deskPath(), this.canvasCache, stamps, today);
			}
		} catch (e) {
			console.error("Canvas Pensum: could not read", file.path, e);
		}
		if (stamps.size) await this.writeDoneDates(stamps);
	}

	/**
	 * Done dates (✅ 2026-12-16) on tasks just ticked, taken off tasks just reopened. A task
	 * changed again in the meantime is left as it is.
	 */
	private async writeDoneDates(stamps: Stamps) {
		for (const [path, list] of stamps) {
			const file = this.app.vault.getAbstractFileByPath(path);
			if (!(file instanceof TFile)) continue;
			try {
				if (file.extension === "canvas") await this.app.vault.process(file, (raw) => stampCanvas(raw, list, serializeCanvas) ?? raw);
				else await this.app.vault.process(file, (text) => stampText(text, list));
			} catch (e) {
				console.error("Canvas Pensum: could not write the done date", path, e);
			}
		}
	}

	/**
	 * Pick a note (or name a new one) and add a task to it: in its task section, or at the top.
	 * On the Pensatorium the empty task is written and the cursor goes to it, inside the note's
	 * card, so it is typed in the note itself (with Tasks' suggestions). Anywhere else the task
	 * is typed in a one-line box, without leaving what you were doing.
	 */
	private addTaskToNote() {
		const onDesk = this.deskIsActive();
		new NotePicker(this.app, this.selectedNote(), (pick) => this.captureTo(pick, onDesk)).open();
	}

	/**
	 * The task the cursor is on gets a start date (🛫), asked for in a small box; one it has
	 * already is offered to change, and an empty box takes it away. A line that isn't a task
	 * becomes one.
	 */
	private async remindLine(editor: Editor) {
		const cursor = editor.getCursor();
		const line = editor.getLine(cursor.line);
		const had = { day: startOf(line), repeat: repeatOf(line) };
		const when = await promptWhen(this.app, had.day ? "Reminder: change the day" : "Reminder", had);
		if (!when || (!when.day && !when.repeat && !had.day && !had.repeat)) return;
		const now = editor.getLine(cursor.line);
		if (now !== line) return; // the line changed meanwhile
		const next = withStart(when.repeat === had.repeat ? line : withRepeat(line, when.repeat), when.day);
		editor.setLine(cursor.line, next);
		// Where it was in the text, shifted by a "- [ ] " added in front, and never past the date:
		// typing goes on in the task, not after its date.
		const added = withStart(line, null).length - line.replace(/\s*🛫️?\s*\d{4}-\d{2}-\d{2}/u, "").length;
		const end = next.search(/ (?:🔁|🛫)/u);
		editor.setCursor({ line: cursor.line, ch: Math.min(cursor.ch + added, end >= 0 ? end : next.length) });
		editor.focus();
	}

	/** The notes shown by these cards of the Pensatorium, the scratch note aside. */
	private notesOf(ids: string[]): TFile[] {
		const nodes = this.liveCanvas(this.deskPath())?.nodes;
		const files = ids.map((id) => nodes?.get(id)?.file);
		return files.filter((f): f is TFile => f instanceof TFile && f.extension === "md" && f.path !== this.scratchPath());
	}

	/** Postpone: every open task of the notes starts on a day asked for, or later, so their cards go to Later. */
	private async postpone(notes: TFile[]) {
		const title = notes.length === 1 ? `Postpone ${notes[0].basename}` : `Postpone ${notes.length} notes`;
		const day = (await promptWhen(this.app, title, { day: null, repeat: null }, true))?.day;
		if (!day) return;
		try {
			let changed = 0;
			for (const file of notes) {
				await this.app.vault.process(file, (text) => {
					const next = postponeTasks(text, day);
					if (next !== text) changed++;
					return next;
				});
			}
			if (!changed) new Notice("No open tasks to postpone before that day.");
			await this.sync(false);
		} catch (e) {
			fail("postpone", e);
		}
	}

	/** A reminder in a note (a name creates it): a task with a start date, asked for in a box. */
	private async remindIn(pick: TFile | string) {
		const name = typeof pick === "string" ? pick : pick.basename;
		const line = await promptTaskLine(this.app, `Reminder in ${name}`, true);
		if (line) await this.captureTo(pick, false, line);
	}

	/**
	 * Adds a task to a note, as above (a name creates the note). `onDesk`: type it in the card.
	 * `given`: this task line, written as it is.
	 */
	private async captureTo(pick: TFile | string, onDesk: boolean, given?: string) {
		try {
			const name = typeof pick === "string" ? pick : pick.basename;
			const line = given ?? (onDesk ? "- [ ] " : await promptTaskLine(this.app, `Task for ${name}`));
			if (!line) return;
			const file = await this.writeToNote(pick, line);
			if (!file) return;

			if (!onDesk) {
				new Notice(`Task added to ${file.basename}`);
				if (given || startOf(line)) await this.sync(false); // a reminder: its card goes to Later now
				return;
			}
			// An empty task may not count as a task yet: hold the card on the desk meanwhile.
			this.capturing.set(file.path, Date.now() + 2 * 60 * 1000);
			await this.sync(false);
			if (!(await this.writeInCard(file.path))) new Notice(`Empty task added to ${file.basename}: open its card to write it.`);
		} catch (e) {
			fail("add the task", e);
		}
	}

	/**
	 * Writes task lines in a note (a name creates it): in its task section, under today's heading
	 * when the settings ask for it, or at the top. The note, or null if the name can't be one.
	 */
	private async writeToNote(pick: TFile | string, lines: string): Promise<TFile | null> {
		const heading = this.settings.captureDate ? `### [[${moment().format(this.settings.captureDateFormat || "YYYY-MM-DD")}]]` : null;
		const section = parseSection(this.settings.taskSection) ? this.settings.taskSection : null;
		const place = (text: string) =>
			section ? insertInSection(text, section, lines, heading) : heading ? insertUnderHeading(text, heading, lines) : insertAtTop(text, lines);
		let file = typeof pick === "string" ? null : pick;
		if (typeof pick === "string") {
			const path = normalizePath(notePath(pick, this.app.fileManager.getNewFileParent("").path));
			if (!path) return null;
			const existing = this.app.vault.getAbstractFileByPath(path);
			if (existing instanceof TFile) file = existing;
			else {
				await this.ensureFolderOf(path);
				file = await this.app.vault.create(path, "");
			}
		}
		if (!file) return null;
		await this.app.vault.process(file, place);
		return file;
	}

	/**
	 * Send to note: the line under the cursor, or the selected lines, go to a note as tasks (in its
	 * task section, like *Add task to a note*) and leave the text they were in, a scratch note or a
	 * card. A note linked in the lines is offered first; links to the note they go to are dropped.
	 */
	private async sendToNote(editor: Editor, source: TFile | null) {
		const from = editor.getCursor("from");
		const to = editor.getCursor("to");
		const first = from.line;
		const last = to.line > first && to.ch === 0 ? to.line - 1 : to.line;
		const original: string[] = [];
		for (let i = first; i <= last; i++) original.push(editor.getLine(i));
		if (!original.some((l) => l.trim())) return;

		const link = original.join("\n").match(/\[\[([^\]|#^]+)/)?.[1]?.trim();
		const linked = link ? this.app.metadataCache.getFirstLinkpathDest(link, source?.path ?? "") : null;
		const preferred = linked?.extension === "md" && linked !== source ? linked : null;
		const pick = await new Promise<TFile | string | null>((resolve) => {
			const picker = new NotePicker(this.app, preferred, resolve, "Send to… pick a note, or type a new name");
			// A suggestion is chosen after the modal closes: give it the chance first.
			picker.onClose = () => window.setTimeout(() => resolve(null), 0);
			picker.open();
		});
		if (!pick || pick === source) return;

		try {
			const isTarget = (l: string) => {
				if (typeof pick === "string") return l === pick || l === pick.split("/").pop();
				return this.app.metadataCache.getFirstLinkpathDest(l, source?.path ?? "") === pick;
			};
			const lines = sentLines(original, isTarget);
			const file = await this.writeToNote(pick, lines.join("\n"));
			if (!file) return;
			// Out of the text they came from, unless it changed meanwhile.
			const unchanged = original.every((l, i) => editor.getLine(first + i) === l);
			if (unchanged) {
				const end = last + 1 < editor.lineCount() ? { line: last + 1, ch: 0 } : { line: last, ch: editor.getLine(last).length };
				const start = last + 1 >= editor.lineCount() && first > 0 ? { line: first - 1, ch: editor.getLine(first - 1).length } : { line: first, ch: 0 };
				editor.replaceRange("", start, end);
			}
			const n = lines.length;
			new Notice(`${n === 1 ? "Task" : `${n} tasks`} sent to ${file.basename}${unchanged ? "" : " (the lines changed meanwhile: they were left where they were too)"}`);
			await this.sync(false);
		} catch (e) {
			fail("send the lines", e);
		}
	}

	/**
	 * Opens the note's card for writing, cursor right after the empty task's "- [ ] ".
	 * False if it can't be done in a few seconds.
	 *
	 * A card only has its note loaded while it is on screen, and it reloads the note a moment
	 * after the file changes; entering edit mode before that would show the old text. So: zoom
	 * to the card, wait until it has the new line, start editing, then place the cursor.
	 */
	private async writeInCard(path: string): Promise<boolean> {
		const emptyTask = /^- \[ \][ \t]*$/;
		let shown = false;
		for (let attempt = 0; attempt < 100; attempt++, await sleep(50)) {
			const live = this.liveCanvas(this.deskPath());
			const node = live?.nodes && [...live.nodes.values()].find((n) => n.file?.path === path);
			if (!live || !node?.startEditing) continue; // the card is still being added
			if (!shown) {
				const box = node.getBBox?.();
				// Like the canvas's own "Zoom to selection": the card fills the view (never past 100%).
				if (box) live.zoomToBbox ? live.zoomToBbox(box) : live.panIntoView?.(box);
				shown = true;
				continue;
			}
			const child = node.child;
			if (typeof child?.text !== "string" || !child.text.split("\n").some((l) => emptyTask.test(l))) continue;
			const editor = child.editor;
			if (!node.isEditing || !editor) {
				node.startEditing();
				continue;
			}
			for (let i = 0; i < Math.min(editor.lineCount(), 500); i++) {
				if (!emptyTask.test(editor.getLine(i))) continue;
				const place = () => {
					if (editor.getLine(i) !== "- [ ] ") editor.setLine(i, "- [ ] ");
					editor.setCursor({ line: i, ch: 6 });
					editor.focus();
				};
				place();
				// The card focuses and scrolls its editor a moment after opening it: have the last word.
				await sleep(150);
				if (node.isEditing && emptyTask.test(editor.getLine(i))) place();
				return true;
			}
		}
		return false;
	}

	/** Quick capture: a one-line prompt, into the scratch note. */
	private async addTask() {
		try {
			const line = await promptTaskLine(this.app);
			if (!line?.trim()) return;

			const path = this.scratchPath();
			const existing = this.app.vault.getAbstractFileByPath(path);
			if (existing instanceof TFile) {
				await this.app.vault.process(existing, (text) => (text.trim() ? text.replace(/\n*$/, "\n") : "") + line + "\n");
			} else {
				await this.ensureFolderOf(path);
				await this.app.vault.create(path, line + "\n");
			}
			new Notice(`Task added to ${path}`);
		} catch (e) {
			fail("add the task", e);
		}
	}

	/** Mirrors "which group is this card in" into a note property. Only writes when the value changes. */
	private async writeZones(data: CanvasData) {
		const prop = this.settings.zoneProperty;
		for (const [path, zone] of computeZones(data)) {
			const file = this.app.vault.getAbstractFileByPath(path);
			if (!(file instanceof TFile) || file.extension !== "md") continue;
			const current = this.app.metadataCache.getFileCache(file)?.frontmatter?.[prop] ?? null;
			if (current === zone) continue;
			await this.app.fileManager.processFrontMatter(file, (fm) => {
				if (zone) fm[prop] = zone;
				else delete fm[prop];
			});
		}
	}
}

/**
 * A task typed in a one-line box, with an optional second field for a reminder: filled, the task
 * gets that start date (🛫, see parseWhen); left empty, nothing is added. A third, optional too,
 * makes it repeat (🔁, see parseRepeat). With `remind`, the
 * date is required (*Remind me…*). "" if cancelled.
 */
function promptTaskLine(app: App, title = "Add task", remind = false): Promise<string> {
	return new Promise((resolve) => {
		const modal = new Modal(app);
		let text = "";
		let when = "";
		let often = "";
		let submitted = false;
		const day = () => parseWhen(when, moment().format("YYYY-MM-DD"));
		const submit = () => {
			if ((when.trim() || remind) && !day()) return; // a reminder that isn't a day to come: fix it first
			if (often.trim() && !parseRepeat(often)) return;
			submitted = true;
			modal.close();
		};
		const enter = (input: HTMLInputElement) => onEnter(input, submit);
		modal.titleEl.setText(title);
		new Setting(modal.contentEl).setName("Task").addText((t) => {
			t.inputEl.addClass("pensum-task-input");
			t.onChange((v) => (text = v));
			enter(t.inputEl);
			window.setTimeout(() => t.inputEl.focus());
		});
		const hint = remind ? WHEN_HINT : "Optional: " + WHEN_HINT;
		const whenSetting = new Setting(modal.contentEl).setName("Remind me from").setDesc(hint);
		whenSetting.addText((t) => {
			t.onChange((v) => {
				when = v;
				const d = day();
				whenSetting.setDesc(d ? moment(d).format("dddd D MMMM YYYY") : v.trim() ? "Not a day to come" : hint);
			});
			enter(t.inputEl);
		});
		const repeatSetting = new Setting(modal.contentEl).setName("Repeat").setDesc(REPEAT_HINT);
		repeatSetting.addText((t) => {
			t.onChange((v) => {
				often = v;
				const rule = parseRepeat(v);
				repeatSetting.setDesc(rule ? `🔁 ${rule}` : v.trim() ? "Can't read this: try “every 2 weeks”" : REPEAT_HINT);
			});
			enter(t.inputEl);
		});
		new Setting(modal.contentEl).addButton((b) => b.setButtonText(remind ? "Remind me" : "Add").setCta().onClick(submit));
		modal.onClose = () => {
			const d = day();
			if (!submitted || !text.trim()) return resolve("");
			const line = d ? reminderLine(text, d) : `- [ ] ${text.trim()}`;
			const rule = parseRepeat(often);
			resolve(rule ? withRepeat(line, rule) : line);
		};
		modal.open();
	});
}

const WHEN_HINT = "2027-11-10, +3d, +2w, +1m, novembre, 10 nov…";

const REPEAT_HINT = "Optional: every month, 2 weeks, every month on the 16th, ogni lunedì…";

interface When {
	/** From when: null for no date (one there is taken away). */
	day: string | null;
	/** How often it repeats (see parseRepeat); null for never. */
	repeat: string | null;
}

/**
 * From when a task starts, and how often it repeats, starting from what it has. With
 * `dayOnly`, just the day, required (*Postpone…*). Undefined when cancelled.
 */
function promptWhen(app: App, title: string, current: When, dayOnly = false): Promise<When | undefined> {
	return new Promise((resolve) => {
		const modal = new Modal(app);
		let when = current.day ?? "";
		let often = current.repeat ?? "";
		let result: When | undefined;
		// What is there already is kept as it is, even a day gone by or a rule we can't read.
		const day = () => (when.trim() === current.day ? current.day : parseWhen(when, moment().format("YYYY-MM-DD")));
		const repeat = () => (often.trim() === current.repeat ? current.repeat : parseRepeat(often));
		const describe = () => {
			const d = day();
			if (d) return moment(d).format("dddd D MMMM YYYY");
			if (!when.trim()) return current.day ? "Empty: the date is taken away" : WHEN_HINT;
			return "Not a day to come";
		};
		const describeRepeat = () => {
			if (!often.trim()) return current.repeat ? "Empty: it no longer repeats" : REPEAT_HINT;
			return repeat() ? `🔁 ${repeat()}` : "Can't read this: try “every 2 weeks”";
		};
		const submit = () => {
			if (when.trim() ? !day() : dayOnly) return;
			if (often.trim() && !repeat()) return;
			result = { day: day(), repeat: repeat() };
			modal.close();
		};
		const field = (name: string, value: string, describe: () => string, set: (v: string) => void) => {
			const setting = new Setting(modal.contentEl).setName(name).setDesc(describe());
			let input: HTMLInputElement | undefined;
			setting.addText((t) => {
				input = t.setValue(value).inputEl;
				t.onChange((v) => {
					set(v);
					setting.setDesc(describe());
				});
				onEnter(t.inputEl, submit);
			});
			return input;
		};
		modal.titleEl.setText(title);
		const first = field("From", when, describe, (v) => (when = v));
		if (!dayOnly) field("Repeat", often, describeRepeat, (v) => (often = v));
		new Setting(modal.contentEl).addButton((b) => b.setButtonText("OK").setCta().onClick(submit));
		window.setTimeout(() => first?.select());
		modal.onClose = () => resolve(result);
		modal.open();
	});
}

function onEnter(input: HTMLInputElement, submit: () => void) {
	input.addEventListener("keydown", (e) => {
		if (e.key !== "Enter" || e.isComposing) return;
		e.preventDefault();
		submit();
	});
}

/** Pick a note, or type a new name and press Enter to create it. A string means "create". */
class NotePicker extends SuggestModal<TFile | string> {
	constructor(app: App, private preferred: TFile | null, private onPick: (note: TFile | string) => void, placeholder = "Add task to… pick a note, or type a new name") {
		super(app);
		this.setPlaceholder(placeholder);
		this.emptyStateText = "Type a name to create a note";
	}
	getSuggestions(query: string): (TFile | string)[] {
		const name = query.trim();
		const files = this.app.vault.getMarkdownFiles();
		if (!name) {
			const recent = this.app.workspace
				.getLastOpenFiles()
				.map((p) => this.app.vault.getAbstractFileByPath(p))
				.filter((f): f is TFile => f instanceof TFile && f.extension === "md" && f !== this.preferred);
			return [...(this.preferred ? [this.preferred] : []), ...recent].slice(0, 20);
		}
		const search = prepareFuzzySearch(name);
		// A match on the note's name beats one that needs its folder.
		const matches = files
			.map((file) => ({ file, score: search(file.basename)?.score ?? (search(file.path)?.score ?? -Infinity) - 10 }))
			.filter((m) => m.score > -Infinity)
			.sort((a, b) => b.score - a.score)
			.slice(0, 30)
			.map((m) => m.file);
		const exists = files.some((f) => f.basename.toLowerCase() === name.toLowerCase());
		return exists ? matches : [...matches, name];
	}
	renderSuggestion(item: TFile | string, el: HTMLElement): void {
		if (typeof item === "string") {
			el.setText(`Create note “${item}”`);
			return;
		}
		el.createDiv({ text: item.basename });
		const folder = item.parent?.path;
		if (folder && folder !== "/") el.createDiv({ text: folder, cls: "suggestion-note" });
	}
	onChooseSuggestion(item: TFile | string): void {
		this.onPick(item);
	}
}

/** Pick an existing zone, or type a new name and press Enter to create it. A string means "create". */
class ZonePicker extends SuggestModal<CanvasNode | string> {
	constructor(app: App, private zones: CanvasNode[], private onPick: (zone: CanvasNode | string) => void) {
		super(app);
		this.setPlaceholder("Zone name: pick one, or type a new one");
		this.emptyStateText = "Type a name to create a zone";
	}
	getSuggestions(query: string): (CanvasNode | string)[] {
		const name = query.trim();
		const label = (z: CanvasNode) => (z.label as string).trim();
		if (!name) return this.zones;
		const search = prepareFuzzySearch(name);
		const matches = this.zones
			.map((zone) => ({ zone, match: search(label(zone)) }))
			.filter((m) => m.match)
			.sort((a, b) => b.match!.score - a.match!.score)
			.map((m) => m.zone);
		const exists = this.zones.some((z) => label(z).toLowerCase() === name.toLowerCase());
		return exists ? matches : [...matches, name];
	}
	renderSuggestion(item: CanvasNode | string, el: HTMLElement): void {
		el.setText(typeof item === "string" ? `Create zone “${item}”` : (item.label as string).trim());
	}
	onChooseSuggestion(item: CanvasNode | string): void {
		this.onPick(item);
	}
}

const ZONE_COLOURS: Record<string, string> = {
	"": "No colour",
	"1": "Red",
	"2": "Orange",
	"3": "Yellow",
	"4": "Green",
	"5": "Cyan",
	"6": "Purple",
};

function promptZone(app: App): Promise<{ label: string; color?: string } | null> {
	return new Promise((resolve) => {
		const modal = new Modal(app);
		let label = "";
		let color = "";
		let submitted = false;
		const submit = () => {
			submitted = true;
			modal.close();
		};
		modal.titleEl.setText("New zone");
		new Setting(modal.contentEl).setName("Name").addText((t) => {
			t.setPlaceholder("Today").onChange((v) => (label = v));
			t.inputEl.addEventListener("keydown", (e) => {
				if (e.key === "Enter" && !e.isComposing) submit();
			});
			window.setTimeout(() => t.inputEl.focus());
		});
		new Setting(modal.contentEl)
			.setName("Colour")
			.setDesc("Cards in the zone take its colour. Green is also used for done.")
			.addDropdown((d) => d.addOptions(ZONE_COLOURS).onChange((v) => (color = v)));
		new Setting(modal.contentEl).addButton((b) => b.setButtonText("Add zone").setCta().onClick(submit));
		modal.onClose = () =>
			resolve(submitted && label.trim() ? { label: label.trim(), color: color || undefined } : null);
		modal.open();
	});
}
