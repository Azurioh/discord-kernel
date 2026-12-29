import type { CollectedMessageInteraction, ModalMessageModalSubmitInteraction } from "discord.js";

/** Internal collector capability used by the settings editor after a modal submits. */
export const COMMIT_INTERACTIVE_MESSAGE = Symbol("commit interactive message");

/** Internal capability that lets the collector handle more clicks during a modal wait. */
export const RELEASE_INTERACTIVE_MESSAGE = Symbol("release interactive message");

export interface InteractiveMessageUpdate<S> {
	interaction: CollectedMessageInteraction | ModalMessageModalSubmitInteraction;
	next(state: S): Promise<S> | S;
}

export interface InteractiveMessageCommit<S> {
	/** Run a settings write with fresh state and retain its result if delivery fails. */
	[COMMIT_INTERACTIVE_MESSAGE](params: InteractiveMessageUpdate<S>): Promise<void>;
	/** Release the handler's turn before awaiting a modal; subsequent writes need fresh state. */
	[RELEASE_INTERACTIVE_MESSAGE](): void;
}

/** Use the collector's commit path without exposing a new handler API. */
export function commitInteractiveMessage<S>(
	params: InteractiveMessageUpdate<S> & {
		context: { readonly state: S };
	},
): Promise<void> {
	return collectorContext(params.context)[COMMIT_INTERACTIVE_MESSAGE](params);
}

/** Let other controls run while a settings modal waits for submission. */
export function releaseInteractiveMessage<S>(context: { readonly state: S }): void {
	collectorContext(context)[RELEASE_INTERACTIVE_MESSAGE]();
}

function collectorContext<S>(context: { readonly state: S }): InteractiveMessageCommit<S> {
	if (hasCollectorContext(context)) {
		return context;
	}
	throw new TypeError("The settings editor interaction has no collector");
}

function hasCollectorContext<S>(context: { readonly state: S }): context is {
	readonly state: S;
} & InteractiveMessageCommit<S> {
	return COMMIT_INTERACTIVE_MESSAGE in context && RELEASE_INTERACTIVE_MESSAGE in context;
}
