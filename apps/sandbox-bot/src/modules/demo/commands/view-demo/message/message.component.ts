import { sendView } from "@azurioh/discord-kernel/discord/command/send-view";
import type { ComponentHandler } from "@azurioh/discord-kernel/discord/components/component-router";
import { interactionLocale } from "@azurioh/discord-kernel/discord/interaction/interaction-locale";
import { VIEW_DEMO_BUTTON_ID } from "@/modules/demo/commands/view-demo/message/message.constant";
import { VIEW_DEMO_MESSAGES } from "@/modules/demo/i18n/demo.messages";

/** Sends the member a localized confirmation when they press the demo button. */
export const viewDemoButton: ComponentHandler = {
	customId: VIEW_DEMO_BUTTON_ID,
	authorize: { kind: "anyone", because: "The button only acknowledges the click privately." },
	async handle(interaction, { translator, localeResolver, logger }) {
		if (!interaction.isButton()) {
			return;
		}
		const locale = localeResolver
			? await localeResolver.resolve(interaction)
			: interactionLocale(interaction, translator);
		await sendView(
			interaction,
			{ content: translator.translate(locale, VIEW_DEMO_MESSAGES.buttonReply) },
			{ ephemeral: true },
			logger,
		);
	},
};
