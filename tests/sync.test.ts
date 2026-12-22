import assert from "node:assert/strict";
import { test } from "node:test";
import type { CanvasData } from "../src/canvas.ts";
import { DONE_ID, INBOX_ID, LATER_ID, addMapZone, addZone, linkZonesTo, moveToZone, syncDesk, zonesOrbitInbox } from "../src/sync.ts";
import { centreInside, computeZones } from "../src/zones.ts";
import { contains, empty, grow, move, noOverlaps, note, opts, overlap } from "./helpers.ts";

test("first sync creates the inbox and one card per note with open tasks", () => {
	const r = syncDesk(empty(), [note("a.md"), note("b.md"), note("c.md"), note("d.md", 0, 3)], opts);
	assert.deepEqual(r.added, ["a.md", "b.md", "c.md"]);
	const [inbox, ...cards] = r.data.nodes;
	assert.equal(inbox.id, INBOX_ID);
	assert.equal(cards.length, 3);
	assert.ok(cards.every((c) => contains(inbox, c)), "cards inside the Inbox");
	noOverlaps(cards);
});

test("a second sync with nothing new changes nothing", () => {
	const first = syncDesk(empty(), [note("a.md")], opts);
	const second = syncDesk(first.data, [note("a.md")], opts);
	assert.equal(second.changed, false);
	assert.deepEqual(second.data, first.data);
});

test("cards the user moved keep their position; new cards avoid occupied slots", () => {
	const first = syncDesk(empty(), [note("a.md")], opts);
	const a = first.data.nodes.find((x) => x.file === "a.md")!;
	const slot = { x: a.x, y: a.y };
	a.x = 5000;
	a.y = 5000;
	const second = syncDesk(first.data, [note("a.md"), note("b.md"), note("c.md")], opts);
	const get = (p: string) => second.data.nodes.find((x) => x.file === p)!;
	assert.deepEqual([get("a.md").x, get("a.md").y], [5000, 5000]);
	assert.deepEqual({ x: get("b.md").x, y: get("b.md").y }, slot, "freed slot is reused");
	assert.ok(!overlap(get("b.md"), get("c.md")));
});

test("completed notes are marked, reopened notes are unmarked", () => {
	const first = syncDesk(empty(), [note("a.md")], opts);
	const done = syncDesk(first.data, [note("a.md", 0, 1)], opts);
	assert.deepEqual(done.completed, ["a.md"]);
	assert.equal(done.data.nodes.find((x) => x.file === "a.md")!.color, "4");
	const again = syncDesk(done.data, [note("a.md", 0, 1)], opts);
	assert.equal(again.changed, false);
	const reopened = syncDesk(done.data, [note("a.md", 1, 1)], opts);
	assert.deepEqual(reopened.reopened, ["a.md"]);
	assert.equal(reopened.data.nodes.find((x) => x.file === "a.md")!.color, undefined);
});

test("remove mode and deleted notes drop the card and its edges", () => {
	const first = syncDesk(empty(), [note("a.md"), note("b.md")], opts);
	const [a, b] = first.data.nodes.filter((x) => x.type === "file");
	first.data.edges.push({ id: "e", fromNode: a.id, toNode: b.id });
	const removed = syncDesk(first.data, [note("b.md")], { ...opts, onComplete: "remove" });
	assert.deepEqual(removed.removed, ["a.md"]);
	assert.equal(removed.data.edges.length, 0);
	const deleted = syncDesk(first.data, [note("b.md")], { ...opts, exists: (p) => p !== "a.md" });
	assert.deepEqual(deleted.removed, ["a.md"]);
});

test("cards the user added by hand are never touched or duplicated", () => {
	const data: CanvasData = {
		nodes: [{ id: "mine", type: "file", file: "a.md", x: 0, y: 0, width: 300, height: 300, color: "1" }],
		edges: [],
	};
	const r = syncDesk(data, [note("a.md", 0, 2)], opts);
	assert.equal(r.changed, false);
	const r2 = syncDesk(data, [note("a.md")], opts);
	assert.equal(r2.changed, false);
});

