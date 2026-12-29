import type { ButtonsRow, View } from "@/discord/view/view";

/**
 * A page's view with the paginator's navigation row appended, in the page's
 * own layout: a row after the V1 view's `rows`, a `buttons` node after the V2
 * view's `components`. `null` (a single page, nothing to navigate to) leaves
 * the page as it is.
 *
 * @param page - The view the caller rendered for one page.
 * @param navigation - The previous/next row, or `null` when there is no other page.
 * @returns The page with its navigation, in the same layout.
 */
export function withNavigation<S>(page: View<S>, navigation: ButtonsRow<S> | null): View<S> {
	if (navigation === null) {
		return page;
	}
	if (page.components !== undefined) {
		return { ...page, components: [...page.components, navigation] };
	}
	return { ...page, rows: [...(page.rows ?? []), navigation] };
}
