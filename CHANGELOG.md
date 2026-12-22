# Changelog

## 0.23.1

- The code is split into smaller files. Nothing changes in use.

## 0.23.0

- **Days in the Done zone**: 30 days after a note is finished, its card leaves the Pensatorium. The note is never touched; reopened, it comes back to the Inbox. Cards joined by arrows stay. Change the days in the settings, or 0 to keep every card.
- **Postpone…** in a card's menu (also with several cards selected, and as a command): every open task of the note starts on the day you give, or later, so the card goes to Later until then.
- **Repeating tasks**: a task with `🔁 every month` that you tick gets the next one on the line above, with its new `🛫` day, so the note waits in Later. Set it in the new *Repeat* field of the task and reminder boxes, in English or Italian.
- Faster with many cards in Done (about 15 times with 1000), and syncs now run one at a time.

## 0.22.0

- **Send to note…** (**Alt+M** while writing): the line under the cursor, or the selected lines, go to a note you pick as tasks, in its task section under today's date, and leave the text they were in. A note linked in the lines is offered first, and the link to it is dropped; `🛫` dates stay. Setting *Alt+M to send to a note*.
- **Scratch note**: the capture note becomes a scratch note (`Scratch.md` by default), for jotting things down before they become tasks. A new Pensatorium shows it beside the guide; *Add the scratch note card* adds it to any desk. It never gets a task card, and a card of it is never moved or coloured. *Add task* is now *Add task to the scratch note*. An `Inbox.md` capture note never used becomes `Scratch.md`.

## 0.21.0

- **Done is sorted**: the note finished last comes first (its latest `✅` date, then its last change, for notes finished the same day). Notes finished before done dates existed go last. Cards dragged around inside Done go back to their place.

## 0.20.1

- Ticking a task while writing (Alt+Enter, a click) with the cursor on its line puts the cursor at the end, after the done date: Enter then starts a new task instead of taking the date down with it.

## 0.20.0

- **🛫 Later floats on its own**, under Done, a little apart, and is cyan like the plane. It is never joined to the Inbox: an arrow to it from a zone (made by 0.18–0.19, or by *Arrange zones around Inbox*) goes.
- **A card shows the whole note when a task is outside the task section**, so no task is hidden; only the section when they are all in it.
- **Remind me from**, a second, optional field in the one-line box of *Add task to a note* (Cmd/Ctrl+Shift+A away from the Pensatorium) and *Add task*: filled, the task gets that start date; empty, nothing is added.
- **Done dates at once.** While writing, the date comes in the same edit as the tick (one undo takes both), so there is no "changed outside" merge any more. Ticked in reading view or on a card, it follows as soon as the file is written, not at the next sync.
- Tip in the settings and the README: bind Alt+Enter to Obsidian's *Toggle checkbox status*.

## 0.19.0

- **No more Tasks plugin.** Canvas Pensum reads tasks and their dates itself and doesn't use Tasks any more, even when installed. Dates keep Tasks' format (`🛫`, `✅`), so the two stay compatible.
- **Done date.** A task you tick gets `✅` and the day; untick it and the date goes. Wherever you tick it, in the notes and canvases the Pensatorium reads. Setting *Done date*, on by default.
- **Alt+R** while writing a task: *Remind me: this task*. Setting *Alt+R for a reminder*, on by default.
- Removed: cards coloured red/orange by due date, and the Tasks editor in *Add task* (now a one-line box). Red and orange cards coloured by earlier versions go back to their zone colour once.

## 0.18.1

- **Remind me: this task**, a command for while you write (in a note or in a card): the task under the cursor gets a `🛫` start date, from a small box that takes the same dates as *Remind me…*. Again on the same task: change the date, or empty the box to take it away. A line that isn't a task becomes one. Bind it to a key in *Settings → Hotkeys*.

## 0.18.0