test("zones: a card belongs to the smallest labelled group around its centre", () => {
	const data: CanvasData = {
		nodes: [
			{ id: "g1", type: "group", label: "This week", x: 0, y: 0, width: 2000, height: 2000 },
			{ id: "g2", type: "group", label: "Today", x: 0, y: 0, width: 600, height: 600 },
			{ id: "1", type: "file", file: "today.md", x: 50, y: 50, width: 400, height: 400 },
			{ id: "2", type: "file", file: "week.md", x: 1000, y: 1000, width: 400, height: 400 },
			{ id: "3", type: "file", file: "free.md", x: 9000, y: 0, width: 400, height: 400 },
		],
		edges: [],
	};
	assert.deepEqual(Object.fromEntries(computeZones(data)), {
		"today.md": "Today",
		"week.md": "This week",
		"free.md": null,
	});
});

test("former due-date colours are taken back once, a colour the user picked is kept", () => {
	const first = syncDesk(empty(), [note("late.md"), note("mine.md")], opts);
	const get = (r: typeof first, p: string) => r.data.nodes.find((x) => x.file === p)!;
	get(first, "late.md").color = "1"; // given by Pensum up to 0.18
	get(first, "mine.md").color = "6";
	const cleared = syncDesk(first.data, [note("late.md"), note("mine.md")], { ...opts, formerColors: ["1", "2"] });
	assert.equal(get(cleared, "late.md").color, undefined);
	assert.equal(get(cleared, "mine.md").color, "6");
});

test("move mode files finished cards in the Done zone and brings reopened ones back", () => {
	const first = syncDesk(empty(), [note("a.md"), note("b.md")], move);
	assert.equal(first.data.nodes.find((x) => x.id === DONE_ID), undefined, "no Done zone until needed");

	const done = syncDesk(first.data, [note("a.md", 0, 1), note("b.md")], move);
	const zone = (r: typeof done, id: string) => r.data.nodes.find((x) => x.id === id)!;
	const card = (r: typeof done, p: string) => r.data.nodes.find((x) => x.file === p)!;
	assert.deepEqual(done.completed, ["a.md"]);
	assert.equal(card(done, "a.md").color, "4");
	assert.ok(centreInside(card(done, "a.md"), zone(done, DONE_ID)));
	assert.ok(!overlap(zone(done, DONE_ID), zone(done, INBOX_ID)), "Done zone is clear of the Inbox");
	assert.deepEqual(card(done, "b.md"), card(first, "b.md"), "other cards untouched");
	assert.equal(syncDesk(done.data, [note("a.md", 0, 1), note("b.md")], move).changed, false);

	const reopened = syncDesk(done.data, [note("a.md"), note("b.md")], move);
	assert.deepEqual(reopened.reopened, ["a.md"]);
	assert.ok(centreInside(card(reopened, "a.md"), zone(reopened, INBOX_ID)));
	assert.ok(!overlap(card(reopened, "a.md"), card(reopened, "b.md")));
	assert.equal(syncDesk(reopened.data, [note("a.md"), note("b.md")], move).changed, false);

	// A finished card the user deleted from the desk does not come back.
	const cleared = { ...done.data, nodes: done.data.nodes.filter((x) => x.file !== "a.md") };
	assert.equal(syncDesk(cleared, [note("a.md", 0, 1), note("b.md")], move).changed, false);
});

test("zones grow around cards dropped in them, and cards inherit the zone colour", () => {
	const zoned = { ...opts, growZones: true, inheritZoneColor: true };
	const first = syncDesk(empty(), [note("a.md"), note("b.md")], zoned);
	const data = first.data;
	data.nodes.unshift({ id: "g", type: "group", label: "Today", color: "5", x: 3000, y: 0, width: 300, height: 300 });
	const a = data.nodes.find((x) => x.file === "a.md")!;
	a.x = 3050; // centre lands inside the small zone, the card sticks out
	a.y = 50;

	const r = syncDesk(data, [note("a.md"), note("b.md")], zoned);
	const g = r.data.nodes.find((x) => x.id === "g")!;
	const moved = r.data.nodes.find((x) => x.file === "a.md")!;
	assert.deepEqual([moved.x, moved.y], [3050, 50], "the card itself is not moved");
	assert.deepEqual([g.x, g.y], [3050 - opts.gap, 50 - opts.gap], "the zone wraps the card with a margin");
	assert.ok(g.x + g.width >= moved.x + moved.width && g.y + g.height >= moved.y + moved.height, "zone grew");
	assert.equal(moved.color, "5");
	assert.equal(r.data.nodes.find((x) => x.file === "b.md")!.color, undefined);
	assert.equal(syncDesk(r.data, [note("a.md"), note("b.md")], zoned).changed, false);

	// Dragged back out: the inherited colour goes, a hand-picked one would stay.
	moved.x = 9000;
	const out = syncDesk(r.data, [note("a.md"), note("b.md")], zoned);
	assert.equal(out.data.nodes.find((x) => x.file === "a.md")!.color, undefined);
	const b = out.data.nodes.find((x) => x.file === "b.md")!;
	b.color = "6";
	b.x = 3050;
	b.y = 50;
	assert.equal(syncDesk(out.data, [note("a.md"), note("b.md")], zoned).data.nodes.find((x) => x.file === "b.md")!.color, "6");
});

