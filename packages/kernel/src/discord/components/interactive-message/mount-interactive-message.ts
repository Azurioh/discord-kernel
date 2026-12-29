import type { ChatInputCommandInteraction } from "discord.js";
import type {
	InteractiveMessageHandle,
	InteractiveSelect,
	InteractiveView,
	mountInteractiveMessageCollector,
} from "@/discord/components/interactive-message/interactive-message-collector";
import { mountInteractiveMessageWithUpdate } from "@/discord/components/interactive-message/mount-interactive-message-with-update";
import type { StateStore } from "@/discord/components/interactive-message/state-store";
import type { Button } from "@/discord/interaction/button";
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
