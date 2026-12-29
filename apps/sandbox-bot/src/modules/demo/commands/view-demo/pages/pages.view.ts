import type { PaginatorRender } from "@azurioh/discord-kernel/discord/components/paginator";
import { PAGINATOR_MESSAGES } from "@/components/paginator/i18n/paginator.messages";
import { VIEW_DEMO_MESSAGES } from "@/modules/demo/i18n/demo.messages";
import type { Translate } from "@/shared/i18n/translate";

/**
 * Build the V2 page renderer. The kernel paginator adds navigation after the page status.
 *
 * @param t - Translates the title, items and page status.
 * @returns The renderer used when the paginator opens or changes page.
 */
export function createPagesView(t: Translate): PaginatorRender<number> {
	return (pageItems, page, count, total) => {
		const items = pageItems.map((item) => t(VIEW_DEMO_MESSAGES.pageItem, { item }));
		return {
			components: [
				{ type: "text", content: t(VIEW_DEMO_MESSAGES.pagesHeading) },
				{
					type: "container",
					children: [{ type: "text", content: items.join("\n") }],
				},
				{ type: "text", content: t(PAGINATOR_MESSAGES.footer, { page, count, total }) },
			],
		};
	};
}