test("new zones line up to the right of the Inbox without overlapping anything", () => {
	const first = syncDesk(empty(), [note("a.md"), note("b.md"), note("c.md")], opts);
	const one = addZone(first.data, { label: "Today", color: "5" }, opts, { newId: () => "z1", anchorId: INBOX_ID });
	const two = addZone(one.data, { label: "Waiting" }, opts, { newId: () => "z2", anchorId: INBOX_ID });
	const inbox = two.data.nodes.find((x) => x.id === INBOX_ID)!;
	const [z1, z2] = ["z1", "z2"].map((id) => two.data.nodes.find((x) => x.id === id)!);
	assert.equal(z1.color, "5");
	assert.equal(z2.color, undefined);
	assert.deepEqual([z1.y, z2.y], [inbox.y, inbox.y], "same row as the Inbox");
	assert.ok(z1.x >= inbox.x + inbox.width && z2.x >= z1.x + z1.width, "left to right");
	for (const z of [z1, z2]) for (const n of two.data.nodes) if (n !== z) assert.ok(!overlap(z, n), "no overlap");
	assert.equal(syncDesk(two.data, [note("a.md"), note("b.md"), note("c.md")], opts).changed, false);
	assert.equal(addZone(empty(), { label: "Solo" }, opts).zone.x, 0, "works on an empty canvas");
});

test("move to zone places cards in free slots and grows the zone", () => {
	const notes = [note("a.md"), note("b.md"), note("c.md")];
	const first = syncDesk(empty(), notes, opts);
	const { data, zone } = addZone(first.data, { label: "Today", color: "5" }, { ...opts, columns: 1 }, { newId: () => "z", anchorId: INBOX_ID });
	const ids = data.nodes.filter((x) => x.type === "file").map((x) => x.id);
	const moved = moveToZone(data, [...ids, "z", INBOX_ID], "z", { ...opts, columns: 1 })!;
	const z = moved.nodes.find((x) => x.id === "z")!;
	const cards = moved.nodes.filter((x) => x.type === "file");
	assert.deepEqual([z.x, z.y], [zone.x, zone.y]);
	for (const c of cards) {
		assert.ok(centreInside(c, z));
		assert.ok(c.y + c.height <= z.y + z.height && c.x + c.width <= z.x + z.width, "zone grew to fit");
	}
	noOverlaps(cards);
	assert.equal(moveToZone(moved, ids, "z", opts), null, "already there: nothing to do");
	assert.equal(moveToZone(moved, ids, "missing", opts), null);
	// The next sync gives the cards the zone's colour.
	const synced = syncDesk(moved, notes, { ...opts, inheritZoneColor: true });
	assert.ok(synced.data.nodes.filter((x) => x.type === "file").every((x) => x.color === "5"));
});

