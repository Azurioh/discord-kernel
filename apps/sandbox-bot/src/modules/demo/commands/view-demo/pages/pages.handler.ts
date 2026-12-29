import type { Context } from "@azurioh/discord-kernel/discord/command/context";
import type { Options } from "@azurioh/discord-kernel/discord/command/options";
import type { Logger } from "@azurioh/discord-kernel/logger";
import { showPaginator } from "@/components/paginator/paginator.component";
import { createPagesView } from "@/modules/demo/commands/view-demo/pages/pages.view";

const ITEM_COUNT = 12;
const PAGE_SIZE = 4;

/**
 * Build the command handler for the three-page V2 paginator.
 *
 * @param logger - Receives collector failures.
 * @returns The pages subcommand handler.
 */
export function createPagesHandler(
	logger: Logger,
): <O extends Options>(ctx: Context<O>) => Promise<void> {
	return async (ctx) => {
		await showPaginator(ctx, {
			items: Array.from({ length: ITEM_COUNT }, (_, index) => index + 1),
			pageSize: PAGE_SIZE,
			logger,
			render: createPagesView(ctx.t),
		});
	};
}
