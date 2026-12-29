import { createPageState } from "@azurioh/discord-kernel/discord/components/paginator";
import { renderView } from "@azurioh/discord-kernel/discord/view/render-view";
import { TranslationRegistry } from "@azurioh/discord-kernel/i18n/catalog";
import { createTranslator } from "@azurioh/discord-kernel/i18n/translator";
import { createInMemoryLogger } from "@azurioh/discord-kernel/in-memory-logger";
import { ComponentType, MessageFlags } from "discord.js";
import { expect, it } from "vitest";
import { PAGINATOR_CATALOG } from "@/components/paginator/i18n/paginator.catalog";
import { createPagesView } from "@/modules/demo/commands/view-demo/pages/pages.view";
import { DEMO_CATALOG } from "@/modules/demo/i18n/demo.catalog";

it("renders the V2 page heading, four localized items and page status in order", () => {
	const registry = new TranslationRegistry();
	registry.register(DEMO_CATALOG);
	registry.register(PAGINATOR_CATALOG);
	const translator = createTranslator(registry, {
		defaultLocale: "en",
		logger: createInMemoryLogger(),
	});
	const renderPage = createPagesView((key, params) => translator.translate("fr", key, params));

	const rendered = renderView(renderPage([5, 6, 7, 8], 2, 3, 12), { state: createPageState(2, 3) });
	expect(rendered.flags).toEqual([MessageFlags.IsComponentsV2]);
	expect(rendered.components.map((node) => node.toJSON())).toEqual([
		{ type: ComponentType.TextDisplay, content: "## Pagination V2" },
		{
			type: ComponentType.Container,
			components: [
				{ type: ComponentType.TextDisplay, content: "Élément 5\nÉlément 6\nÉlément 7\nÉlément 8" },
			],
		},
		{ type: ComponentType.TextDisplay, content: "Page 2/3 · 12 éléments" },
	]);
});