test("move to zone takes the cards the arrows lead to, keeping their arrangement", () => {
	const data: CanvasData = {
		nodes: [
			{ id: "z", type: "group", label: "Today", x: 5000, y: 0, width: 500, height: 500 },
			{ id: "root", type: "file", file: "a.md", x: 0, y: 0, width: 400, height: 400 },
			{ id: "kid", type: "text", x: 500, y: 100, width: 200, height: 60 },
			{ id: "grandkid", type: "text", x: 800, y: 300, width: 200, height: 60 },
			{ id: "parent", type: "text", x: -400, y: 0, width: 200, height: 60 },
			{ id: "loose", type: "text", x: 0, y: 900, width: 200, height: 60 },
		],
		edges: [
			{ id: "e0", fromNode: "parent", toNode: "root" },
			{ id: "e1", fromNode: "root", toNode: "kid" },
			{ id: "e2", fromNode: "kid", toNode: "grandkid" },
			{ id: "e3", fromNode: "grandkid", toNode: "root" }, // a cycle must not hang
		],
	};
	const moved = moveToZone(data, ["root"], "z", opts)!;
	const at = (id: string) => moved.nodes.find((x) => x.id === id)!;
	const z = at("z");
	for (const id of ["root", "kid", "grandkid"]) {
		assert.ok(at(id).x >= z.x && at(id).x + at(id).width <= z.x + z.width, `${id} inside zone (x)`);
		assert.ok(at(id).y >= z.y && at(id).y + at(id).height <= z.y + z.height, `${id} inside zone (y)`);
	}
	assert.deepEqual([at("kid").x - at("root").x, at("kid").y - at("root").y], [500, 100], "shape kept");
	assert.deepEqual([at("grandkid").x - at("root").x, at("grandkid").y - at("root").y], [800, 300]);
	assert.deepEqual([at("parent").x, at("loose").y], [-400, 900], "parents and unrelated cards stay");
	assert.equal(moveToZone(moved, ["root"], "z", opts), null);

	// Selecting a parent and its child moves them once, as one block.
	const both = moveToZone(data, ["kid", "root"], "z", opts)!;
	const b = (id: string) => both.nodes.find((x) => x.id === id)!;
	assert.deepEqual([b("kid").x - b("root").x, b("kid").y - b("root").y], [500, 100]);
});

test("a finished card takes its children to Done, but not notes that are still open", () => {
	const notes = [note("parent.md"), note("openkid.md")];
	const first = syncDesk(empty(), notes, move);
	const id = (p: string) => first.data.nodes.find((x) => x.file === p)!.id;
	const parent = first.data.nodes.find((x) => x.file === "parent.md")!;
	first.data.nodes.push({ id: "memo", type: "text", x: parent.x + 20, y: parent.y + 2000, width: 200, height: 60 });
	first.data.edges.push(
		{ id: "e1", fromNode: id("parent.md"), toNode: "memo" },
		{ id: "e2", fromNode: id("parent.md"), toNode: id("openkid.md") },
	);

	const after = [note("parent.md", 0, 1), note("openkid.md")];
	const done = syncDesk(first.data, after, move);
	const at = (r: typeof done, key: string) => r.data.nodes.find((x) => x.id === key || x.file === key)!;
	const zone = at(done, DONE_ID);
	assert.ok(centreInside(at(done, "parent.md"), zone));
	assert.ok(centreInside(at(done, "memo"), zone), "the attached memo came along");
	assert.deepEqual(
		[at(done, "memo").x - at(done, "parent.md").x, at(done, "memo").y - at(done, "parent.md").y],
		[20, 2000],
		"arrangement kept",
	);
	assert.ok(zone.y + zone.height >= at(done, "memo").y + 60, "Done grew to hold the block");
	assert.deepEqual(at(done, "openkid.md"), at(first, "openkid.md"), "the open note stayed put");
	assert.equal(syncDesk(done.data, after, move).changed, false);

	// Reopened: back to the Inbox, memo included.
	const back = syncDesk(done.data, notes, move);
	const inbox = at(back, INBOX_ID);
	assert.ok(centreInside(at(back, "parent.md"), inbox));
	assert.deepEqual([at(back, "memo").x - at(back, "parent.md").x, at(back, "memo").y - at(back, "parent.md").y], [20, 2000]);
	assert.equal(syncDesk(back.data, notes, move).changed, false);
});

// The zone engine's own rules (tidying, pinning, shrinking) are tested in Canvas Arbor, which
// shares the engine; here only what the sync makes of them.

test("tidy inside a sync settles in one go", () => {
	const zoned = { ...opts, growZones: true, onComplete: "move" as const };
	const notes = [note("a.md"), note("b.md"), note("c.md")];
	const first = syncDesk(empty(), notes, zoned);
	const a = first.data.nodes.find((x) => x.file === "a.md")!;
	a.width = 900;
	a.height = 900;
	const r = syncDesk(first.data, notes, zoned);
	const cards = r.data.nodes.filter((x) => x.type === "file");
	noOverlaps(cards);
	const inbox = r.data.nodes.find((x) => x.id === INBOX_ID)!;
	assert.ok(cards.every((c) => contains(inbox, c)));
	assert.equal(syncDesk(r.data, notes, zoned).changed, false);
});

