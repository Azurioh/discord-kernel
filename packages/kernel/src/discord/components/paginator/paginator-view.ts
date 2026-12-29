import type { InteractiveView } from "@/discord/components/interactive-message/interactive-message-collector";
import { type PageState, selectPageItems } from "@/discord/components/paginator/page-state";
import { withNavigation } from "@/discord/components/paginator/with-navigation";
import type { Button } from "@/discord/interaction/button";
import type { View } from "@/discord/view/view";

/**
 * Builds the view shown for one page, in either layout; supplied by the caller.
 * The paginator appends its navigation row to it.
 */
export type PaginatorRender<T> = (
	pageItems: T[],
	page: number,
	count: number,
	total: number,
) => View<PageState>;

export interface PaginatorViewDeps<T> {
	items: T[];
	pageSize: number;
	count: number;
	render: PaginatorRender<T>;
	buttons: Button<PageState>[];
}

/**
 * Turns a {@link PageState} into the page's view. Everything the paginator
 * sends to Discord goes through here, so the collector never builds a message
 * of its own and the two renders can never drift apart.
 */
export type PaginatorView = InteractiveView<PageState>;

export function createPaginatorView<T>(deps: PaginatorViewDeps<T>): PaginatorView {
	const { items, pageSize, count, render, buttons } = deps;
	// A single page has nothing to navigate to, so it carries no navigation row at all.
	const navigation = count <= 1 ? null : { type: "buttons" as const, buttons };

	return {
		render(state) {
			const pageItems = selectPageItems(items, state, pageSize);
			return withNavigation(render(pageItems, state.page, count, items.length), navigation);
		},
	};
}
