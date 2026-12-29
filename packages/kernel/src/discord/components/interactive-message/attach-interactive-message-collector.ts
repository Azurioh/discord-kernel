import type {
	Attachment,
	CollectedMessageInteraction,
	ModalMessageModalSubmitInteraction,
} from "discord.js";
import type { InteractiveMessageCollectorDeps } from "@/discord/components/interactive-message/interactive-message-collector";
import { renderStatefulView } from "@/discord/view/render-stateful-view";
import { viewLayout } from "@/discord/view/view-layout";
import { describeError } from "@/errors/describe-error";

/** Attach the collector and share its update path with settings editor modal submissions. */
export function attachInteractiveMessageCollector<S>(deps: InteractiveMessageCollectorDeps<S>) {
	const { interaction, response, buttons, store, ownerId, idleMs, logger } = deps;
	const selects = deps.selects ?? [];
	let closed = false;
	let stoppedByCaller = false;
	let previous = deps.layout;
	let lastDeliveredState = store.read();
	let lastAttachments: readonly Attachment[] | undefined = [...response.attachments.values()];

	async function readAttachments(): Promise<readonly Attachment[]> {
		if (lastAttachments !== undefined) {
			return lastAttachments;
		}
		const fetched = await interaction.fetchReply();
		lastAttachments ??= [...fetched.attachments.values()];
		return lastAttachments;
	}

	async function update(params: {
		interaction: CollectedMessageInteraction | ModalMessageModalSubmitInteraction;
		next: S;
	}): Promise<void> {
		const { interaction: target, next } = params;
		store.write(next);
		const attachments = closed ? undefined : await readAttachments();
		if (attachments === undefined || closed) {
			// A settings save can finish after closure. Answer its modal
			// submission without editing the closed message.
			if (target.isModalSubmit()) {
				await target.deferUpdate();
			}
			return;
		}
		const view = deps.view.render(next);
		const rendered = renderStatefulView(view, next, { attachments, previous });
		const updated = await target.update({ ...rendered, withResponse: true });
		const deliveredAttachments = updated.resource?.message?.attachments;
		lastAttachments =
			deliveredAttachments === undefined ? undefined : [...deliveredAttachments.values()];
		previous = viewLayout(view);
		lastDeliveredState = next;
	}

	async function handleCollected(collected: CollectedMessageInteraction): Promise<void> {
		try {
			const context = {
				state: store.read(),
				update: (next: S) => update({ interaction: collected, next }),
			};
			if (collected.isButton()) {
				const target = buttons.find((entry) => entry.id === collected.customId);
				await target?.onClick?.({ ...context, interaction: collected });
				return;
			}
			if (collected.isAnySelectMenu()) {
				const target = selects.find((entry) => entry.id === collected.customId);
				await target?.onSelect({ ...context, interaction: collected, values: collected.values });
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
	 * The ended render: the last delivered state with every control disabled. It states
	 * no files, so neutralising the controls leaves the message's attachments
	 * exactly where they are.
	 */
	async function endedRender() {
		const state = lastDeliveredState;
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
		if (!stoppedByCaller) {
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
	}

	// No `componentType`: the collector takes every message component the view
	// renders — buttons and select menus alike — and dispatches each by its type.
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
		handle: {
			stop() {
				stoppedByCaller = true;
				collector.stop();
			},
		},
		update,
	};
}