test("zone map: a new Pensatorium's Done zone is joined to the Inbox and sits beside it", () => {
	const first = syncDesk(empty(), [note("a.md"), note("b.md")], { ...move, growZones: true });
	assert.ok(zonesOrbitInbox(first.data), "only the Inbox: zones will orbit it");
	const second = syncDesk(first.data, [note("a.md", 0, 1), note("b.md")], { ...move, growZones: true });
	const inbox = second.data.nodes.find((x) => x.id === INBOX_ID)!;
	const done = second.data.nodes.find((x) => x.id === DONE_ID)!;
	assert.ok(second.data.edges.some((e) => e.fromNode === INBOX_ID && e.toNode === DONE_ID), "arrow Inbox → Done");
	assert.equal(done.x, inbox.x + inbox.width + 160, "Done one map gap to the right of the Inbox");
	assert.equal(done.y + done.height / 2, inbox.y + inbox.height / 2, "centred on the Inbox");
	const third = syncDesk(second.data, [note("a.md", 0, 1), note("b.md")], { ...move, growZones: true });
	assert.equal(third.changed, false, "second run changes nothing");
});

test("zone map: desks with zones placed by hand are left alone until linked", () => {
	const data: CanvasData = {
		nodes: [
			{ id: INBOX_ID, type: "group", label: "Inbox", x: 0, y: 0, width: 920, height: 480 },
			{ id: "z", type: "group", label: "Today", x: 3000, y: 2000, width: 920, height: 480 },
		],
		edges: [],
	};
	assert.equal(zonesOrbitInbox(data), false);
	const r = syncDesk(data, [], grow);
	assert.equal(r.data.nodes.find((x) => x.id === "z")!.x, 3000, "not moved");
	const linked = linkZonesTo(data, INBOX_ID)!;
	assert.ok(zonesOrbitInbox(linked));
	const arranged = syncDesk(linked, [], grow);
	const z = arranged.data.nodes.find((x) => x.id === "z")!;
	assert.equal(z.x, 920 + 160, "now beside the Inbox");
	assert.equal(syncDesk(arranged.data, [], grow).changed, false, "second run changes nothing");
	const added = addMapZone(arranged.data, INBOX_ID, "child", opts, { label: "Later" })!;
	const later = added.data.nodes.find((x) => x.id === added.zone.id)!;
	assert.ok(later.x + later.width <= 0, "the next zone balances on the left");
});

/**
 * A desk whose Inbox has two map zones, A and B, each with a card; then A dragged (with its card)
 * right over B. Returns the synced desk and the dragged one.
 */
function dropAOverB() {
	const base: CanvasData = {
		nodes: [
			{ id: INBOX_ID, type: "group", label: "Inbox", x: 0, y: 0, width: 920, height: 480 },
			{ id: "a", type: "group", label: "A", x: 3000, y: 0, width: 920, height: 480 },
			{ id: "b", type: "group", label: "B", x: 3000, y: 3000, width: 920, height: 480 },
			{ id: "st-a", type: "file", file: "a.md", x: 3040, y: 40, width: 400, height: 400 },
			{ id: "st-b", type: "file", file: "b.md", x: 3040, y: 3040, width: 400, height: 400 },
		],
		edges: [],
	};
	const notes = [note("a.md"), note("b.md")];
	let r = syncDesk(linkZonesTo(base, INBOX_ID)!, notes, grow);
	r = syncDesk(r.data, notes, { ...grow, stay: r.homes });
	assert.equal(r.changed, false);
	const data = structuredClone(r.data);
	const A = data.nodes.find((x) => x.id === "a")!;
	const B = data.nodes.find((x) => x.id === "b")!;
	const [dx, dy] = [B.x - A.x, B.y - A.y];
	for (const id of ["a", "st-a"]) {
		const n = data.nodes.find((x) => x.id === id)!;
		n.x += dx;
		n.y += dy;
	}
	return { notes, synced: r, data };
}

test("zone map: a card stays in its zone when another zone is dropped over it", () => {
	const { notes, synced: r, data } = dropAOverB();
	const after = syncDesk(data, notes, { ...grow, stay: r.homes });
	assert.equal(after.homes!.get("st-a")?.zone, "a");
	assert.equal(after.homes!.get("st-b")?.zone, "b");
	assert.deepEqual(
		after.data.nodes.filter((x) => x.type === "group").map((g) => [g.id, g.x, g.y]),
		r.data.nodes.filter((x) => x.type === "group").map((g) => [g.id, g.x, g.y]),
		"A goes back to its place",
	);
});

