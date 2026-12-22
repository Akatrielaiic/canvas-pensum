import { type App, PluginSettingTab, Setting } from "obsidian";
import type CanvasPensumPlugin from "./main.ts";
import { commandKeys, keyText } from "./help.ts";

/** The canvas keys of "Add task to a note" and "Move to zone". */
export const ADD_KEY = ["Mod", "Shift", "A"];
export const MOVE_KEY = ["Mod", "Shift", "M"];

export interface CanvasPensumSettings {
	deskPath: string;
	excludeFolders: string;
	requiredTag: string;
	/** Canvases with tasks in their text cards get a card too, with their tasks listed on it. */
	includeCanvases: boolean;
	canvasPreview: boolean;
	autoSync: boolean;
	onComplete: "mark" | "move" | "remove";
	/** Notes whose open tasks all start later (🛫) wait in the Later zone. */
	laterZone: boolean;
	growZones: boolean;
	/** Cards and zones glide to their new place instead of jumping. */
	animate: boolean;
	inheritZoneColor: boolean;
	/** A task ticked gets its done date (✅ 2026-12-16); reopened, loses it. */
	doneDate: boolean;
	/** Cards leave the Done zone after this many days. 0: never. */
	doneDays: number;
	/** Alt+R, while writing: "Remind me: this task". */
	remindKey: boolean;
	/** Alt+M, while writing: "Send to note…". */
	sendKey: boolean;
	canvasKeys: boolean;
	captureNote: string;
	/** A heading like "## Tasks": new tasks go under it, and cards show only that section. Empty: top of the note. */
	taskSection: string;
	captureDate: boolean;
	captureDateFormat: string;
	writeZones: boolean;
	zoneProperty: string;
	cardWidth: number;
	cardHeight: number;
	columns: number;
}

export const DEFAULT_SETTINGS: CanvasPensumSettings = {
	deskPath: "Pensatorium.canvas",
	excludeFolders: "",
	requiredTag: "",
	includeCanvases: true,
	canvasPreview: true,
	autoSync: true,
	onComplete: "move",
	laterZone: true,
	growZones: true,
	animate: true,
	inheritZoneColor: true,
	doneDate: true,
	doneDays: 30,
	remindKey: true,
	sendKey: true,
	canvasKeys: true,
	captureNote: "Scratch.md",
	taskSection: "## Tasks",
	captureDate: true,
	captureDateFormat: "YYYY-MM-DD",
	writeZones: false,
	zoneProperty: "pensum-zone",
	cardWidth: 400,
	cardHeight: 400,
	columns: 4,
};

