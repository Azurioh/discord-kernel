import type { ComponentType } from "discord.js";
import { renderStatefulView } from "@/discord/view/render-stateful-view";
import type { RenderedMessage } from "@/discord/view/render-view";
import type { V1View, V2View, View } from "@/discord/view/view";

/**
 * A rendered component as plain JSON. A link button carries no `custom_id`,
 * so the union discord.js returns is read loosely rather than narrowed six
 * ways for an assertion that only looks up a few keys.
 */
export interface ComponentJson {
	readonly type: ComponentType;
	readonly content?: string;
	readonly custom_id?: string;
	readonly disabled?: boolean;
	readonly accessory?: ComponentJson & { readonly emoji?: { readonly name?: string } };
	readonly components?: readonly ComponentJson[];
	readonly [key: string]: unknown;
}

/**
 * A view expected in the V1 layout (content, embeds, rows), narrowed once.
 *
 * @param view - What a screen rendered.
 * @returns The same view, typed V1.
 * @throws {Error} When the view is a Components V2 view.
 */
export function asV1View<S>(view: View<S>): V1View<S> {
	if (view.components !== undefined) {
		throw new Error("expected a V1 view, got a Components V2 one");
	}
	return view;
}

/**
 * A view expected in the Components V2 layout, narrowed once.
 *
 * @param view - What a screen rendered.
 * @returns The same view, typed V2.
 * @throws {Error} When the view is a V1 view.
 */
export function asV2View<S>(view: View<S>): V2View<S> {
	if (view.components === undefined) {
		throw new Error("expected a Components V2 view, got a V1 one");
	}
	return view;
}

/**
 * Read the components of a rendered Discord message as JSON.
 * @param message - The renderer output, if a send was recorded.
 * @returns One JSON object per top-level component.
 */
export function messageComponents(message: RenderedMessage | undefined): ComponentJson[] {
	return (message?.components ?? []).map(
		(component) => component.toJSON() as unknown as ComponentJson,
	);
}

/**
 * The JSON of every top-level component a view renders to, as Discord
 * receives it: a V1 view's action rows, a V2 view's top-level nodes.
 *
 * @param view - What a screen rendered.
 * @param state - The state its controls render against.
 * @param disabled - Render it as the ended render does, every control disabled.
 * @returns One JSON object per top-level component.
 */
export function renderedComponents<S>(view: View<S>, state: S, disabled = false): ComponentJson[] {
	return messageComponents(renderStatefulView(view, state, { disabled }));
}