test("zone map: a zone dropped on another one by Canvas Arbor becomes its child, with its cards", () => {
	const { notes, synced: r, data } = dropAOverB();
	// Arbor, after A was held over B: the Inbox's arrow to A now comes from B.
	data.edges = data.edges.filter((e) => e.toNode !== "a");
	data.edges.push({ id: "b-a", fromNode: "b", toNode: "a", fromSide: "right", toSide: "left" });
	const after = syncDesk(data, notes, { ...grow, stay: r.homes });
	assert.equal(after.homes!.get("st-a")?.zone, "a", "A's card stays in A");
	assert.equal(after.homes!.get("st-b")?.zone, "b");
	const a = after.data.nodes.find((x) => x.id === "a")!;
	const b = after.data.nodes.find((x) => x.id === "b")!;
	assert.ok(a.x >= b.x + b.width, "A sits beside B, as its child");
	assert.ok(!overlap(a, b));
	assert.ok(contains(a, after.data.nodes.find((x) => x.id === "st-a")!), "and its card went with it");
	assert.equal(syncDesk(after.data, notes, { ...grow, stay: after.homes }).changed, false);
});

test("a card in no zone is pushed out of a zone that grows over it, and a dragged card changes zone", () => {
	let r = syncDesk(empty(), [note("a.md")], grow);
	const inbox = () => r.data.nodes.find((x) => x.id === INBOX_ID)!;
	r.data.nodes.push({ id: "memo", type: "text", x: inbox().x + inbox().width + 60, y: inbox().y, width: 300, height: 100 });
	r = syncDesk(r.data, [note("a.md")], { ...grow, stay: r.homes });
	assert.equal(r.homes!.get("memo")?.zone, undefined);
	// Three more notes: the Inbox grows to the right, over the memo.
	const notes = [note("a.md"), note("b.md"), note("c.md"), note("d.md")];
	r = syncDesk(r.data, notes, { ...grow, stay: r.homes });
	const memo = () => r.data.nodes.find((x) => x.id === "memo")!;
	assert.equal(r.homes!.get("memo")?.zone, undefined, "the memo stays out of the Inbox");
	assert.ok(!overlap(inbox(), memo()), "and is pushed out of it");
	assert.equal(syncDesk(r.data, notes, { ...grow, stay: r.homes }).changed, false);
	// Dragged into the Inbox by hand: it joins.
	Object.assign(memo(), { x: inbox().x + 20, y: inbox().y + 20 });
	r = syncDesk(r.data, notes, { ...grow, stay: r.homes });
	assert.equal(r.homes!.get("memo")?.zone, INBOX_ID);
});

test("a card dragged into a zone takes the cards below it along", () => {
	let r = syncDesk(empty(), [note("a.md")], grow);
	const inbox = () => r.data.nodes.find((x) => x.id === INBOX_ID)!;
	r.data.nodes.push(
		{ id: "p", type: "text", x: inbox().x, y: inbox().y + 3000, width: 300, height: 100 },
		{ id: "k", type: "text", x: inbox().x + 400, y: inbox().y + 3000, width: 300, height: 100 },
	);
	r.data.edges.push({ id: "pk", fromNode: "p", toNode: "k" });
	r = syncDesk(r.data, [note("a.md")], { ...grow, stay: r.homes });
	assert.equal(r.homes!.get("k")?.zone, undefined);
	const p = r.data.nodes.find((x) => x.id === "p")!;
	Object.assign(p, { x: inbox().x + 20, y: inbox().y + 20 }); // only the parent is dragged
	r = syncDesk(r.data, [note("a.md")], { ...grow, stay: r.homes });
	assert.equal(r.homes!.get("p")?.zone, INBOX_ID);
	assert.equal(r.homes!.get("k")?.zone, INBOX_ID, "its child came along");
	assert.equal(syncDesk(r.data, [note("a.md")], { ...grow, stay: r.homes }).changed, false);
});

test("cards show the task section of the notes that have it, and follow the setting", () => {
	// c.canvas has the heading too, as far as `has` knows: only notes get a section.
	const withSection = { ...opts, section: { subpath: "#Tasks", has: (p: string) => p !== "b.md" } };
	const notes = [note("a.md"), note("b.md"), note("c.canvas")];
	const first = syncDesk(empty(), notes, withSection);
	const card = (r: typeof first, path: string) => r.data.nodes.find((x) => x.file === path);
	assert.equal(card(first, "a.md")?.subpath, "#Tasks");
	assert.equal(card(first, "b.md")?.subpath, undefined);
	assert.equal(card(first, "c.canvas")?.subpath, undefined);
	assert.equal(syncDesk(first.data, notes, withSection).changed, false, "second run changes nothing");

	const off = syncDesk(first.data, notes, opts);
	assert.equal(card(off, "a.md")?.subpath, undefined, "setting cleared: whole note again");
	assert.equal(syncDesk(off.data, notes, opts).changed, false);
});

