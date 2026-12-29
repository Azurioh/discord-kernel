import type { Context } from "@azurioh/discord-kernel/discord/command/context";
import type { Options } from "@azurioh/discord-kernel/discord/command/options";
import {
	mountPaginator,
	type PaginatorRender,
} from "@azurioh/discord-kernel/discord/components/paginator";
import type { Logger } from "@azurioh/discord-kernel/logger";
import { paginatorLabels } from "@/components/paginator/paginator.buttons";

/** How many lines the app shows on one page. */
const PAGE_SIZE = 5;

interface PaginatorProps<T> {
	/** The full list, before it is split into pages. */
	readonly items: readonly T[];
	readonly pageSize?: number;
	readonly render: PaginatorRender<T>;
	/** Receives the collector's failures. */
	readonly logger: Logger;
}

/**
 * The app's paginator: the kernel's page state, buttons and collector, with
 * the app's labels and defaults. Only the member who ran the command
 * can turn the pages.
 *
 * Call it on an already-deferred interaction.
 *
 * @param ctx - the command being answered; gives the interaction, its owner and language.
 * @param props - what to list and how to render a page.
 */
export async function showPaginator<O extends Options, T>(
	ctx: Context<O>,
	props: PaginatorProps<T>,
): Promise<void> {
	await mountPaginator(ctx.interaction, {
		items: [...props.items],
		pageSize: props.pageSize ?? PAGE_SIZE,
		ownerId: ctx.interaction.user.id,
		logger: props.logger,
		labels: paginatorLabels(ctx.t),
		render: props.render,
	});
}
