// What the test files share: sync options, notes, and checks on where cards and zones sit.
import assert from "node:assert/strict";
import type { CanvasData } from "../src/canvas.ts";
import type { SyncOptions } from "../src/sync.ts";

let n = 0;
export const opts: SyncOptions = {
	cardWidth: 400,
	cardHeight: 400,
	gap: 40,
	columns: 2,
	inboxLabel: "Inbox",
	onComplete: "mark",
	doneColor: "4",
	newId: () => `st-${n++}`,
};
/** Zones grow around their cards. */
export const grow: SyncOptions = { ...opts, growZones: true };
/** Done cards go to the Done zone. */
export const move: SyncOptions = { ...opts, onComplete: "move" };

export const empty = (): CanvasData => ({ nodes: [], edges: [] });
export const note = (path: string, open = 1, done = 0) => ({ path, open, done });

type Box = { x: number; y: number; width: number; height: number };
export const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
export const contains = (zone: Box, n: Box) => n.x >= zone.x && n.y >= zone.y && n.x + n.width <= zone.x + zone.width && n.y + n.height <= zone.y + zone.height;

export function noOverlaps(boxes: (Box & { id?: string })[]) {
	for (let i = 0; i < boxes.length; i++)
		for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(boxes[i], boxes[j]), `${boxes[i].id} / ${boxes[j].id} overlap`);
}