test("a card added by hand keeps the section it shows", () => {
	const data: CanvasData = { nodes: [{ id: "mine", type: "file", file: "a.md", subpath: "#Other", x: 0, y: 0, width: 400, height: 400 }], edges: [] };
	const r = syncDesk(data, [note("a.md")], { ...opts, section: { subpath: "#Tasks", has: () => true } });
	assert.equal(r.data.nodes.find((x) => x.id === "mine")?.subpath, "#Other");
});

test("later: a note with only future tasks waits in Later, sorted, and comes back to the Inbox on its day", () => {
	const later = (today: string) => ({ ...move, later: { label: "Later", today } });
	const wake = (path: string, day: string | null) => ({ ...note(path), wake: day });
	const notes = [wake("a.md", null), wake("nov.md", "2027-11-01"), wake("mar.md", "2027-03-01")];
	const first = syncDesk(empty(), notes, later("2026-12-16"));
	const zone = first.data.nodes.find((n) => n.id === LATER_ID)!;
	const get = (r: typeof first, p: string) => r.data.nodes.find((n) => n.file === p)!;
	assert.ok(centreInside(get(first, "a.md"), first.data.nodes.find((n) => n.id === INBOX_ID)!), "a can be done now: Inbox");
	assert.ok(centreInside(get(first, "mar.md"), zone) && centreInside(get(first, "nov.md"), zone), "the others wait");
	assert.ok(get(first, "mar.md").x < get(first, "nov.md").x, "soonest first");
	assert.equal(syncDesk(first.data, notes, later("2026-12-16")).changed, false, "a second sync changes nothing");

	// A normal task added to nov.md: it comes back. Ticked again: it goes back to Later, sorted.
	const busy = syncDesk(first.data, [notes[0], wake("nov.md", null), notes[2]], later("2026-12-16"));
	const inbox = busy.data.nodes.find((n) => n.id === INBOX_ID)!;
	assert.ok(centreInside(get(busy, "nov.md"), inbox));
	const asleep = syncDesk(busy.data, notes, later("2026-12-17"));
	const z = asleep.data.nodes.find((n) => n.id === LATER_ID)!;
	assert.ok(centreInside(get(asleep, "nov.md"), z));
	assert.ok(get(asleep, "mar.md").x < get(asleep, "nov.md").x || get(asleep, "mar.md").y < get(asleep, "nov.md").y);

	// Its day comes: back to the Inbox. A card dragged to another zone is fetched from there too.
	const march = syncDesk(asleep.data, notes, later("2027-03-01"));
	assert.ok(centreInside(get(march, "mar.md"), march.data.nodes.find((n) => n.id === INBOX_ID)!));
	assert.ok(centreInside(get(march, "nov.md"), march.data.nodes.find((n) => n.id === LATER_ID)!));
	noOverlaps(march.data.nodes.filter((n) => n.type === "file"));
});

test("later: without the option nothing moves, and a finished note leaves Later for Done", () => {
	const notes = [{ ...note("nov.md"), wake: "2027-11-01" }];
	const off = syncDesk(empty(), notes, move);
	assert.ok(!off.data.nodes.some((n) => n.id === LATER_ID));
	const on = syncDesk(empty(), notes, { ...move, later: { label: "Later", today: "2026-12-16" } });
	const done = syncDesk(on.data, [note("nov.md", 0, 1)], { ...move, later: { label: "Later", today: "2026-12-16" } });
	assert.ok(centreInside(done.data.nodes.find((n) => n.file === "nov.md")!, done.data.nodes.find((n) => n.id === DONE_ID)!));
});

