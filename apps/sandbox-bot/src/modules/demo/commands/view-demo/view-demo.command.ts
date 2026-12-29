import { createCommand } from "@azurioh/discord-kernel/discord/command/create-command";
import type { SlashCommand } from "@azurioh/discord-kernel/discord/command/types";
import type { Logger } from "@azurioh/discord-kernel/logger";
import { createMessageSubcommand } from "@/modules/demo/commands/view-demo/message/message.definition";
import { createPagesSubcommand } from "@/modules/demo/commands/view-demo/pages/pages.definition";
import { DEMO_CATALOG } from "@/modules/demo/i18n/demo.catalog";
import { VIEW_DEMO_MESSAGES } from "@/modules/demo/i18n/demo.messages";
import { localizedDescription } from "@/shared/discord/localized-description";

/**
 * Assemble the V2 message and paginator demos.
 *
 * @param deps - The deployment guilds and module logger.
 * @returns The guild-scoped slash command.
 */
export function createViewDemoCommand(deps: {
	readonly guildIds: readonly string[];
	readonly logger: Logger;
}): SlashCommand {
	return createCommand({
		name: "view-demo",
		...localizedDescription(DEMO_CATALOG, VIEW_DEMO_MESSAGES.description),
		guildIds: deps.guildIds,
		guildOnly: true,
		subcommands: {
			message: createMessageSubcommand(deps.logger),
			pages: createPagesSubcommand(deps.logger),
		},
	});
}
