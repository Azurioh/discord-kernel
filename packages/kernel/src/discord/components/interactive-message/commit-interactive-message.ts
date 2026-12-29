import type { CollectedMessageInteraction, ModalMessageModalSubmitInteraction } from "discord.js";

/** Internal collector capability used by the settings editor after a modal submits. */
export const COMMIT_INTERACTIVE_MESSAGE = Symbol("commit interactive message");

export interface InteractiveMessageCommit<S> {
	/** Run with the latest state and answer through the interaction that can still update the message. */
	[COMMIT_INTERACTIVE_MESSAGE](params: {
		interaction: CollectedMessageInteraction | ModalMessageModalSubmitInteraction;
		next(state: S): Promise<S> | S;
	}): Promise<void>;
}

/** Use the collector's commit path without exposing a new handler API. */
export function commitInteractiveMessage<S>(params: {
	context: { readonly state: S };
	interaction: CollectedMessageInteraction | ModalMessageModalSubmitInteraction;
	next(state: S): Promise<S> | S;
}): Promise<void> {
	if (!hasCommit(params.context)) {
		throw new TypeError("The settings editor interaction has no collector");
	}
	return params.context[COMMIT_INTERACTIVE_MESSAGE](params);
}

function hasCommit<S>(context: { readonly state: S }): context is InteractiveMessageCommit<S> & {
	readonly state: S;
} {
	return COMMIT_INTERACTIVE_MESSAGE in context;
}
