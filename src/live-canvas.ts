// An open canvas: the parts of Obsidian's own objects we use, and how to update one in place.

import type { Editor, EventRef, Menu, TFile } from "obsidian";
import type { CanvasData, CanvasNode } from "./canvas.ts";
import { type GlideNode, glide, settle } from "./motion.ts";

/** The parts of Obsidian's (undocumented) canvas view we rely on. Always feature-checked. */
export interface LiveCanvas {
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

export interface LiveNode {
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
export function dataOf(live: LiveCanvas): CanvasData {
	settle();
	return live.getData();
}

type BBox = { minX: number; minY: number; maxX: number; maxY: number };

/**
 * Updates an open canvas. Position, size and colour changes go node by node, which does not
 * disturb a card being typed in. Anything bigger reloads the canvas data, so it waits until
 * nobody is typing. Returns false when the change has to be retried later.
 */
export function applyLive(live: LiveCanvas, next: CanvasData): boolean {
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
export type CanvasMenuEvents = {
	on(name: "canvas:node-menu", cb: (menu: Menu, node: { id: string; canvas?: unknown; file?: unknown }) => void): EventRef;
	on(name: "canvas:selection-menu", cb: (menu: Menu, canvas: unknown) => void): EventRef;
	on(name: string, cb: () => void): EventRef;
};
