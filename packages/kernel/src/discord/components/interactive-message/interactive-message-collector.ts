import type {
	AnySelectMenuInteraction,
	Attachment,
	ButtonInteraction,
	ChatInputCommandInteraction,
	CollectedMessageInteraction,
} from "discord.js";
import {
	COMMIT_INTERACTIVE_MESSAGE,
	type InteractiveMessageCommit,
} from "@/discord/components/interactive-message/commit-interactive-message";
import type { StateStore } from "@/discord/components/interactive-message/state-store";
import type { Button, ComponentContext } from "@/discord/interaction/button";
import { renderStatefulView } from "@/discord/view/render-stateful-view";
import type { View } from "@/discord/view/view";
import { type ViewLayout, viewLayout } from "@/discord/view/view-layout";
import { describeError } from "@/errors/describe-error";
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
	const { interaction, response, buttons, store, ownerId, idleMs, logger } = deps;
	const selects = deps.selects ?? [];
	let pending: Promise<void> | undefined;
	let closed = false;
	let stoppedByCaller = false;
	let previous = deps.layout;
	let lastAttachments: readonly Attachment[] | undefined = [...response.attachments.values()];

	function enqueue(task: () => Promise<void>): Promise<void> {
		const result = (pending ?? Promise.resolve()).then(task);
		const settled = result.then(
			() => undefined,
			() => undefined,
		);
		pending = settled;
		void settled.then(() => {
			if (pending === settled) {
				pending = undefined;
			}
		});
		return result;
	}

	async function readAttachments(): Promise<readonly Attachment[]> {
		lastAttachments ??= [...(await interaction.fetchReply()).attachments.values()];
		return lastAttachments;
	}

	const commit: InteractiveMessageCommit<S>[typeof COMMIT_INTERACTIVE_MESSAGE] = (params) => {
		if (closed) {
			return Promise.resolve();
		}
		return enqueue(async () => {
			const next = await params.next(store.read());
			const view = deps.view.render(next);
			const rendered = renderStatefulView(view, next, {
				attachments: await readAttachments(),
				previous,
			});
			const updated = await params.interaction.update({ ...rendered, withResponse: true });
			const attachments = updated.resource?.message?.attachments;
			lastAttachments = attachments === undefined ? undefined : [...attachments.values()];
			previous = viewLayout(view);
			store.write(next);
		});
	};

	function createClickContext(
		clicked: ButtonInteraction,
	): ComponentContext<S> & InteractiveMessageCommit<S> {
		return {
			interaction: clicked,
			state: store.read(),
			update: (next) => commit({ interaction: clicked, next: () => next }),
			[COMMIT_INTERACTIVE_MESSAGE]: commit,
		};
	}

	function createPickContext(
		picked: AnySelectMenuInteraction,
	): SelectComponentContext<S> & InteractiveMessageCommit<S> {
		return {
			interaction: picked,
			values: picked.values,
			state: store.read(),
			update: (next) => commit({ interaction: picked, next: () => next }),
			[COMMIT_INTERACTIVE_MESSAGE]: commit,
		};
	}

	async function route(collected: CollectedMessageInteraction): Promise<void> {
		if (collected.isButton()) {
			const target = buttons.find((entry) => entry.id === collected.customId);
			await target?.onClick?.(createClickContext(collected));
			return;
		}
		if (collected.isAnySelectMenu()) {
			const target = selects.find((entry) => entry.id === collected.customId);
			await target?.onSelect(createPickContext(collected));
		}
	}

	async function handleCollected(collected: CollectedMessageInteraction): Promise<void> {
		try {
			// Start from the latest committed state. A handler can then wait for a modal
			// without occupying the queue, which is reserved for commits and closing.
			for (; pending !== undefined && !closed; ) {
				await pending;
			}
			if (!closed) {
				await route(collected);
			}
		} catch (error) {
			// At `error`, and with everything the throw carried: whatever lands here
			// left the click unanswered — Discord tells the administrator the
			// interaction failed — so it is a defect to be found, not a hiccup. The
			// custom id says which control it was, since the state that produced it
			// is gone by the time anybody reads this.
			logger.error(
				{ err: describeError(error), customId: collected.customId },
				"Failed to update interactive message",
			);
		}
	}

	/**
	 * The ended render: the current state with every control disabled. It states
	 * no files, so neutralising the controls leaves the message's attachments
	 * exactly where they are.
	 */
	async function endedRender() {
		const state = store.read();
		const {
			files: _files,
			attachments: _attachments,
			...ended
		} = renderStatefulView(deps.view.render(state), state, {
			disabled: true,
			attachments: await readAttachments(),
			previous,
		});
		return ended;
	}

	async function handleEnd(): Promise<void> {
		if (closed) {
			return;
		}
		closed = true;
		const disableControls = !stoppedByCaller;
		await enqueue(async () => {
			if (disableControls) {
				try {
					await interaction.editReply(await endedRender());
				} catch (error) {
					logger.warn(
						{ err: describeError(error) },
						"Failed to disable interactive message controls",
					);
				}
			}
			try {
				await deps.onEnd?.();
			} catch (error) {
				logger.warn({ err: describeError(error) }, "Failed to close interactive message");
			}
		});
	}

	// No `componentType`: the collector takes every message component the view
	// renders — buttons and select menus alike — and `route` sorts them out.
	const collector = response.createMessageComponentCollector({
		// `idle` rearms on every collected interaction, so each click grants a
		// fresh window rather than counting down from the first render.
		idle: idleMs,
		filter: (collected) => collected.user.id === ownerId,
	});

	collector.on("collect", handleCollected);
	// One `end` listener for both ways out, so nothing an ending owes — inert
	// controls, `onEnd` — depends on which one happened.
	collector.on("end", handleEnd);

	return {
		stop() {
			stoppedByCaller = true;
			collector.stop();
		},
	};
}
