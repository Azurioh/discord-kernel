import type { AnySelectMenuInteraction, ChatInputCommandInteraction } from "discord.js";
import { attachInteractiveMessageCollector } from "@/discord/components/interactive-message/attach-interactive-message-collector";
import type { StateStore } from "@/discord/components/interactive-message/state-store";
import type { Button, ComponentContext } from "@/discord/interaction/button";
import type { View } from "@/discord/view/view";
import type { ViewLayout } from "@/discord/view/view-layout";
import type { Logger } from "@/logger";

/** How long an interactive message stays live without a click. */
export const COLLECTOR_IDLE_MS = 5 * 60 * 1000;

/**
 * Turns a state into the view the message shows. Everything sent to Discord
 * goes through here, so the collector never builds a message of its own and
 * the initial render can never drift from the updates. The "ended" render is
 * the same view rendered with every control disabled.
 */
export interface InteractiveView<S> {
	render(state: S): View<S>;
}

/**
 * What a pick hands to its handler: the triggering interaction, the values
 * Discord sent back already unwrapped, and the same `state`/`update` pairing a
 * button's {@link ComponentContext} carries.
 */
export interface SelectComponentContext<S> {
	readonly interaction: AnySelectMenuInteraction;
	readonly values: readonly string[];
	readonly state: S;
	update(next: S): Promise<void>;
}

/**
 * A select menu's behaviour inside an interactive message: the custom id the
 * collector routes on, and what a pick does with the current state.
 *
 * Only the behaviour, unlike {@link Button} which also renders itself: a
 * compiled select menu's rendering does not vary with the state, so it stays
 * where the rest of the message is built — in the view.
 */
export interface InteractiveSelect<S> {
	readonly id: string;
	onSelect(ctx: SelectComponentContext<S>): Promise<void> | void;
}

export interface InteractiveMessageCollectorDeps<S> {
	interaction: ChatInputCommandInteraction;
	response: Awaited<ReturnType<ChatInputCommandInteraction["editReply"]>>;
	buttons: Button<S>[];
	/** Omitted by a message whose controls are all buttons. */
	selects?: InteractiveSelect<S>[];
	view: InteractiveView<S>;
	/**
	 * The layout the message was sent in. The collector follows it from render
	 * to render, so an update going from Components V2 back to V1 — which
	 * Discord refuses — throws `ViewLayoutSwitchError` before anything is sent.
	 */
	layout: ViewLayout;
	store: StateStore<S>;
	ownerId: string;
	idleMs: number;
	/**
	 * Run once the message stops reacting, whichever way it ended — an explicit
	 * {@link InteractiveMessageHandle.stop} or the idle deadline.
	 *
	 * This is where work that must not repeat at every click belongs: a settings
	 * screen pushing its result to whatever it configures, so what it configures
	 * never shows the half-finished states an administrator passed through. A
	 * failure is logged, never thrown — the message has already ended.
	 */
	onEnd?: () => Promise<void> | void;
	logger: Logger;
}

/**
 * Attach the interaction/idle wiring to an already-sent message: it owns the
 * collector, routes each interaction by custom ID to the button's `onClick` or
 * the select menu's `onSelect`, scopes every interaction to the owner, and
 * centralises error handling. Mirrors command `dispatch`.
 *
 * Generic over the state so the same mechanism serves anything whose controls
 * react for a bounded lifetime — pagination, a settings screen, a confirmation.
 * Persistent components that must survive a restart belong to the
 * {@link import("@/discord/components/component-router").ComponentRouter}
 * instead: this state lives in memory and dies on idle.
 */
export interface InteractiveMessageHandle {
	/**
	 * End the message's interactive life **without** neutralising its controls.
	 *
	 * For callers that have already rendered a final state — a confirmed
	 * deletion, say — where the usual "disable on end" edit would target a
	 * message, or a channel, that no longer exists. `onEnd` still runs.
	 */
	stop(): void;
}

export function mountInteractiveMessageCollector<S>(
	deps: InteractiveMessageCollectorDeps<S>,
): InteractiveMessageHandle {
	return attachInteractiveMessageCollector(deps).handle;
}
