import {
	type CompiledSubcommand,
	createSubCommand,
} from "@azurioh/discord-kernel/discord/command/create-command";
import type { Logger } from "@azurioh/discord-kernel/logger";
import { createPagesHandler } from "@/modules/demo/commands/view-demo/pages/pages.handler";
import { DEMO_CATALOG } from "@/modules/demo/i18n/demo.catalog";
import { VIEW_DEMO_MESSAGES } from "@/modules/demo/i18n/demo.messages";
import { localizedDescription } from "@/shared/discord/localized-description";

/**
 * Define the public V2 paginator demo, deferred before mounting.
 *
 * @param logger - Receives collector failures.
 * @returns The compiled pages subcommand.
 */
export function createPagesSubcommand(logger: Logger): CompiledSubcommand {
	return createSubCommand({
		...localizedDescription(DEMO_CATALOG, VIEW_DEMO_MESSAGES.pagesDescription),
		defer: true,
		ephemeral: false,
		handler: createPagesHandler(logger),
	});
}
