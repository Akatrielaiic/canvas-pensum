// Pure desk sync: no Obsidian imports, so it runs under `node --test`.
//
// The contract with the user:
//   - where a card sits is the user's choice. The plugin only places new cards (Inbox), and,
//     if asked to, files completed ones in the Done zone, and notes with only future tasks in the
//     Later zone, sorted by the day they come back, and back to the Inbox on that day;
//   - only cards the plugin created (id prefix "st-") are ever moved, coloured or removed;
//   - zones (groups) wrap their contents: they grow and shrink with them, and overlaps are pushed apart;
//   - running the sync twice in a row changes nothing the second time.

import {
	type CanvasData,
	type CanvasNode,
	type Home,
	type Layout,
	arrangeZoneMaps,
	centreInside,
	joinZoneMap,
	clone,
	groupsBySize,
	placeBlock,
	placeBlocks,
	randomId,
	subtrees,
	tidyZones,
	zoneOf,
	zoneParents,
} from "./zone-engine.ts";

export { type Home, type Layout, addMapZone, addZone, balanceZoneMaps, linkZonesTo, moveMapZone, moveToZone, subtrees, tidyZones } from "./zone-engine.ts";

// "st-" dates from the plugin's first name (Spatial Tasks). Kept so existing desks keep working.
export const MANAGED_PREFIX = "st-";
export const INBOX_ID = "st-inbox";
export const DONE_ID = "st-done";
export const LATER_ID = "st-later";

export interface TaskNote {
	path: string;
	open: number;
	done: number;
	/** When every open task has a start date (🛫): the earliest, as YYYY-MM-DD. */
	wake?: string | null;
	/** The latest done date (✅) among its ticked tasks, as YYYY-MM-DD. */
	doneAt?: string | null;
	/** When the note was last changed (ms): orders notes finished on the same day. */
	mtime?: number;
}

export interface SyncOptions extends Layout {
	inboxLabel: string;
	doneLabel?: string;
	/** What happens to a card when its note has no open tasks left. */
	onComplete: "mark" | "move" | "remove";
	doneColor: string; // canvas preset "1".."6" or a hex color
	/** Colours the plugin used to give (red and orange for due dates, up to 0.18): taken back. */
	formerColors?: string[];
	/**
	 * Cards leave the Done zone when their note was finished before this day and not changed since
	 * this moment (the same day, in ms). Cards joined by arrows, and pinned ones, stay.
	 */
	clearDone?: { day: string; ms: number };
	/**
	 * The Later zone: notes whose open tasks all start after `today` wait there, sorted by that
	 * day, and go back to the Inbox when it comes. Off when not set.
	 */
	later?: { label: string; today: string; color?: string };
	/** The scratch note (path): it gets no task card, and a card of it already there is never touched. */
	scratch?: string;
	/** Cards take the colour of the zone they sit in. */
	inheritZoneColor?: boolean;
	/** Zones wrap their cards (and the cards those point to), and overlaps are pushed apart. */
	growZones?: boolean;
	/** Ids of cards that should stay put when overlaps are resolved (the ones the user is working on). */
	pinned?: string[];
	/** Where each card was at the last sync (`homes`): it keeps that zone, or no zone, until it is dragged. */
	stay?: Map<string, Home>;
	/** Whether a path still exists in the vault. Cards of deleted notes are removed. */
	exists?: (path: string) => boolean;
	/**
	 * The section our note cards show (e.g. "#Tasks"), for the notes that have it. Cards of other
	 * notes, and all cards when this is not set, show the whole note.
	 */
	section?: { subpath: string; has: (path: string) => boolean };
	newId?: () => string;
}

/**
 * Whether the zones orbit the Inbox: it already has an arrow to a zone, or it is the only zone
 * (a new Pensatorium). New zones are then joined to it. Desks with zones placed by hand are
 * left alone until "Arrange zones around Inbox".
 */
export function zonesOrbitInbox(data: CanvasData): boolean {
	if (!data.nodes.some((n) => n.id === INBOX_ID && n.type === "group")) return false;
	if ([...zoneParents(data).values()].includes(INBOX_ID)) return true;
	return !data.nodes.some((n) => n.type === "group" && n.id !== INBOX_ID);
}

