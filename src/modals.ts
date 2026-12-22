// The boxes that ask for something: a task, a date, a note, a zone.

import { type App, Modal, Setting, SuggestModal, TFile, moment, prepareFuzzySearch } from "obsidian";
import type { CanvasNode } from "./canvas.ts";
import { parseWhen, reminderLine } from "./capture.ts";
import { parseRepeat, withRepeat } from "./repeat.ts";

/**
 * A task typed in a one-line box, with an optional second field for a reminder: filled, the task
 * gets that start date (🛫, see parseWhen); left empty, nothing is added. A third, optional too,
 * makes it repeat (🔁, see parseRepeat). With `remind`, the
 * date is required (*Remind me…*). "" if cancelled.
 */
export function promptTaskLine(app: App, title = "Add task", remind = false): Promise<string> {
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
export function promptWhen(app: App, title: string, current: When, dayOnly = false): Promise<When | undefined> {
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
export class NotePicker extends SuggestModal<TFile | string> {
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
export class ZonePicker extends SuggestModal<CanvasNode | string> {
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

export const ZONE_COLOURS: Record<string, string> = {
	"": "No colour",
	"1": "Red",
	"2": "Orange",
	"3": "Yellow",
	"4": "Green",
	"5": "Cyan",
	"6": "Purple",
};

export function promptZone(app: App): Promise<{ label: string; color?: string } | null> {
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
