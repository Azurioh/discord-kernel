import {
	type CompiledSubcommand,
	createSubCommand,
} from "@azurioh/discord-kernel/discord/command/create-command";
import type { Logger } from "@azurioh/discord-kernel/logger";
import { createMessageHandler } from "@/modules/demo/commands/view-demo/message/message.handler";
import { messageOptions } from "@/modules/demo/commands/view-demo/message/message.options";
import { DEMO_CATALOG } from "@/modules/demo/i18n/demo.catalog";
import { VIEW_DEMO_MESSAGES } from "@/modules/demo/i18n/demo.messages";
import { localizedDescription } from "@/shared/discord/localized-description";

/**
 * Define the V2 message demo, public by default.
 *
 * @param logger - Receives delivery failures.
 * @returns The compiled message subcommand.
 */
export function createMessageSubcommand(logger: Logger): CompiledSubcommand {
	return createSubCommand({
		...localizedDescription(DEMO_CATALOG, VIEW_DEMO_MESSAGES.messageDescription),
		ephemeral: false,
		options: messageOptions,
		handler: createMessageHandler(logger),
	});
}
