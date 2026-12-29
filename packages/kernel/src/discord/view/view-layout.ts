import type { View } from "@/discord/view/view";

/** The two layouts a message can be sent in: V1 (content, embeds, rows) or Components V2. */
export type ViewLayout = "v1" | "v2";

/**
 * The layout a view renders in: the presence of `components` picks V2.
 *
 * @param view - The view to classify.
 * @returns `"v2"` for a Components V2 view, `"v1"` otherwise.
 */
export function viewLayout<S>(view: View<S>): ViewLayout {
	return view.components === undefined ? "v1" : "v2";
}