- **Later zone (🛫).** A note whose open tasks all start on a day still to come (Tasks' `🛫` start date) waits in the new **🛫 Later** zone, sorted by that day, and comes back to the Inbox when it arrives. A note with something to do now leaves Later at once; one left with only future tasks goes back, from any zone.
- **Remind me…**, in a card's menu and as a command: what, and from when (`2027-11-10`, `+3d`, `+2w`, `+1m`, `novembre`, `10 nov`…). Writes `- [ ] what 🛫 day` in the note's task section.
- Setting *Later zone*, on by default.

## 0.17.5

- Fixed: ticking a task in a canvas's card on the Pensatorium could do nothing; the section cards' note title could fail to appear on cards drawn later; Pensum's rows in the canvas help could be missing; its button among the canvas controls could stay behind when the plugin was turned off. All of them relied on parts of the app's window the plugin may not see (found with Canvas Arbor 0.15.5–0.15.7); they now use the canvas's own page.

## 0.17.4

- Fixed: a click while cards were gliding didn't finish the glide first, because Canvas Pensum listened for the mouse on a window object that, in Obsidian 1.15, never gets it. It now listens on the app's own window (as Canvas Arbor 0.15.5).

## 0.17.3

- Internal cleanup: repeated code gathered into helpers, stale comments fixed, the tests regrouped by module without overlaps (the zone engine's own tests now live only in Canvas Arbor, which shares it). Nothing changes in use, except that the one-line task box away from the Pensatorium takes its width from the stylesheet.

## 0.17.2

- A canvas's card on the Pensatorium has the canvas's name as its title, drawn like the title of a note's card: click it to open the canvas. The picture below it is smaller.
- A new setting, *Canvas picture* (on), hides Canvas's picture of the canvas, so the card shows just the name and the tasks.

## 0.17.1

- *Task section* is `## Tasks` by default (it can still be changed, or emptied to put tasks at the top of the note). If you changed any setting in 0.17.0, the empty value was saved with it: set the section once in the settings.
- A card that shows the task section has the note's name as its title, drawn like the title of a card showing the whole note, instead of the section's heading.

## 0.17.0

- **Task section.** A new setting, *Task section* (e.g. `## Tasks`, empty by default). When set, new tasks go under that heading, grouped by day as before, and a note without it gets it at the end: the top of the note stays free for general information (client, subject, links). On the Pensatorium, the card of a note with that heading shows only that section (“Note › Tasks”), so the desk shows the tasks and the note opens on its information. Cards of notes without it still show the whole note; clearing the setting brings every card back to the whole note. Cards you added by hand are left as they are.
- **Canvases with tasks get a card too.** A canvas whose text cards have open tasks (`- [ ]`) lands in the Inbox like a note, turns green and goes to Done when its last task is ticked, and is coloured by due date (📅 / ⏳). On the Pensatorium its card shows Canvas's picture of it on top (click it to open the canvas) and its tasks below, ready to tick: the tick is written in the text card it comes from. Only text cards count: a note card's tasks belong to its note, which has its own card. Excluded folders apply; with *Only notes tagged* set, the tag must be written in one of the canvas's cards. A new setting, *Canvases with tasks* (on), turns it off.
- The plugin now has a `styles.css`, attached to releases.

## 0.16.0

- **Moves glide.** When the Pensatorium is synced, a card goes to Done, zones make room or move round the Inbox, cards and zones glide to their new place in about 0.2 s instead of jumping, with their arrows attached. Dragging is never animated. A new setting, *Animate moves* (on), turns it off; it is also off when your system asks for reduced motion. Same as Canvas Arbor 0.14.0.

## 0.15.1

- Fixed: a card dragged into a zone left the cards below it outside, and the zone pushed them away. They now go with it, into the zone and out again (a card living in another zone stays there).

## 0.15.0

- **Zones no longer take cards that aren't theirs.** A card changes zone only when you drag it in or out, or use *Move to zone…*. A zone that grows, or a new zone, pushes cards in no zone out of the way instead of taking them; cards in a zone stay in it.
- Cards already taken by a zone before this version stay there: drag them out once.

## 0.14.0

- **New zones are placed and balanced exactly as Canvas Arbor places mind map nodes.** A new zone round the Inbox goes on the side that takes less room (counting the zones below each one), the next one clockwise when added with Shift+Enter. From five zones round the Inbox on, the two sides are evened out whenever one is added (Done included), and Alt+Up / Alt+Down trade places with the next zone round.
- *Arrange zones around Inbox* also evens out the two sides, like Tidy in Canvas Arbor.

## 0.13.0

- **The zone map goes clockwise round the Inbox**: on the right from top to bottom, on the left from bottom to top. Deeper zones go top to bottom, as in Canvas Arbor's mind maps. New zones follow it: Shift+Tab on the Inbox adds a zone at the end of the lighter side; Shift+Enter adds the next one (clockwise round the Inbox, so above it on the left; below it deeper down).
- **Alt+Up / Alt+Down** move a zone one step; a zone joined to the Inbox goes round it, past the top or the bottom of its column to the same end of the other side. Alt+Left / Alt+Right no longer do anything.
- Fixed: moving a zone with Alt+Up / Alt+Down, or adding one between two others, didn't stick: the zones went back to their old order.
- **After updating:** zones on the left of the Inbox read from the bottom up, so the ones already there are shown in reverse once. Put them back in order with Alt+Up / Alt+Down if needed.

## 0.12.0

- **The zone map keeps its order.** The order and side of each zone are kept in its arrow, so a zone dragged out of place goes back instead of overlapping another one and taking its cards. To reorder, select the zone and press **Alt+Up / Alt+Down** (before or after its neighbour) or **Alt+Left / Alt+Right** (to the other side of the Inbox).
- Cards stay in their zone while another zone is dropped over it.
- Fixed: the name of a zone added with Shift+Tab / Shift+Enter didn't open for typing.

## 0.11.0

- **Zone map.** Zones joined to the Inbox by arrows sit around it, on both sides, stacked and evenly spaced, and keep that order as they grow and shrink: when one fills up, the others make room; when it empties, they close the gap. Drag a zone above or below another, or to the other side of the Inbox, to reorder it.
- With a zone selected, **Shift+Tab** adds a zone beside it and **Shift+Enter** one below it, joined by an arrow, with the name open for typing.
- **Arrange zones around Inbox** (command) joins every zone, Done included, to the Inbox. On a new Pensatorium this happens by itself: new zones are joined to the Inbox as they are created. Existing desks don't change until you run the command.

## 0.10.1

- **Add task to a note** on the Pensatorium zooms to the note's card, as *Zoom to selection* does, before placing the cursor on the new task. Before, it only scrolled the card into view.

## 0.10.0

- **Keys moved to the canvas.** Cmd/Ctrl+Shift+A (add a task) and Cmd/Ctrl+Shift+M (move to zone) are no longer default global hotkeys, which Obsidian asks plugins not to set. They now live on the canvas views: A works on any canvas, M on the Pensatorium, and a setting turns them off.
- **After updating:** Cmd/Ctrl+Shift+A no longer works outside a canvas until you press *Use ⇧⌘A everywhere* in the settings (one click), or bind a key in Settings → Hotkeys.

## 0.9.1

- *Add task to a note* is listed in the help of every canvas, not only the Pensatorium's.

## 0.9.0

- **Keys in the canvas help.** The canvas help (the ? among the canvas controls) lists Canvas Pensum's keys below Canvas's own, with any hotkey you changed.
- **Guide card.** A new Pensatorium starts with a card that explains Inbox, zones, Done and how to add tasks. *Add the guide card* puts it on an existing one.
- **Add task to this note** in a card's menu.
- The settings start with a short "How it works".

## 0.8.x

- **On the Pensatorium, a new task is typed in the note's card.** *Add task to a note* writes the day's heading and an empty task, then opens the card with the cursor right after `- [ ] `. Anywhere else the task is typed in a one-line box.
- A larger Pensatorium icon.

## 0.7.x

- **Add task to a note** (Cmd/Ctrl+Shift+A, and a button among the canvas controls): pick a note with search, or type a new name to create it. The task goes at the top of the note, under a heading that links to the day (`### [[2026-11-16]]`).

## 0.6.x

- **Responsive zones.** A zone wraps its cards and follows them, shrinking as well as growing, down to the size of an empty zone.
- The zone code moved to its own file, shared with Canvas Arbor; with both plugins on, Canvas Pensum looks after the Pensatorium and Canvas Arbor after every other canvas.
- The *Move to zone* key works in both plugins: each hands it to the other on the canvas it does not look after.
- The Pensatorium has its own icon, a small temple with a tick.

## 0.5.0

- **Tidy zones.** Cards reached by arrows belong to their parent's zone; resizing a card or adding children pushes overlapping cards and zones apart, to the right or down. Cards joined by arrows move as one piece.
- An open canvas is updated card by card, so a card being typed in is not disturbed.

## 0.4.x

- *Move to zone*: typing a name that does not exist creates the zone. The cards an arrow leads to move along and keep their arrangement, also on the way to Done.
- Cmd/Ctrl+Shift+M for *Move selected cards to zone*.
- A funding link.

## 0.3.0

- **New zone** command (name and colour) and **Move to zone…** in a card's menu.

## 0.2.x

- **Done zone.** A note with no open tasks left turns green and moves to Done; reopened, it goes back to the Inbox.
- Zones grow to hold the cards dropped in them, and cards take their zone's colour.
- Renamed from Spatial Tasks to **Canvas Pensum**; the desk became the **Pensatorium**.

## 0.1.0

- First version: every note with open tasks lands as a card on one canvas, in the Inbox. Completed notes turn green. Zones can be written to a note property. Folder and tag filters.
- Works with the Tasks plugin when it is installed: its global filter, custom statuses and due dates (red when overdue, orange when due today).