test("later: floats on its own, under Done, with its colour; an arrow to it from a zone goes", () => {
	const o = { ...move, later: { label: "Later", today: "2026-12-16", color: "5" } };
	const start = syncDesk(empty(), [note("a.md")], o);
	const first = syncDesk(start.data, [note("a.md", 0, 1)], o); // a new desk: Done joins the Inbox
	const withLater = syncDesk(first.data, [note("a.md", 0, 1), { ...note("b.md"), wake: "2027-11-01" }], o);
	const later = withLater.data.nodes.find((n) => n.id === LATER_ID)!;
	const done = withLater.data.nodes.find((n) => n.id === DONE_ID)!;
	assert.equal(later.color, "5");
	assert.ok(!withLater.data.edges.some((e) => e.toNode === LATER_ID), "not in the zone map");
	assert.ok(withLater.data.edges.some((e) => e.toNode === DONE_ID), "Done still is");
	assert.ok(later.y >= done.y + done.height && Math.abs(later.x - done.x) < 1, "under Done");

	withLater.data.edges.push({ id: "st-old", fromNode: INBOX_ID, toNode: LATER_ID });
	delete later.color;
	const fixed = syncDesk(withLater.data, [note("a.md", 0, 1), { ...note("b.md"), wake: "2027-11-01" }], o);
	assert.ok(!fixed.data.edges.some((e) => e.toNode === LATER_ID));
	assert.equal(fixed.data.nodes.find((n) => n.id === LATER_ID)!.color, "5");
});

test("done: the note finished last comes first", () => {
	const notes = ["a.md", "b.md", "c.md"].map((p) => note(p));
	const first = syncDesk(empty(), notes, move);
	const finished = [
		{ ...note("a.md", 0, 1), doneAt: "2026-12-10", mtime: 5 },
		{ ...note("b.md", 0, 1), doneAt: "2026-12-16", mtime: 1 },
		{ ...note("c.md", 0, 1), doneAt: "2026-12-16", mtime: 9 }, // same day, changed later
	];
	const done = syncDesk(first.data, finished, move);
	const order = done.data.nodes
		.filter((n) => n.type === "file")
		.sort((x, y) => x.y - y.y || x.x - y.x)
		.map((n) => n.file);
	assert.deepEqual(order, ["c.md", "b.md", "a.md"]);
	assert.equal(syncDesk(done.data, finished, move).changed, false, "a second sync changes nothing");
});

test("the scratch note gets no task card, and its card is never moved or coloured", () => {
	const o = { ...move, scratch: "Scratch.md" };
	const none = syncDesk(empty(), [note("Scratch.md"), note("a.md")], o);
	assert.ok(!none.data.nodes.some((n) => n.file === "Scratch.md"), "no card of its own");
	// A card of it made by an earlier version (a task card, with our prefix) stays as it is.
	none.data.nodes.push({ id: "st-old", type: "file", file: "Scratch.md", x: -900, y: 0, width: 400, height: 400 });
	const kept = syncDesk(none.data, [note("Scratch.md", 0, 2), note("a.md")], o);
	const card = kept.data.nodes.find((n) => n.file === "Scratch.md")!;
	assert.deepEqual([card.x, card.y, card.color], [-900, 0, undefined], "not filed in Done, not coloured");
});

test("done: old cards leave, not those joined by arrows, just closed, or of notes changed since", () => {
	const day = (d: string) => ({ doneAt: d, mtime: Date.parse(d) });
	const names = ["old.md", "new.md", "joined.md", "edited.md", "pinned.md"];
	const start = syncDesk(empty(), names.map((p) => note(p)), move);
	const id = (p: string) => start.data.nodes.find((n) => n.file === p)!.id;
	start.data.nodes.push({ id: "mine", type: "text", text: "x", x: 9000, y: 0, width: 100, height: 100 });
	start.data.edges.push({ id: "e", fromNode: id("joined.md"), toNode: "mine" });
	const notes = [
		{ ...note("old.md", 0, 1), ...day("2026-10-01") },
		{ ...note("new.md", 0, 1), ...day("2026-12-20") },
		{ ...note("joined.md", 0, 1), ...day("2026-10-01") },
		{ ...note("edited.md", 0, 1), doneAt: "2026-10-01", mtime: Date.parse("2026-12-21") },
		{ ...note("pinned.md", 0, 1), ...day("2026-10-01") },
	];
	const o = { ...move, pinned: [id("pinned.md")], clearDone: { day: "2026-11-22", ms: Date.parse("2026-11-22") } };
	const done = syncDesk(start.data, notes, o);
	assert.deepEqual(done.removed, ["old.md"]);
	const again = syncDesk(done.data, notes, o);
	assert.equal(again.changed, false, "it doesn't come back");
	const reopened = syncDesk(done.data, [{ ...note("old.md"), mtime: 1 }, ...notes.slice(1)], o);
	assert.deepEqual(reopened.added, ["old.md"], "reopened, it does");
});