export class CanvasPensumSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: CanvasPensumPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		const s = this.plugin.settings;
		const save = () => this.plugin.saveSettings();
		containerEl.empty();

		new Setting(containerEl)
			.setName("How it works")
			.setDesc(
				"Every note with open tasks lands on the Pensatorium as a card, first in the Inbox. Drag cards into zones (named groups), or select them and use “Move to zone”. When a note has no open tasks left, its card turns green and moves to Done. “Add task to a note” adds a task from anywhere. The keys are listed in the canvas help (the ? among the canvas controls), and “Add the guide card” puts this explanation on the canvas.",
			);

		new Setting(containerEl).setName("Keys").setHeading();

		const add = keyText(ADD_KEY);
		const move = keyText(MOVE_KEY);
		new Setting(containerEl)
			.setName("Keys on the canvas")
			.setDesc(`On any canvas, ${add} adds a task to a note; on the Pensatorium, ${move} moves the selected cards to a zone. These keys only exist while a canvas is in front, so they can't clash with keys you use elsewhere.`)
			.addToggle((t) =>
				t.setValue(s.canvasKeys).onChange(async (v) => {
					s.canvasKeys = v;
					await save();
				}),
			);

		const bound = commandKeys(this.app, `${this.plugin.manifest.id}:add-task-to-note`).map(keyText);
		new Setting(containerEl)
			.setName("Add tasks from anywhere")
			.setDesc(
				bound.length
					? `“Add task to a note” answers to ${bound.join(" / ")} everywhere in Obsidian. Change it in Settings → Hotkeys.`
					: `Recommended: let ${add} add a task from anywhere in Obsidian, not only from a canvas. You can change the key later in Settings → Hotkeys.`,
			)
			.addButton((b) =>
				b
					.setButtonText(`Use ${add} everywhere`)
					.setCta()
					.setDisabled(bound.length > 0)
					.onClick(async () => {
						await this.plugin.bindAddTaskEverywhere();
						this.display();
					}),
			);

		new Setting(containerEl).setName("The Pensatorium").setHeading();

		new Setting(containerEl)
			.setName("Pensatorium canvas")
			.setDesc("Path of the canvas used as your Pensatorium. Created on first use.")
			.addText((t) =>
				t.setValue(s.deskPath).onChange(async (v) => {
					s.deskPath = v.trim() || DEFAULT_SETTINGS.deskPath;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName("Sync automatically")
			.setDesc("Keep the Pensatorium up to date as tasks are added and completed.")
			.addToggle((t) =>
				t.setValue(s.autoSync).onChange(async (v) => {
					s.autoSync = v;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName("Excluded folders")
			.setDesc("One folder per line, e.g. Templates. A note can also opt out with `pensum: false` in its properties.")
			.addTextArea((t) =>
				t.setValue(s.excludeFolders).onChange(async (v) => {
					s.excludeFolders = v;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName("Only notes tagged")
			.setDesc("Optional. If set, only notes with this tag are pulled onto the Pensatorium.")
			.addText((t) =>
				t
					.setPlaceholder("#todo")
					.setValue(s.requiredTag)
					.onChange(async (v) => {
						s.requiredTag = v;
						await save();
					}),
			);

		new Setting(containerEl)
			.setName("Canvases with tasks")
			.setDesc("Other canvases with open tasks in their text cards get a card too, listing those tasks: tick them right on the Pensatorium. Excluded folders apply; with a tag set above, the tag must be written in one of the canvas's cards.")
			.addToggle((t) =>
				t.setValue(s.includeCanvases).onChange(async (v) => {
					s.includeCanvases = v;
					await save();
					this.plugin.canvasesChanged();
				}),
			);

		new Setting(containerEl)
			.setName("Canvas picture")
			.setDesc("A canvas's card shows Canvas's small picture of it between its name and its tasks. Turn it off to keep just the name and the tasks.")
			.addToggle((t) =>
				t.setValue(s.canvasPreview).onChange(async (v) => {
					s.canvasPreview = v;
					await save();
					this.plugin.canvasPreviewChanged();
				}),
			);

		new Setting(containerEl)
			.setName("When a note has no open tasks left")
			.addDropdown((d) =>
				d
					.addOption("move", "Turn its card green and move it to the Done zone")
					.addOption("mark", "Turn its card green, leave it where it is")
					.addOption("remove", "Remove its card")
					.setValue(s.onComplete)
					.onChange(async (v) => {
						s.onComplete = v as CanvasPensumSettings["onComplete"];
						await save();
					}),
			);

		new Setting(containerEl)
			.setName("Days in the Done zone")
			.setDesc("After this many days a finished note's card leaves the Pensatorium. The note itself is never touched. Cards joined by arrows stay. 0: keep them all.")
			.addText((t) => {
				// When the field is left, not at every key: on the way to "30", "3" would clear cards.
				t.setValue(String(s.doneDays)).inputEl.addEventListener("change", () => {
					const v = t.getValue().trim();
					const n = Number(v);
					if (v && Number.isInteger(n) && n >= 0) s.doneDays = n;
					t.setValue(String(s.doneDays));
					void save();
				});
			});

		new Setting(containerEl)
			.setName("Later zone")
			.setDesc(
				"A note whose open tasks all have a start date (🛫) still to come waits in the 🛫 Later zone, soonest first, and comes back to the Inbox on that day. “Remind me…” writes such a task.",
			)
			.addToggle((t) =>
				t.setValue(s.laterZone).onChange(async (v) => {
					s.laterZone = v;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName("Scratch note")
			.setDesc("A note for jotting things down before they become tasks in their notes: Alt+M (“Send to note…”) sends a line there. A new Pensatorium shows it beside the guide; “Add the scratch note card” puts it on the desk. It never gets a task card of its own, and “Add task to the scratch note” writes in it.")
			.addText((t) =>
				t.setValue(s.captureNote).onChange(async (v) => {
					s.captureNote = v.trim() || DEFAULT_SETTINGS.captureNote;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName("Task section")
			.setDesc("A heading, ## Tasks by default. New tasks go under this heading (added at the end of the note if it doesn't have it yet), so the top of the note can hold general information. On the Pensatorium, the card of a note with this heading shows only that section. Empty: tasks go at the top of the note and cards show the whole note.")
			.addText((t) =>
				t
					.setPlaceholder("## Tasks")
					.setValue(s.taskSection)
					.onChange(async (v) => {
						s.taskSection = v.trim();
						await save();
						this.plugin.sectionChanged();
					}),
			);

		new Setting(containerEl)
			.setName("Put new tasks under the day")
			.setDesc("“Add task to a note” writes a heading that links to today, like ### [[2026-11-16]], with the task below it. Off: just the task.")
			.addToggle((t) =>
				t.setValue(s.captureDate).onChange(async (v) => {
					s.captureDate = v;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName("Day link format")
			.setDesc("The name of your daily notes, as a date format. YYYY-MM-DD gives 2026-11-16.")
			.addText((t) =>
				t.setValue(s.captureDateFormat).onChange(async (v) => {
					s.captureDateFormat = v.trim() || DEFAULT_SETTINGS.captureDateFormat;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName("Done date")
			.setDesc("A task you tick gets the day, like ✅ 2026-12-16; untick it and the date goes. A repeating task (🔁 every month) also gets the next one, on the line above. In the notes and canvases the Pensatorium reads. Tip: bind Alt+Enter to Obsidian's own “Toggle checkbox status” (Settings → Hotkeys) to make and tick tasks from the keyboard.")
			.addToggle((t) =>
				t.setValue(s.doneDate).onChange(async (v) => {
					s.doneDate = v;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName("Alt+M to send to a note")
			.setDesc("While writing, in a note or a card (your scratch note, say), Alt+M sends the line under the cursor, or the selected lines, to a note you pick, as tasks in its task section, and takes them away from where they were. Like the “Send to note…” command. Off: give the command a key of your own in Hotkeys.")
			.addToggle((t) =>
				t.setValue(s.sendKey).onChange(async (v) => {
					s.sendKey = v;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName("Alt+R for a reminder")
			.setDesc("While writing a task, in a note or a card, Alt+R gives it a start date (🛫), like the “Remind me: this task” command. Off: give the command a key of your own in Hotkeys.")
			.addToggle((t) =>
				t.setValue(s.remindKey).onChange(async (v) => {
					s.remindKey = v;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName("Zones")
			.setHeading()
			.setDesc("A zone is any group you draw on the Pensatorium.");

		new Setting(containerEl)
			.setName("Keep zones tidy")
			.setDesc(
				"Zones wrap their cards and the cards those point to with arrows, growing and shrinking with them. Overlapping cards and zones are pushed apart, to the right or down.",
			)
			.addToggle((t) =>
				t.setValue(s.growZones).onChange(async (v) => {
					s.growZones = v;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName("Animate moves")
			.setDesc("Cards and zones glide to their new place when the Pensatorium is synced or its zones make room, instead of jumping there. Off when your system asks for reduced motion.")
			.addToggle((t) =>
				t.setValue(s.animate).onChange(async (v) => {
					s.animate = v;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName("Cards take the zone's colour")
			.setDesc("Give a zone a colour and the cards inside follow it. Done and due-date colours win; a colour you set on a card by hand is kept.")
			.addToggle((t) =>
				t.setValue(s.inheritZoneColor).onChange(async (v) => {
					s.inheritZoneColor = v;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName("Write zone to note property")
			.setDesc(
				"When a card sits inside a labelled group, store the group's label in the note's properties, so the layout can be queried from Bases, Dataview or search.",
			)
			.addToggle((t) =>
				t.setValue(s.writeZones).onChange(async (v) => {
					s.writeZones = v;
					await save();
				}),
			);

		new Setting(containerEl).setName("Zone property name").addText((t) =>
			t.setValue(s.zoneProperty).onChange(async (v) => {
				s.zoneProperty = v.trim() || DEFAULT_SETTINGS.zoneProperty;
				await save();
			}),
		);

		new Setting(containerEl).setName("New cards").setHeading();

		const numeric = (name: string, key: "cardWidth" | "cardHeight" | "columns", min: number) =>
			new Setting(containerEl).setName(name).addText((t) =>
				t.setValue(String(s[key])).onChange(async (v) => {
					const n = Number.parseInt(v, 10);
					s[key] = Number.isFinite(n) && n >= min ? n : DEFAULT_SETTINGS[key];
					await save();
				}),
			);
		numeric("Card width", "cardWidth", 100);
		numeric("Card height", "cardHeight", 60);
		numeric("Inbox columns", "columns", 1);
	}
}
