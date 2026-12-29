import { createBooleanOption } from "@azurioh/discord-kernel/discord/command/options";
import { DEMO_CATALOG } from "@/modules/demo/i18n/demo.catalog";
import { VIEW_DEMO_MESSAGES } from "@/modules/demo/i18n/demo.messages";
import { localizedDescription } from "@/shared/discord/localized-description";

const { description, descriptionLocalizations } = localizedDescription(
	DEMO_CATALOG,
	VIEW_DEMO_MESSAGES.ephemeralDescription,
);

/** The optional visibility override for the V2 message. */
export const messageOptions = {
	ephemeral: createBooleanOption(description, { descriptionLocalizations }),
};
