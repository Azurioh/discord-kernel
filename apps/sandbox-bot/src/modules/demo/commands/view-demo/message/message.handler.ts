import type { Context } from "@azurioh/discord-kernel/discord/command/context";
import { sendView } from "@azurioh/discord-kernel/discord/command/send-view";
import type { Logger } from "@azurioh/discord-kernel/logger";
import type { messageOptions } from "@/modules/demo/commands/view-demo/message/message.options";
import { createMessageView } from "@/modules/demo/commands/view-demo/message/message.view";

/**
 * Build a command handler that sends the V2 message in the requested visibility.
 *
 * @param logger - Receives delivery failures for the ephemeral reply.
 * @returns The message subcommand handler.
 */
export function createMessageHandler(
	logger: Logger,
): (ctx: Context<typeof messageOptions>) => Promise<void> {
	return async (ctx) => {
		const view = createMessageView(ctx.t);
		if (ctx.options.ephemeral === true) {
			await sendView(ctx.interaction, view, { ephemeral: true }, logger);
			return;
		}
		await ctx.reply(view);
	};
}
