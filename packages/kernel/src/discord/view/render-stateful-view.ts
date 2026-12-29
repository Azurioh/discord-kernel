import type { Attachment } from "discord.js";
import { type RenderedMessage, type RenderOptions, renderView } from "@/discord/view/render-view";
import type { View } from "@/discord/view/view";
import type { ViewLayout } from "@/discord/view/view-layout";

/** What a stateful render takes besides its state; never ephemeral, so it fits every send kind. */
interface StatefulRenderOptions {
	readonly disabled?: boolean;
	readonly attachments?: readonly Attachment[];
	readonly previous?: ViewLayout;
}

/**
 * `renderView` for code generic over the state its view's controls read.
 *
 * `RenderOptions<S>` requires `state` exactly when `S` is not `never`, a
 * conditional TypeScript cannot resolve for a type parameter: this states the
 * state once, where the caller holds one, instead of asserting the options
 * type at every generic call site.
 *
 * @param view - What the message shows.
 * @param state - The state its buttons render against.
 * @param options - Disabled, current attachments and previous layout.
 * @returns The options for reply, editReply, followUp or update.
 * @throws {ViewLayoutSwitchError | EmptyViewError | ViewLimitError | MissingAttachmentError} From `renderView`.
 */
export function renderStatefulView<S>(
	view: View<S>,
	state: S,
	options: StatefulRenderOptions,
): RenderedMessage {
	return renderView(view, { ...options, state } as RenderOptions<S> & {
		readonly ephemeral?: false;
	});
}
