// The Pensatorium's icon, and the card that explains it.

/** A small temple with a tick: the Pensatorium as a place. Drawn on a 24-unit grid, edge to edge like Obsidian's own icons, scaled to its 100. */
export const PENSATORIUM_ICON = "pensatorium";
export const PENSATORIUM_SVG =
	'<g transform="scale(4.1667)" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
	'<path d="M1.2 8.95 12 2.35l10.8 6.6"/><path d="M3 8.95h18"/><path d="M5.4 12.55v6.6M18.6 12.55v6.6"/>' +
	'<path d="M1.8 22.15h20.4"/><path d="m9 15.8 2.16 2.16 4.08-4.32"/></g>';

export const GUIDE_ID = "pensum-guide";
export const SCRATCH_ID = "pensum-scratch";

/** The card that explains the Pensatorium, put on a new one. Plain text: the user can edit or delete it. */
export function guideText(addTask: string, moveToZone: string): string {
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
