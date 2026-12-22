# Canvas Pensum: notes for Claude

Obsidian plugin by `Akatrielaiic`. A spatial task manager: every note with open tasks lands as a card on one canvas, the **Pensatorium**. Sister plugin: [Canvas Arbor](https://github.com/Akatrielaiic/canvas-arbor) (mind maps on Canvas). Clone both side by side (`../canvas-arbor`); several things below depend on it.

Read `README.md` (what it does), `docs/FRAMEWORK.md` (principles, architecture, roadmap; in Italian) and `CHANGELOG.md` before changing behaviour.

## Working on this project

- Code, UI text, README and commits are in English.
- Releases are how changes reach the maintainer: he installs through **BRAT** and tests each release in a real vault (Obsidian 1.15 on macOS, also iOS). Nothing is tried until it is released.
- **You cannot run Obsidian.** Anything touching the UI or canvas internals is untested until the maintainer tries it: say so plainly, and say what was verified (tests, build, reading Obsidian's bundle).
- Decisions already taken, don't reopen unprompted: cards show the whole note (no compact cards); no "New zone" button (zones are created from *Move to zone*); Canvas Arbor keeps Enter = new node even inside note cards; no translations.

## Commands

```bash
npm install
npm test              # node --test on tests/*.test.ts (native TypeScript, Node 24+)
npm run build         # tsc --noEmit + esbuild -> main.js
npm run check:shared  # shared files still match Canvas Arbor's copies
```

## Releasing

1. Set the version in `package.json`, then `npm_package_version=X.Y.Z node version-bump.mjs` (updates `manifest.json`, `versions.json`) and `npm install --package-lock-only`.
2. Add a `CHANGELOG.md` entry. Run tests and build.
3. Commit, `git tag X.Y.Z` (no `v`), `git push origin main X.Y.Z`.
4. The `release.yml` workflow builds and creates the GitHub release with `main.js` and `manifest.json`. Check it finished: `gh run watch`, `gh release view X.Y.Z`.

`styles.css` is attached in `release.yml`, with `main.js` and `manifest.json`.

## Architecture

| File | Role |
|---|---|
| `src/zone-engine.ts` | Pure. Zones: place cards, move them, keep zones wrapped around contents without overlaps. **Shared verbatim with Canvas Arbor.** |
| `src/help.ts` | Adds rows to the canvas help modal. **Shared verbatim with Canvas Arbor.** |
| `src/sync.ts` | Pure. `(canvas data, notes with tasks) -> new canvas data`: Inbox, Done, Later, colours. |
| `src/zones.ts` | Pure. Which labelled zone each note sits in (for the note property). |
| `src/capture.ts` | Pure. Where a captured task goes inside a note: top of the note, or the task section (`insertInSection`, section added at the end when missing). |
| `src/scanner.ts` | Vault -> notes with open/done tasks: the metadata cache says which notes have tasks, those are read (cached by mtime) for their text and dates; other canvases' text cards via `scanCanvases`, the same way. Both collect done-date stamps by comparing with the previous read. |
| `src/repeat.ts` | Pure. Repeating tasks (`🔁`, a subset of the Tasks plugin's rules): `parseRepeat`, `nextDay`, `nextTask`. |
| `src/done-filter.ts` | CodeMirror only. The editor `transactionFilter` for done dates and the next repeating task. |
| `src/canvas-tasks.ts` | Pure. Tasks in a text (`textTasks`) or a canvas's text cards; start dates (`wakeDay`); ticking one; done dates (`doneStamps`, `stampText`, `stampCanvas`). |
| `src/canvas-card.ts` | A canvas's card on the Pensatorium: replaces Canvas's `canvas` embed factory (`app.embedRegistry.embedByExtension.canvas`) only when the embed's `sourcePath` is the desk, and shows Canvas's own picture plus the task list. Ticks go through the open canvas view (`node.setText`) if there is one, else `vault.process`. |
| `src/main.ts` | The plugin: commands, events, syncing, capture. |
| `src/live-canvas.ts` | An open canvas: Obsidian's undocumented objects (`LiveCanvas`, `LiveNode`), `dataOf`, `applyLive`. |
| `src/modals.ts` | Boxes that ask: task line, date and repeat, note picker, zone picker, new zone. |
| `src/guide.ts` | The icon and the welcome card's text. |
| `src/settings.ts` | Settings tab. |

Pure files have no Obsidian imports and are covered by `tests/`. Put new logic there when possible: it is the only part that can be verified without Obsidian. Shared fixtures and checks (`opts`, `grow`, `move`, `note`, `contains`, `noOverlaps`) live in `tests/helpers.ts`; one test file per module. The zone engine's own rules are tested in Canvas Arbor (`tests/zone-engine.test.ts`, `tests/zone-map.test.ts`), which shares it: here, only what `syncDesk` makes of them. Don't add engine-only tests on both sides.

**Shared files.** `src/zone-engine.ts`, `src/help.ts`, `src/motion.ts`, `scripts/check-shared.mjs` exist identically in both repos. Change both copies together and run `npm run check:shared`.

## Things that are easy to get wrong

- **DOM from another window.** Don't test DOM objects with `instanceof HTMLElement` / `HTMLInputElement` or `node.instanceOf(...)`, and don't use the global `window`/`document`/`activeDocument` for the app's DOM: in Obsidian 1.15 the plugin's globals may belong to another window (see the note on `window`). Check `nodeType` / `tagName`, and take the window or document from an element on screen (`el.ownerDocument`, `.defaultView`). Timers (`window.setTimeout`) are fine; `requestAnimationFrame` must come from the element's window.
- **The global `window` is not the app's window** (found in Canvas Arbor 0.15.5, Obsidian 1.15): listeners on it get key events (Obsidian forwards copies) but never pointer events. Register window listeners on `this.app.workspace.containerEl.win` (or the `win` of "window-open"). The pointerdown that settles glides never ran before 0.17.4.
- **Idempotence.** `syncDesk` and `tidyZones` must change nothing when run twice. The desk's own "modify" event triggers a sync, so a sync that keeps changing things loops forever. Every new rule needs a "second run changes nothing" test.
- **Ownership.** Only cards the plugin created (id prefix `st-`, kept from the first name "Spatial Tasks") are coloured, removed or filed in Done. Cards the user added by hand are only moved by explicit commands and by zone tidying. Don't rename the prefix: existing desks rely on it.
- **Writing an open canvas** (`applyLive` in `main.ts`). Position/size/colour changes go node by node (`moveAndResize`, `setColor`) so a card being typed in is not disturbed. Structural changes use `canvas.setData`, deferred while a node is being edited or dragged. A closed canvas is edited with `vault.process`.
- **Canvas internals are undocumented.** Everything is feature-checked (`?.`) and degrades to doing nothing. To see how Obsidian really behaves, read its bundle: `~/Library/Application Support/obsidian/obsidian-<version>.asar` is readable as text; search it with Python/regex (this is how the points below were established).
- **Keys.** No default hotkeys (Obsidian's guideline; its lint rule cannot be disabled). `Cmd/Ctrl+Shift+A` and `Cmd/Ctrl+Shift+M` are registered on each canvas view's `scope`. A scope runs only the **first** handler registered for a key, and Obsidian runs only the **first** command bound to a hotkey even if its `checkCallback` fails. Canvas Arbor registers `M` too, so each plugin exposes `zoneCommand(checking)` / `zoneKey()` and hands over to the other.
- **Division with Canvas Arbor.** Pensum looks after zones on the Pensatorium (`ownsCanvas(path)`); Arbor on every other canvas.
- **Editing a note card.** A card's embedded note is only loaded while on screen and reloads a moment after the file changes; `startEditing()` does nothing before that. See `writeInCard`. A note with only an empty `- [ ]` may not count as having an open task: `capturing` keeps its card on the desk meanwhile.
- **Zone map** (0.11.0). Arrows between top-level zones make a tree laid out around its root (`arrange` in `zone-engine.ts`, shared with Arbor). **The arrows hold the shape**: a root child's side is its arrow's `fromSide`, siblings come in the order of their arrows; positions never decide, so a dragged zone goes back. Placement and balancing are Arbor's node rules too (`join`, `balanceRoot` in the engine, threshold 5 like Arbor's default `balanceFrom`): a root's new child goes to the side with less reach, from 5 children on the ring is re-split evenly on every add, on Alt moves (swap with the ring neighbour) and on *Arrange zones around Inbox*. Done joins through `joinZoneMap`. Same rules as Arbor's node maps: the root's children clockwise (right top to bottom, then left bottom to top: on the left the first arrow is the bottom zone), deeper levels top to bottom. Alt+Up/Down (`moveMapZone`) move one step and, for the root's children, cross to the other side at the ends. Canvas `setData` keeps existing edges in their old order, so `applyLive` removes the edges first when their order changes. Map zones are never nested, and the sync passes `stay` (card id -> zone id, `this.homes`, plus cards it places itself) so a zone dropped over another doesn't take its cards. It runs inside `tidyZones`, and each map then moves as one piece when pushing overlaps apart. On the desk the root is the Inbox. `zonesOrbitInbox` (sync.ts) decides whether new zones (Done, *New zone*, a new name in *Move to zone*) are joined to the Inbox: yes when it already has a zone arrow or is the only zone. Shift+Tab / Shift+Enter on a selected zone are handled by `onZoneKey` (window capture listener); Arbor leaves them to Pensum on the desk.
- **One sync at a time** (0.23.0). `sync()` queues `runSync()`; never await `sync()` from inside `runSync`, it would wait for itself.
- **Membership changes only by hand** (Arbor 0.12.0 / Pensum 0.15.0): `stay` is `Map<id, Home>` (`{zone?, x?, y?}`, no zone = in none). A remembered card keeps its zone, or no zone, unless moved by hand: in the `moved` set when given (Arbor tracks pointer drags in `zones.dragStart/dragEnd`, because its own layouts move nodes too), else when its position differs from the record (Pensum, whose only moves go through the sync). A card moved by hand takes along the cards below it that shared its old zone (`byHandFrom` in `homes`). A card with no record under another card takes that card's zone, once a tidy is remembered (records with a position). Cards in no zone are pushed off the zones (`pushOff`) in `tidyZones` and, for map zones, in `arrangeZoneMaps`.
- **No Tasks plugin** (0.19.0). Pensum reads tasks from the text itself and writes dates in Tasks' emoji format (`🛫` start, `✅` done) so the two stay compatible, but it never calls Tasks. Due/scheduled colours were dropped; `formerColors` takes red/orange back once (the old `colorByDue` key in data.json triggers it). Done dates: a task is followed by its text (minus the `✅` date) between two reads of the same file, so the first read after load never stamps anything; cancelled (`-`) tasks get none. Stamps are written with `vault.process` after the scan, line checked again. Since 0.20.0 two faster paths come first: an editor `transactionFilter` (main.ts) appends/removes the date in the same transaction as a one-line tick (`doneEdit`), and `stampNow` on vault `modify` re-reads just that file (`readNote`, sharing `noteCache`, so the sync's scan sees nothing new). Both check for an existing `✅`, so the paths never stamp twice. Later never joins the zone map (`ensureGroup` skips `joinZoneMap` for `LATER_ID`, step 3b drops zone arrows to it, `arrangeZones` filters them). **Later** (0.18.0): a note whose open tasks all have a future `🛫` waits in `LATER_ID`, re-laid in date order on every sync. The scratch note (`captureNote`, `opts.scratch`) is filtered out of the notes and out of `ourCards`, so it never gets a card and a card of it is never touched. *Send to note* (`sendToNote`, Alt+M through the same CM6 keydown handler as Alt+R) writes with `writeToNote` (shared with `captureTo`) and removes the lines only if they are unchanged after the picker. Done (move mode) is re-laid the same way (`sortZone` in sync.ts, through `placeBlocks` in the engine, which does not search from the first slot for each card: with `placeBlock` per card 1000 cards took 0.9 s), latest `doneAt` first, then `mtime` (both from the scanner).

## State and ideas

Not yet done, in rough order of value: verify on iPad; record the GIFs listed in `docs/media/README.md` and uncomment their lines in the README; submit to the community directory (via community.obsidian.md with the maintainer's Obsidian account; he does this himself) after a period of real use.

Ideas discussed and not started: open-task counter in zone labels; "Clear Done" command; distinct look for Inbox/Done (needs a `styles.css`); several Pensatoria, each with its own filter.

## Task section and canvas cards (0.17.0)

- **Task section.** With `taskSection` set, `syncDesk` (step 5, option `section`) gives our `.md` cards `subpath: "#<heading text>"` when the note has that heading (metadata cache, same level), and removes it otherwise. Canvas resolves the subpath and shows only that section. Only `st-` cards; a subpath change goes through `setData` in `applyLive` (deferred while a card is edited). Unverified in Obsidian: typing in a section card, and `writeInCard` with it. Section cards get the note name as title: `markSectionCards` sets `--pensum-title` and `data-pensum-section` on the node's `contentEl` (kept across child reloads), `styles.css` draws it with the inline-title variables and hides `.el-hN` of the section level; a MutationObserver on the desk (`watchDesk`) marks cards Canvas draws later.
- **Canvas cards.** See `canvas-card.ts`. Canvas re-registers its embed factory if the core plugin is turned off and on, which drops ours until Pensum reloads.

## Gliding moves (0.16.0)

`src/motion.ts` (shared with Arbor) animates moves: `applyLive` calls `glide(node, from, to)` for each card or zone that moved, and the card walks there over 180 ms through `moveAndResize`, so Canvas redraws arrows with it. **Halfway through a glide, positions are not real**, and the sync spots hand moves by position: read the live canvas only through `dataOf(live)`, which settles (finishes) any glide first. Pointerdown and keydown settle too. Off with the `animate` setting and with reduced motion. Setting the data with `setData` (the heavy path in `applyLive`) is not animated.

