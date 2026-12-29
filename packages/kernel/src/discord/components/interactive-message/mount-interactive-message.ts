import type { ChatInputCommandInteraction } from "discord.js";
import {
	attachInteractiveMessageCollector,
	COLLECTOR_IDLE_MS,
	type InteractiveMessageHandle,
	type InteractiveSelect,
	type InteractiveView,
	type mountInteractiveMessageCollector,
} from "@/discord/components/interactive-message/interactive-message-collector";
import {
	createStateStore,
	type StateStore,
} from "@/discord/components/interactive-message/state-store";
import type { Button } from "@/discord/interaction/button";
import { renderStatefulView } from "@/discord/view/render-stateful-view";
import { viewLayout } from "@/discord/view/view-layout";
import type { Logger } from "@/logger";

export interface InteractiveMessageOptions<S> {
	initialState: S;
	buttons: Button<S>[];
	/** Omitted by a message whose controls are all buttons. */
	selects?: InteractiveSelect<S>[];
	view: InteractiveView<S>;
	ownerId: string;
	/** Run once the message stops reacting, whichever way it ended. */
	onEnd?: () => Promise<void> | void;
	logger: Logger;
	idleMs?: number;
}

/**
 * Send an interactive message and keep its controls live for a bounded time:
 * renders the initial state, then hands the message to the collector.
 *
 * Callers that have already sent their message — or that decide case by case
 * whether it is worth collecting at all — use
 * {@link mountInteractiveMessageCollector} directly.
 *
 * Call it on an already-deferred interaction.
 */
export async function mountInteractiveMessage<S>(
	interaction: ChatInputCommandInteraction,
	options: InteractiveMessageOptions<S>,
): Promise<InteractiveMessageHandle & { readonly store: StateStore<S> }> {
	const { handle, store } = await mountInteractiveMessageWithUpdate(interaction, options);
	return { ...handle, store };
}

/** @internal The settings editor also updates the message from modal submissions. */
export async function mountInteractiveMessageWithUpdate<S>(
	interaction: ChatInputCommandInteraction,
	options: InteractiveMessageOptions<S>,
) {
	const store = createStateStore(options.initialState);
	const initial = options.view.render(store.read());
	// A deferred reply carries no attachment yet, so every file the first render
	// states is uploaded. `renderView` sets the Components V2 flag for a V2 view:
	// the first send is where Discord takes it.
	const response = await interaction.editReply(
		renderStatefulView(initial, store.read(), { attachments: [] }),
	);

	const { handle, update } = attachInteractiveMessageCollector({
		interaction,
		response,
		buttons: options.buttons,
		selects: options.selects,
		view: options.view,
		layout: viewLayout(initial),
		store,
		ownerId: options.ownerId,
		...(options.onEnd === undefined ? {} : { onEnd: options.onEnd }),
		idleMs: options.idleMs ?? COLLECTOR_IDLE_MS,
		logger: options.logger,
	});

	return { handle, store, update };
}
