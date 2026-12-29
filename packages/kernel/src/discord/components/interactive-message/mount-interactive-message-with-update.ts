import type { ChatInputCommandInteraction } from "discord.js";
import { attachInteractiveMessageCollector } from "@/discord/components/interactive-message/attach-interactive-message-collector";
import { COLLECTOR_IDLE_MS } from "@/discord/components/interactive-message/interactive-message-collector";
import type { InteractiveMessageOptions } from "@/discord/components/interactive-message/mount-interactive-message";
import { createStateStore } from "@/discord/components/interactive-message/state-store";
import { renderStatefulView } from "@/discord/view/render-stateful-view";
import { viewLayout } from "@/discord/view/view-layout";

/** Mount an interactive message with the update path used for settings editor modal submissions. */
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
