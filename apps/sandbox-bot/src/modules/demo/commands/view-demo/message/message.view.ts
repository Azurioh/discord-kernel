import { createButton } from "@azurioh/discord-kernel/discord/interaction/button";
import { EMBED_COLORS } from "@azurioh/discord-kernel/discord/ui/colors";
import type { V2View } from "@azurioh/discord-kernel/discord/view/view";
import { VIEW_DEMO_BUTTON_ID } from "@/modules/demo/commands/view-demo/message/message.constant";
import { VIEW_DEMO_MESSAGES } from "@/modules/demo/i18n/demo.messages";
import type { Translate } from "@/shared/i18n/translate";

const FILE_NAME = "view-demo.txt";
const THUMBNAIL_URL = "https://cdn.discordapp.com/embed/avatars/0.png";
const FIRST_GALLERY_URL = "https://cdn.discordapp.com/embed/avatars/1.png";
const SECOND_GALLERY_URL = "https://cdn.discordapp.com/embed/avatars/2.png";

/**
 * Gather the V2 node types in one message, including an uploaded text file.
 *
 * @param t - Translates the message and file content.
 * @returns The message view in display order.
 */
export function createMessageView(t: Translate): V2View {
	return {
		components: [
			{ type: "text", content: t(VIEW_DEMO_MESSAGES.messageHeading) },
			{
				type: "container",
				accent: EMBED_COLORS.brand,
				children: [
					{
						type: "section",
						texts: [t(VIEW_DEMO_MESSAGES.buttonSection)],
						accessory: {
							button: createButton({
								id: VIEW_DEMO_BUTTON_ID,
								label: t(VIEW_DEMO_MESSAGES.buttonLabel),
								style: "primary",
							}),
						},
					},
					{ type: "separator" },
				],
			},
			{
				type: "container",
				accent: EMBED_COLORS.success,
				children: [
					{
						type: "section",
						texts: [t(VIEW_DEMO_MESSAGES.thumbnailSection)],
						accessory: {
							thumbnail: {
								url: THUMBNAIL_URL,
								description: t(VIEW_DEMO_MESSAGES.thumbnailDescription),
							},
						},
					},
					{
						type: "gallery",
						items: [
							{
								url: FIRST_GALLERY_URL,
								description: t(VIEW_DEMO_MESSAGES.firstGalleryDescription),
							},
							{
								url: SECOND_GALLERY_URL,
								description: t(VIEW_DEMO_MESSAGES.secondGalleryDescription),
							},
						],
					},
				],
			},
			{ type: "file", name: FILE_NAME },
		],
		files: [{ name: FILE_NAME, bytes: Buffer.from(t(VIEW_DEMO_MESSAGES.fileContents)) }],
	};
}
