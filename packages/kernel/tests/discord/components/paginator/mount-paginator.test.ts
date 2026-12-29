import { Collection, ComponentType, EmbedBuilder, MessageFlags } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { mountPaginator } from "@/discord/components/paginator/mount-paginator";
import type { PageState } from "@/discord/components/paginator/page-state";
import type { PaginatorRender } from "@/discord/components/paginator/paginator-view";
import { createButton } from "@/discord/interaction/button";
import type { RenderedMessage } from "@/discord/view/render-view";
import type { View } from "@/discord/view/view";
import { createFakeLogger } from "../../../support/fake-logger";
import {
	type ComponentJson,
	messageComponents,
	renderedComponents,
} from "../../../support/view-parts";

const OWNER_ID = "owner-1";
const ITEMS = ["a", "b", "c", "d", "e"];
const PAGE_SIZE = 2;
const PREV_ID = "paginator:prev";
const NEXT_ID = "paginator:next";

const V1_RENDER: PaginatorRender<string> = (pageItems, page, count) => ({
	embeds: [new EmbedBuilder().setTitle(`Page ${page}/${count}: ${pageItems.join(",")}`)],
});

const V2_RENDER: PaginatorRender<string> = (pageItems, page, count) => ({
	components: [{ type: "text", content: `Page ${page}/${count}: ${pageItems.join(",")}` }],
});

/** Mount a paginator on a fake deferred interaction, capturing its collector's handlers. */
async function mount(render: PaginatorRender<string>, items: string[] = ITEMS) {
	const handlers = new Map<string, (arg: unknown) => unknown>();
	const response = {
		attachments: new Collection(),
		createMessageComponentCollector: vi.fn(() => ({
			on(event: string, handler: (arg: unknown) => unknown) {
				handlers.set(event, handler);
			},
			stop: () => undefined,
		})),
	};
	const editReply = vi.fn(async (_payload: RenderedMessage) => response);
	const interaction = { editReply } as unknown as Parameters<typeof mountPaginator>[0];

	await mountPaginator(interaction, {
		items,
		pageSize: PAGE_SIZE,
		ownerId: OWNER_ID,
		logger: createFakeLogger(),
		render,
	});

	return {
		editReply,
		response,
		/** Click a navigation button and hand back what the click updated the message with. */
		click: async (customId: string): Promise<RenderedMessage | undefined> => {
			const update = vi.fn(async (_payload: RenderedMessage) => ({
				resource: { message: response },
			}));
			await handlers.get("collect")?.({
				customId,
				user: { id: OWNER_ID },
				update,
				isButton: () => true,
				isAnySelectMenu: () => false,
				message: { attachments: new Collection() },
			});
			return update.mock.calls[0]?.[0];
		},
		end: () => handlers.get("end")?.(undefined),
	};
}

/** The navigation row's buttons: the last top-level component, in either layout. */
function navigation(message: RenderedMessage | undefined): ComponentJson[] {
	const row = messageComponents(message).at(-1);
	expect(row?.type).toBe(ComponentType.ActionRow);
	return [...(row?.components ?? [])];
}

describe("PaginatorRender", () => {
	it("returns a view, which the paginator renders against the page state", () => {
		const view: View<PageState> = V1_RENDER(["a"], 1, 1, 1);

		expect(renderedComponents(view, { page: 1 })).toEqual([]);
	});

	it("clears the first page's content when the next V1 page only has an embed", async () => {
		const { click, editReply } = await mount((items, page, count, size) => {
			const { embeds } = V1_RENDER(items, page, count, size);
			return { embeds, ...(page === 1 ? { content: "First page introduction" } : {}) };
		});

		expect(editReply.mock.calls[0]?.[0].content).toBe("First page introduction");
		expect(await click(NEXT_ID)).toMatchObject({ content: "", embeds: [expect.anything()] });
	});

	it("appends navigation after an existing V1 action row", async () => {
		const pageButton = createButton<PageState>({ id: "page-action", label: "Open page" });
		const { editReply } = await mount(() => ({
			rows: [{ type: "buttons", buttons: [pageButton] }],
		}));

		expect(
			messageComponents(editReply.mock.calls[0]?.[0]).map((row) =>
				row.components?.map((button) => button.custom_id),
			),
		).toEqual([["page-action"], [PREV_ID, NEXT_ID]]);
	});
});

describe.each([
	["V1", V1_RENDER],
	["V2", V2_RENDER],
] as const)("mountPaginator with %s pages", (layout, render) => {
	it("appends the navigation row after the page, in the page's own layout", async () => {
		const { editReply } = await mount(render);
		const first = editReply.mock.calls[0]?.[0];

		const types = messageComponents(first).map((component) => component.type);
		expect(types).toEqual(
			layout === "V1"
				? [ComponentType.ActionRow]
				: [ComponentType.TextDisplay, ComponentType.ActionRow],
		);
		expect(first?.flags).toEqual(layout === "V1" ? undefined : [MessageFlags.IsComponentsV2]);
		if (layout === "V1") {
			expect(first?.embeds?.[0]?.toJSON().title).toBe("Page 1/3: a,b");
		}
		expect(navigation(first).map((button) => [button.custom_id, button.disabled])).toEqual([
			[PREV_ID, true],
			[NEXT_ID, false],
		]);
	});

	it("moves to the next page and back", async () => {
		const { click } = await mount(render);

		const second = await click(NEXT_ID);
		expect(navigation(second).map((button) => button.disabled)).toEqual([false, false]);
		expect(JSON.stringify(second?.embeds ?? messageComponents(second))).toContain("Page 2/3: c,d");

		const back = await click(PREV_ID);
		expect(navigation(back).map((button) => button.disabled)).toEqual([true, false]);
		expect(JSON.stringify(back?.embeds ?? messageComponents(back))).toContain("Page 1/3: a,b");
	});

	it("disables every navigation control once it ends", async () => {
		const { editReply, end } = await mount(render);

		end();

		await vi.waitFor(() => expect(editReply).toHaveBeenCalledTimes(2));
		const ended = editReply.mock.calls[1]?.[0];
		expect(navigation(ended).map((button) => button.disabled)).toEqual([true, true]);
		expect(ended?.flags).toEqual(layout === "V1" ? undefined : [MessageFlags.IsComponentsV2]);
	});

	it("sends a single page without navigation, and collects nothing", async () => {
		const { editReply, response } = await mount(render, ["only"]);

		const types = messageComponents(editReply.mock.calls[0]?.[0]).map(
			(component) => component.type,
		);
		expect(types).not.toContain(ComponentType.ActionRow);
		expect(response.createMessageComponentCollector).not.toHaveBeenCalled();
	});
});