export interface SyncResult {
	data: CanvasData;
	changed: boolean;
	added: string[];
	completed: string[];
	reopened: string[];
	removed: string[];
	/** Where each card is now (its zone and position), to pass back as `stay` next time. */
	homes?: Map<string, Home>;
}

export function syncDesk(input: CanvasData, notes: TaskNote[], opts: SyncOptions): SyncResult {
	const data = clone(input);
	const before = JSON.stringify(data);
	const result: SyncResult = { data, changed: false, added: [], completed: [], reopened: [], removed: [] };
	const exists = opts.exists ?? (() => true);
	const newId = opts.newId ?? (() => MANAGED_PREFIX + randomId());
	// The scratch note is never a task card: no card of its own, and one already there is left alone.
	notes = opts.scratch ? notes.filter((n) => n.path !== opts.scratch) : notes;
	const open = new Map(notes.filter((n) => n.open > 0).map((n) => [n.path, n]));
	const ourCards = () =>
		data.nodes.filter((n) => n.type === "file" && n.file && n.file !== opts.scratch && n.id.startsWith(MANAGED_PREFIX)) as (CanvasNode & {
			file: string;
		})[];

	// Where cards were, and where this sync puts them: a card placed in a zone belongs to it even
	// if a neighbouring zone overlaps the spot until the zones are tidied.
	const stay = new Map(opts.stay);
	const put = (block: CanvasNode[], group: CanvasNode) => {
		placeBlock(data, block, group, opts);
		for (const n of block) stay.set(n.id, { zone: group.id });
	};
	const place = (node: CanvasNode, group: CanvasNode) => put([node], group);
	/**
	 * Lays out the cards of a zone again, in order: each root card (with what hangs off it, but
	 * `skip`) takes the zone's first free place in turn. Laid out the same every time, so a second
	 * sync changes nothing.
	 */
	const sortZone = (zone: CanvasNode, roots: CanvasNode[], skip: (n: CanvasNode) => boolean) => {
		const subtree = subtrees(data);
		const blocks = roots.map((r) => subtree(r, skip));
		// A card below two of them goes with the first.
		const taken = new Set<CanvasNode>();
		const sorted = blocks
			.filter((b) => !blocks.some((o) => o !== b && o.includes(b[0])))
			.map((b) => b.filter((n) => !taken.has(n) && taken.add(n)));
		placeBlocks(data, sorted, zone, opts);
		for (const b of sorted) for (const n of b) stay.set(n.id, { zone: zone.id });
	};

	const ensureGroup = (id: string, label: string, side: "below" | "right" | "under-done", color?: string): CanvasNode => {
		const existing = data.nodes.find((n) => n.id === id && n.type === "group");
		if (existing) return existing;
		// First use, or the user deleted it: put a fresh one clear of everything else.
		const all = data.nodes;
		const minX = all.length ? Math.min(...all.map((n) => n.x)) : 0;
		const minY = all.length ? Math.min(...all.map((n) => n.y)) : 0;
		// Under Done, a little apart, when there is a Done zone: else to the right of everything.
		const done = side === "under-done" ? all.find((n) => n.id === DONE_ID && n.type === "group") : undefined;
		if (side === "under-done" && !done) side = "right";
		const group: CanvasNode = {
			id,
			type: "group",
			label,
			x: side === "right" && all.length ? Math.max(...all.map((n) => n.x + n.width)) + opts.gap * 4 : minX,
			// Beside the Inbox when there is one, so Done lines up with it rather than with a note above.
			y: side === "below" && all.length ? Math.max(...all.map((n) => n.y + n.height)) + opts.gap * 4 : (all.find((n) => n.id === INBOX_ID)?.y ?? minY),
			width: opts.columns * (opts.cardWidth + opts.gap) + opts.gap,
			height: opts.cardHeight + opts.gap * 2,
		};
		if (done) {
			group.x = done.x;
			group.y = done.y + done.height + opts.gap * 4;
		}
		if (color) group.color = color;
		// Later floats on its own, like a Done zone placed by hand: it is never in the zone map.
		const orbit = id !== INBOX_ID && id !== LATER_ID && zonesOrbitInbox(data);
		data.nodes.unshift(group); // groups first, so they render behind the cards
		// Joined to the Inbox as a new zone would be: the lighter side, or balanced from five zones on.
		if (orbit) joinZoneMap(data, INBOX_ID, id, opts, { newId });
		return group;
	};
	const inbox = () => ensureGroup(INBOX_ID, opts.inboxLabel, "below");
	const later = opts.later;
	const laterZone = () => ensureGroup(LATER_ID, later?.label ?? "Later", "under-done", later?.color);
	/** Whether a note has nothing to do before a day still to come. */
	const asleep = (path: string) => {
		const wake = open.get(path)?.wake;
		return !!later && !!wake && wake > later.today;
	};
	/** Where an open card goes when the plugin moves it: Later while it sleeps, else the Inbox. */
	const openZone = (path: string) => (asleep(path) ? laterZone() : inbox());

	// 1. Drop cards whose note is gone, or finished when the user prefers them removed.
	const dropped = new Set<string>();
	for (const node of ourCards()) {
		if (open.has(node.file)) continue;
		if (!exists(node.file) || opts.onComplete === "remove") {
			dropped.add(node.id);
			result.removed.push(node.file);
		}
	}
	if (dropped.size) {
		data.nodes = data.nodes.filter((n) => !dropped.has(n.id));
		data.edges = data.edges.filter((e) => !dropped.has(e.fromNode) && !dropped.has(e.toNode));
	}

	// 2. Add notes that are not on the desk yet (whoever put them there).
	const present = new Set(data.nodes.filter((n) => n.type === "file").map((n) => n.file));
	for (const path of [...open.keys()].filter((p) => !present.has(p)).sort()) {
		const node: CanvasNode = {
			id: newId(),
			type: "file",
			file: path,
			x: 0,
			y: 0,
			width: opts.cardWidth,
			height: opts.cardHeight,
		};
		place(node, openZone(path));
		data.nodes.push(node);
		result.added.push(path);
	}

	// 3. File finished cards in the Done zone; a card reopened while in there goes back to the Inbox.
	//    Cards hanging off it by arrows travel along, except our own cards in the other state:
	//    an open note under a finished one stays out of Done, and the other way round.
	if (opts.onComplete === "move") {
		const subtree = subtrees(data);
		const ours = (n: CanvasNode) => n.type === "file" && !!n.file && n.id.startsWith(MANAGED_PREFIX);
		let doneZone = data.nodes.find((n) => n.id === DONE_ID && n.type === "group");
		for (const node of ourCards()) {
			if (open.has(node.file)) {
				if (!doneZone || !centreInside(node, doneZone)) continue;
				put(subtree(node, (n) => ours(n) && !open.has(n.file as string)), openZone(node.file));
			} else {
				doneZone ??= ensureGroup(DONE_ID, opts.doneLabel ?? "Done", "right", opts.doneColor);
				if (centreInside(node, doneZone)) continue;
				put(subtree(node, (n) => ours(n) && open.has(n.file as string)), doneZone);
			}
		}
	}

	// 3b. Later: a note with only future tasks goes there from wherever it is (like Done), and goes
	//     back to the Inbox when something in it can be done. Cards hanging off it travel along,
	//     except our own cards in another state. The zone is kept sorted by the day of return.
	if (later) {
		// Later is never in the zone map: an arrow from a zone to it (made by an earlier version,
		// or by *Arrange zones around Inbox*) goes.
		const zoneIds = new Set(data.nodes.filter((n) => n.type === "group").map((n) => n.id));
		data.edges = data.edges.filter((e) => !(e.toNode === LATER_ID && zoneIds.has(e.fromNode)));
		const subtree = subtrees(data);
		const ours = (n: CanvasNode) => n.type === "file" && !!n.file && n.id.startsWith(MANAGED_PREFIX);
		const sleeping = (n: CanvasNode) => ours(n) && open.has(n.file as string) && asleep(n.file as string);
		let zone = data.nodes.find((n) => n.id === LATER_ID && n.type === "group");
		// Its colour, given to a Later zone made before it had one; a colour picked by hand stays.
		if (zone && later.color && !zone.color) zone.color = later.color;
		for (const node of ourCards()) {
			if (!open.has(node.file)) continue; // finished: Done's business
			const inside = !!zone && centreInside(node, zone);
			if (sleeping(node) && !inside) {
				zone ??= laterZone();
				put(subtree(node, (n) => ours(n) && !sleeping(n)), zone);
			} else if (!sleeping(node) && inside) {
				put(subtree(node, (n) => ours(n) && sleeping(n)), inbox());
			}
		}
		// Sorted: soonest first, in reading order.
		if (zone) {
			const z = zone;
			const roots = ourCards()
				.filter((n) => sleeping(n) && centreInside(n, z))
				.sort((a, b) => (open.get(a.file)?.wake ?? "").localeCompare(open.get(b.file)?.wake ?? "") || a.file.localeCompare(b.file));
			sortZone(z, roots, (n) => ours(n) && !sleeping(n));
		}
	}

	// 3c. Done, sorted: the note finished last first (its latest ✅ date, then its last change).
	const doneZone = opts.onComplete === "move" ? data.nodes.find((n) => n.id === DONE_ID && n.type === "group") : undefined;
	if (doneZone) {
		const byPath = new Map(notes.map((n) => [n.path, n]));
		const ours = (n: CanvasNode) => n.type === "file" && !!n.file && n.id.startsWith(MANAGED_PREFIX);
		const finished = (n: CanvasNode) => ours(n) && !open.has(n.file as string);
		const clear = opts.clearDone;
		if (clear) {
			const joined = new Set([...data.edges.flatMap((e) => [e.fromNode, e.toNode]), ...(opts.pinned ?? [])]);
			const old = new Set<CanvasNode>(
				ourCards().filter((n) => {
					const note = byPath.get(n.file);
					// Finished with no done date (cancelled, or the setting off): its last change tells.
					if (!note?.mtime || note.mtime >= clear.ms || (note.doneAt && note.doneAt >= clear.day)) return false;
					return finished(n) && !joined.has(n.id) && centreInside(n, doneZone);
				}),
			);
			for (const n of old) result.removed.push(n.file as string);
			if (old.size) data.nodes = data.nodes.filter((n) => !old.has(n));
		}
		const roots = ourCards()
			.filter((n) => finished(n) && centreInside(n, doneZone))
			.sort((a, b) => {
				const x = byPath.get(a.file);
				const y = byPath.get(b.file);
				return (y?.doneAt ?? "").localeCompare(x?.doneAt ?? "") || (y?.mtime ?? 0) - (x?.mtime ?? 0) || a.file.localeCompare(b.file);
			});
		sortZone(doneZone, roots, (n) => ours(n) && !finished(n));
	}

	// 4. Keep zones tidy: no overlapping cards, every zone wraps what belongs to it.
	if (opts.growZones) {
		for (let pass = 0, last = ""; pass < 5; pass++) {
			result.homes = tidyZones(data, opts, opts.pinned, result.homes ?? stay);
			const now = JSON.stringify(data.nodes);
			if (now === last) break;
			last = now;
		}
	} else {
		result.homes = arrangeZoneMaps(data, opts, stay);
	}

	// 5. Note cards show the task section when their note has one, the whole note otherwise.
	for (const node of ourCards()) {
		if (!node.file.endsWith(".md")) continue;
		const want = opts.section?.has(node.file) ? opts.section.subpath : undefined;
		if (node.subpath === want) continue;
		if (want) node.subpath = want;
		else delete node.subpath;
	}

	// 6. Colours: done > zone colour. A colour the user picked is left alone.
	const groups = groupsBySize(data);
	const ours = new Set<unknown>([undefined, opts.doneColor, ...(opts.formerColors ?? [])]);
	if (opts.inheritZoneColor) for (const g of groups) ours.add(g.color);
	for (const node of ourCards()) {
		const note = open.get(node.file);
		let want: string | undefined;
		if (!note) want = opts.doneColor;
		else if (opts.inheritZoneColor) want = zoneOf(node, groups)?.color;
		if (node.color === want || !ours.has(node.color)) continue;
		if (!note) result.completed.push(node.file);
		else if (node.color === opts.doneColor) result.reopened.push(node.file);
		if (want) node.color = want;
		else delete node.color;
	}

	result.changed = JSON.stringify(data) !== before;
	return result;
}
