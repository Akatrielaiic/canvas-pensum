# Canvas Pensum

A spatial task manager for [Obsidian](https://obsidian.md), built on the native Canvas.

Every note that has open tasks (`- [ ]`) lands as a card on one infinite canvas, the **Pensatorium**. You arrange the cards by hand; the plugin only keeps it complete.

<!-- GIF (uncomment when recorded): ![A task written in a note appears as a card in the Inbox](docs/media/task-to-card.gif) -->

> Status: early, in active development.

## How it works

- **Open Pensatorium** (ribbon icon or command) creates `Pensatorium.canvas` and fills it.
- New notes with open tasks appear in the **Inbox** group. Drag them wherever you like.
- Cards are the notes themselves: tick a checkbox on the card and the note is updated. Nothing is copied.
- When a note has no open tasks left, its card turns green and moves to the **Done** zone, along with the cards its arrows lead to (or stays put, or is removed: your choice). Delete cards from Done whenever you like; the notes are untouched, and a note only comes back if it gets a new open task.
- Apart from that, the plugin never moves or deletes a card you placed, and never touches cards you added by hand.

<!-- GIF (uncomment when recorded): ![Ticking the last task turns the card green and moves it to Done](docs/media/done.gif) -->

### Adding tasks

- **Add task to this note** in a card's menu does the same for that card's note, without asking which.
- **Add task to a note** (**Cmd/Ctrl+Shift+A** on any canvas, or the button among the canvas controls on the right of the Pensatorium) asks which note, with search. Type a name that doesn't exist and press Enter to create the note. With one card selected, its note is the first suggestion. On the Pensatorium, the empty task is written, the view zooms to the note's card (like *Zoom to selection*) and the cursor lands on the task inside it, so you type it in the note itself, with the Tasks plugin's suggestions. Anywhere else, you type the task in a one-line box and press Enter, without leaving what you were doing. Either way it goes in the note's task section (`## Tasks`, see [A section for tasks](#a-section-for-tasks)), under a heading that links to the day:

  ```markdown
  ## Tasks
  ### [[2026-11-16]]
  - [ ] Call back
  ```

  A second task on the same day joins that heading. The heading and its date format can be changed or turned off in the settings.
- **Add task to the scratch note** writes to your scratch note (below), for things to sort later.

### A scratch note, and Send to note

Jot things down in the **scratch note** (`Scratch.md` by default; set your own in the settings) before they become tasks: a new Pensatorium shows it to the left of the guide, and *Add the scratch note card* puts it on any desk. It never gets a task card of its own, and is never moved or coloured.

Then sort it: with the cursor on a line, or several lines selected, press **Alt+M** (*Send to note…*), pick a note (or type a new name) and the lines go there as tasks, in its task section under today's date, like *Add task to a note*, and leave the scratch note. A note linked in the lines (`call about the quote [[Acme]]`) is offered first, and the link to it is dropped; a `🛫` date stays. It works in any note or card, not only the scratch note. Turn the key off with *Alt+M to send to a note* in the settings.
- Or write `- [ ]` straight in a card: cards are the notes themselves.

### A section for tasks

*Task section* in the settings (`## Tasks` by default) keeps a note's tasks in one section and the rest of the note for general information:

```markdown
---
client: Rossi Srl
---
# Rossi Srl

What the note is about, contacts, agreements…

## Tasks
### [[2026-12-15]]
- [ ] Send the F24
```

New tasks go under that heading, grouped by day; a note without it gets it at the end. On the Pensatorium, the card of a note with that heading shows only the section, under the note's name, so the desk shows tasks and the note keeps its information on top. When a task is written outside the section too, the card shows the whole note, so no task is hidden. Empty the setting to put tasks at the top of the note and show whole notes, as before.

### Tasks in other canvases

A canvas whose text cards have open tasks gets a card too, and lands in the Inbox like a note. The card shows the canvas's name as its title (click it to open the canvas), Canvas's small picture of it, and its tasks below: tick them right there, and the tick is written in the text card they come from. When none are left open, the card turns green and goes to Done.

Only the canvas's text cards count: a note card on it has its own card on the Pensatorium already. Turn it off with *Canvases with tasks* in the settings; *Canvas picture* hides the picture and keeps just the name and the tasks.

<!-- GIF (uncomment when recorded): ![Add task to a note: pick the note, the cursor lands in its card](docs/media/add-task.gif) -->

### Keys

Canvas Pensum sets no global hotkeys of its own. Its keys live on the canvas: **Cmd/Ctrl+Shift+A** adds a task to a note from any canvas, and **Cmd/Ctrl+Shift+M** moves the selected cards to a zone on the Pensatorium. They only exist while a canvas is in front, so they can't clash with keys you use elsewhere, and one setting turns them off.

To add tasks from anywhere in Obsidian, press *Use ⇧⌘A everywhere* in the settings (recommended), or bind any key to *Add task to a note* in Settings → Hotkeys.

### Done dates

A task you tick gets the day it was done at its end, `✅ 2026-12-16`; untick it and the date goes. It works wherever you tick it (a note, a card, another canvas), in the notes and canvases the Pensatorium reads. While you write, the date comes in the same edit as the tick (one undo takes both away) and the cursor goes to the end of the line, after it, ready for Enter; ticked in reading view or on a card, it follows as soon as the file is saved. Turn it off with *Done date* in the settings. The Done zone is sorted by it: the note finished last comes first (for notes finished the same day, the one changed last); cards dragged around inside Done go back to their place. After 30 days a card leaves the Pensatorium (*Days in the Done zone* in the settings, 0 to keep them all); the note is never touched.

> **Tip:** bind **Alt+Enter** to Obsidian's own *Toggle checkbox status* (Settings → Hotkeys). Pressed on a line, it makes it a task; pressed again, it ticks it, and the done date follows.

No other plugin is needed. Dates are written as the [Tasks](https://github.com/obsidian-tasks-group/obsidian-tasks) plugin writes them (`🛫`, `✅`), so they stay readable by it if you use it; Canvas Pensum doesn't rely on it.

### Zones

A zone is a named group on the Pensatorium (`Today`, `This week`, `Waiting`…).

<!-- GIF (uncomment when recorded): ![Move to zone: select cards, type a new zone name, press Enter](docs/media/move-to-zone.gif) -->
<!-- GIF (uncomment when recorded): ![A zone grows and shrinks as cards are dragged in and out](docs/media/responsive-zone.gif) -->

- **New zone** (command) asks for a name and a colour and adds an empty zone next to the Inbox. Any group you draw yourself is a zone too.
- **Move to zone…** in a card's menu (or the *Move selected cards to zone* command, **Cmd/Ctrl+Shift+M**) sends the selected cards to a zone you pick from a list. Type a name that doesn't exist and press Enter to create that zone on the spot. Cards connected by arrows *from* the card (its children, and theirs) move with it and keep their arrangement. Dragging works as well.
- Zones are responsive: a zone wraps its cards with a margin and follows them. Drop a card in, resize one, add children with arrows, take a card out: the zone grows or shrinks to fit. It never gets smaller than an empty zone, so there is room to drop the next card. An empty zone keeps the size you gave it.
- Nothing overlaps: cards that would are pushed apart (right or down; the card you have selected stays put), and so are neighbouring zones, together with their cards. Cards joined by arrows move as one piece.
- A card reached by an arrow belongs to its parent's zone unless it sits in another zone. To detach it, drop it in another zone or remove the arrow.
- A card changes zone only when you move it: drag it in or out, or use *Move to zone…*; the cards its arrows lead to go with it. A zone that grows or a new zone never takes cards that aren't its own: cards in no zone are pushed out of the way.
- **Zone map.** Zones joined to the Inbox by arrows sit around it like a mind map in [Canvas Arbor](https://github.com/Akatrielaiic/canvas-arbor), clockwise: on the right from top to bottom, then on the left from bottom to top, evenly spaced; deeper zones sit further out, top to bottom. A new zone goes on the side that takes less room; from five zones round the Inbox on, the two sides are evened out whenever one is added. As a zone fills up or empties, the others move to keep the spacing, so the desk stays in order; a zone dragged out of place goes back. With a zone selected, **Shift+Tab** adds a zone beside it and **Shift+Enter** one below it, joined by an arrow, with the name ready for typing; **Alt+Up / Alt+Down** move it one step up or down; a zone joined to the Inbox goes round it, past the top or bottom of its column to the other side. Cards stay in their zone even if another zone is dropped over it.
  - On a new Pensatorium the zones are in the map from the start: every new zone, Done included, is joined to the Inbox.
  - On an existing one nothing moves until you run **Arrange zones around Inbox**, which joins every zone to the Inbox. Zones not joined by arrows stay where you put them.
- Cards and zones glide to their new place (about 0.2 s) instead of jumping, with their arrows attached. Turn it off with *Animate moves* in the settings; it is off when your system asks for reduced motion.
- Give a zone a colour and its cards take it. Done (green) wins over the zone's colour; a colour you set on a card by hand is kept, unless it matches a zone colour.

### Later: reminders for the future

A note whose open tasks **all** have a start date still to come (`🛫 2027-11-10`, as the Tasks plugin writes it) has nothing to do now: its card waits in the **🛫 Later** zone (cyan, like the plane; it floats on its own under Done and is never joined to the Inbox), from wherever it was, sorted by the day it comes back, soonest first. On that day (checked when the Pensatorium opens and every hour) it goes back to the Inbox.

- Add a task without a start date to the note and its card comes back to the Inbox at once; tick it and, with only future tasks left, the card goes back to Later. With nothing open, it goes to Done as usual.
- **Add task to a note** (Cmd/Ctrl+Shift+A away from the Pensatorium) and **Add task** have a second, optional field, *Remind me from*: fill it and the task gets that start date; leave it empty and it's an ordinary task.
- **Remind me…** in a card's menu (or the command, which asks for the note; type a new name to create one) asks what and from when, and writes `- [ ] what 🛫 day` in the note's task section. *From when* takes a date (`2027-11-10`), a delay (`+3d`, `+2w`, `+1m`; `g` and `s` work too) or a month, in English or Italian, with an optional day (`novembre`, `10 nov`).
- **Remind me: this task** (command) works while you write, in a note or in a card: the task the cursor is on gets its `🛫` date, asked for in a small box that takes the same dates. On a task that has one already, the box offers to change it, and left empty takes it away. A line that isn't a task yet becomes one. **Alt+R** does the same while you write (the key, whatever character it types); turn it off with *Alt+R for a reminder* in the settings and give the command a key of your own in *Settings → Hotkeys*.
- **Postpone…** in a card's menu, or with several cards selected (also a command), puts a whole note off: each of its open tasks starts on the day you give; those that start later already are left as they are.
- **Repeat.** The same boxes have a *Repeat* field: `every month`, `2 weeks`, `every week on Monday`, `every month on the 16th`, `every month on the last`, `every weekday`, `every year`, or in Italian `ogni mese`, `ogni lunedì`, `ogni mese il 16`. It is written as the Tasks plugin does (`🔁 every month`). Tick the task and the next one appears on the line above, starting on the first day after both its date and today; `when done` at the end counts from the day you ticked it. It needs *Done date* on. If you use the Tasks plugin too, it may add a next task of its own.
- A reminder belongs to a note: a note with several reminders comes back on the earliest. For reminders on their own, give each one its own note.
- Later is kept in order, so cards dragged around inside it go back to their place. A card dragged out of it stays where you put it until the next change in its note.
- Turn it off with *Later zone* in the settings.

With *Write zone to note property* enabled, the label of the group a card sits in is written to the note as `pensum-zone: Today`, so your layout can be queried from Bases, Dataview or search.

### Finding your way

- A new Pensatorium starts with a **guide card** that explains Inbox, zones, Done and how to add tasks. Delete it when you no longer need it; *Add the guide card* brings it back.
- The canvas help (the **?** among the canvas controls) lists Canvas Pensum's keys below Canvas's own, with the ones you have changed.

### Leaving notes out

- Exclude folders in the settings (e.g. `Templates`).
- Restrict the Pensatorium to one tag (e.g. `#todo`).
- Add `pensum: false` to a note's properties.

## Mobile

Works on mobile: it uses only the vault and metadata-cache APIs and the built-in Canvas.

## Install

Until Canvas Pensum is in the Community plugins directory, install it with [BRAT](https://github.com/TfTHacker/obsidian42-brat): *Add beta plugin* → `https://github.com/Akatrielaiic/canvas-pensum`.

## Support

If Canvas Pensum is useful to you, you can [buy me a coffee](https://www.paypal.com/paypalme/nicotio). Thank you!

## Development

```bash
npm install
npm run dev    # watch build -> main.js
npm test       # sync logic, no Obsidian needed
npm run build  # type-check + production build
npm run check:shared  # the files shared verbatim with Canvas Arbor still match
```

To try it, clone (or symlink) this folder into `<vault>/.obsidian/plugins/canvas-pensum/` and enable the plugin. Use a test vault.

Releasing: `npm version patch`, then push the tag; the release workflow attaches `main.js` and `manifest.json`.

What changed in each version: [CHANGELOG.md](CHANGELOG.md).

Design notes and roadmap: [docs/FRAMEWORK.md](docs/FRAMEWORK.md) (Italian).

## License

MIT
