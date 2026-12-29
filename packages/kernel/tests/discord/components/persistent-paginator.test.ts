import {
	type Attachment,
	Collection,
	ComponentType,
	EmbedBuilder,
	MessageFlags,
	MessageFlagsBitField,
} from "discord.js";
import { describe, expect, it, vi } from "vitest";
import type { ComponentRuntime, RoutableInteraction } from "@/discord/components/component-router";
import {
	createPersistentPaginator,
	decodePaginatorPage,
	encodePaginatorPage,
	type PersistentPage,
} from "@/discord/components/persistent-paginator";
import type { RenderedMessage } from "@/discord/view/render-view";
import {
	MissingAttachmentError,
	ViewLayoutSwitchError,
	ViewLimitError,
} from "@/discord/view/view-errors";
import { MAX_V2_TEXT_CHARACTERS } from "@/discord/view/view-limits";
import type { Logger } from "@/logger";
import { createDeferred } from "../../support/deferred";
import { createFakeLogger } from "../../support/fake-logger";
import { type ComponentJson, messageComponents } from "../../support/view-parts";

const CUSTOM_ID = "reminders";
const PAGE_COUNT = 3;

function createRuntime(logger: Logger = createFakeLogger()): ComponentRuntime {
	return {
		logger,
		presenter: {} as ComponentRuntime["presenter"],
		translator: {} as ComponentRuntime["translator"],
	};
}

function createFetcher(pageCount = PAGE_COUNT): (page: number) => Promise<PersistentPage> {
	return vi.fn(async (page: number) => ({
		view: { embeds: [new EmbedBuilder().setTitle(`Page ${page}`)] },
		pageCount,
	}));
}

/** Minimal stand-in for a clicked button; the paginator only reads these fields. */
function createButtonClick(
	clickedId: string,
	flags = new MessageFlagsBitField(),
	attachments = new Collection<string, Attachment>(),
): {
	interaction: RoutableInteraction;
	deferUpdate: ReturnType<typeof vi.fn>;
	editReply: ReturnType<
		typeof vi.fn<
			(message: RenderedMessage) => Promise<{ attachments: Collection<string, Attachment> }>
		>
	>;
} {
	const deferUpdate = vi.fn().mockResolvedValue(undefined);
	const editReply = vi
		.fn<(message: RenderedMessage) => Promise<{ attachments: Collection<string, Attachment> }>>()
		.mockResolvedValue({ attachments });
	const interaction = {
		customId: clickedId,
		isButton: () => true,
		deferUpdate,
		editReply,
		// A clicked button always carries the message it sits on, which is what
		// the edit reads to work out which attachments to keep.
		message: { id: "message", attachments, flags },
	} as unknown as RoutableInteraction;
	return { interaction, deferUpdate, editReply };
}

function buttonIds(rows: readonly ComponentJson[]): (string | undefined)[] {
	return rows.flatMap((row) => row.components?.map((entry) => entry.custom_id) ?? []);
}

function disabledFlags(rows: readonly ComponentJson[]): (boolean | undefined)[] {
	return rows.flatMap((row) => row.components?.map((entry) => entry.disabled) ?? []);
}

describe("customId encoding", () => {
	it("round-trips a page through encode/decode", () => {
		const encoded = encodePaginatorPage(CUSTOM_ID, 4);
		expect(encoded).toBe("reminders:page:4");
		expect(decodePaginatorPage(CUSTOM_ID, encoded)).toBe(4);
	});

	it("stays under the handler prefix the router matches on", () => {
		expect(encodePaginatorPage(CUSTOM_ID, 1).startsWith(`${CUSTOM_ID}:`)).toBe(true);
	});

	it("rejects a customId belonging to another handler", () => {
		expect(decodePaginatorPage(CUSTOM_ID, "other:page:2")).toBeNull();
	});

	it("rejects malformed page segments", () => {
		expect(decodePaginatorPage(CUSTOM_ID, "reminders:page:")).toBeNull();
		expect(decodePaginatorPage(CUSTOM_ID, "reminders:page:abc")).toBeNull();
		expect(decodePaginatorPage(CUSTOM_ID, "reminders:page:-2")).toBeNull();
		expect(decodePaginatorPage(CUSTOM_ID, "reminders:page:1e3")).toBeNull();
		expect(decodePaginatorPage(CUSTOM_ID, CUSTOM_ID)).toBeNull();
	});
});

describe("createPersistentPaginator rendering", () => {
	it("renders the first page with navigation targets around it", async () => {
		const paginator = createPersistentPaginator({
			customId: CUSTOM_ID,
			fetchPage: createFetcher(),
		});

		const payload = await paginator.render();

		expect(buttonIds(messageComponents(payload))).toEqual(["reminders:page:1", "reminders:page:2"]);
		expect(disabledFlags(messageComponents(payload))).toEqual([true, false]);
	});

	it("drops the action row when there is a single page", async () => {
		const paginator = createPersistentPaginator({
			customId: CUSTOM_ID,
			fetchPage: createFetcher(1),
		});

		const payload = await paginator.render();

		expect(payload.components).toEqual([]);
		expect(payload.embeds).toHaveLength(1);
	});

	it("exposes a handler registered under the plain customId", () => {
		const paginator = createPersistentPaginator({
			customId: CUSTOM_ID,
			fetchPage: createFetcher(),
		});

		expect(paginator.handler.customId).toBe(CUSTOM_ID);
	});
});

describe("createPersistentPaginator clamping", () => {
	it("disables the next button on the last page", async () => {
		const paginator = createPersistentPaginator({
			customId: CUSTOM_ID,
			fetchPage: createFetcher(),
		});

		const payload = await paginator.render(PAGE_COUNT);

		expect(disabledFlags(messageComponents(payload))).toEqual([false, true]);
		expect(buttonIds(messageComponents(payload))).toEqual(["reminders:page:2", "reminders:page:3"]);
	});

	it("clamps a page beyond the last one back into range", async () => {
		const fetchPage = createFetcher();
		const paginator = createPersistentPaginator({ customId: CUSTOM_ID, fetchPage });

		const payload = await paginator.render(99);

		expect(fetchPage).toHaveBeenLastCalledWith(PAGE_COUNT);
		expect(buttonIds(messageComponents(payload))).toEqual(["reminders:page:2", "reminders:page:3"]);
	});

	it("clamps a page below the first one", async () => {
		const fetchPage = createFetcher();
		const paginator = createPersistentPaginator({ customId: CUSTOM_ID, fetchPage });

		await paginator.render(-3);

		expect(fetchPage).toHaveBeenLastCalledWith(1);
	});
});

describe("createPersistentPaginator click handling", () => {
	it("updates the message with the page carried by the customId", async () => {
		const fetchPage = createFetcher();
		const paginator = createPersistentPaginator({ customId: CUSTOM_ID, fetchPage });
		const { interaction, editReply } = createButtonClick(encodePaginatorPage(CUSTOM_ID, 2));

		await paginator.handler.handle(interaction, createRuntime());

		expect(fetchPage).toHaveBeenLastCalledWith(2);
		expect(editReply).toHaveBeenCalledWith(
			expect.objectContaining({
				components: expect.anything(),
			}),
		);
		const payload = editReply.mock.lastCall?.[0];
		expect(buttonIds(messageComponents(payload))).toEqual(["reminders:page:1", "reminders:page:3"]);
	});

	it("clears old content when a V1 page only has an embed", async () => {
		const paginator = createPersistentPaginator({
			customId: CUSTOM_ID,
			fetchPage: createFetcher(),
		});
		const { interaction, editReply } = createButtonClick(encodePaginatorPage(CUSTOM_ID, 2));

		expect(await paginator.render()).not.toHaveProperty("content");
		await paginator.handler.handle(interaction, createRuntime());

		expect(editReply).toHaveBeenCalledWith(
			expect.objectContaining({ content: "", embeds: [expect.anything()] }),
		);
	});

	it("acknowledges a V1 click before reading the page source", async () => {
		const order: string[] = [];
		const fetchPage = vi.fn(async (page: number) => {
			order.push("fetchPage");
			return {
				view: { embeds: [new EmbedBuilder().setTitle(`Page ${page}`)] },
				pageCount: PAGE_COUNT,
			};
		});
		const paginator = createPersistentPaginator({ customId: CUSTOM_ID, fetchPage });
		const { interaction, deferUpdate, editReply } = createButtonClick(
			encodePaginatorPage(CUSTOM_ID, 2),
		);
		deferUpdate.mockImplementation(async () => {
			order.push("deferUpdate");
		});
		editReply.mockImplementation(async () => {
			order.push("editReply");
			return { attachments: new Collection() };
		});

		await paginator.handler.handle(interaction, createRuntime());

		expect(order).toEqual(["deferUpdate", "fetchPage", "editReply"]);
		expect(deferUpdate).toHaveBeenCalledOnce();
	});

	it("falls back to the first page on a stale customId instead of throwing", async () => {
		const logger = createFakeLogger();
		const fetchPage = createFetcher();
		const paginator = createPersistentPaginator({ customId: CUSTOM_ID, fetchPage });
		const { interaction, editReply } = createButtonClick("reminders:legacy-shape");

		await expect(
			paginator.handler.handle(interaction, createRuntime(logger)),
		).resolves.toBeUndefined();

		expect(fetchPage).toHaveBeenLastCalledWith(1);
		expect(editReply).toHaveBeenCalledTimes(1);
		expect(logger.warn).toHaveBeenCalledWith(
			expect.objectContaining({ customId: "reminders:legacy-shape" }),
			"Unreadable paginator page, falling back to the first page",
		);
	});

	it("clamps a click pointing past a dataset that shrank since the message was sent", async () => {
		const fetchPage = createFetcher();
		const paginator = createPersistentPaginator({ customId: CUSTOM_ID, fetchPage });
		const { interaction } = createButtonClick(encodePaginatorPage(CUSTOM_ID, 12));

		await paginator.handler.handle(interaction, createRuntime());

		expect(fetchPage).toHaveBeenLastCalledWith(PAGE_COUNT);
	});

	it("ignores an interaction that is not a button", async () => {
		const fetchPage = createFetcher();
		const paginator = createPersistentPaginator({ customId: CUSTOM_ID, fetchPage });
		const modal = {
			customId: encodePaginatorPage(CUSTOM_ID, 2),
			isButton: () => false,
		} as unknown as RoutableInteraction;

		await paginator.handler.handle(modal, createRuntime());

		expect(fetchPage).not.toHaveBeenCalled();
	});
});

describe("createPersistentPaginator degenerate totals", () => {
	// A source that reports no page must not clamp the 1-based index to 0 and
	// refetch an index the caller was never told it could receive.
	it("never asks for a page below the first when the dataset is empty", async () => {
		const fetchPage = createFetcher(0);
		const paginator = createPersistentPaginator({ customId: CUSTOM_ID, fetchPage });

		const payload = await paginator.render();

		expect(fetchPage).toHaveBeenCalledTimes(1);
		expect(fetchPage).toHaveBeenLastCalledWith(1);
		expect(payload.components).toEqual([]);
	});

	it("treats a non-finite total as a single page", async () => {
		const fetchPage = createFetcher(Number.NaN);
		const paginator = createPersistentPaginator({ customId: CUSTOM_ID, fetchPage });

		const payload = await paginator.render();

		expect(fetchPage).toHaveBeenCalledTimes(1);
		expect(payload.components).toEqual([]);
	});
});

describe("createPersistentPaginator with Components V2 pages", () => {
	function createV2Fetcher() {
		return vi.fn(async (page: number) => ({
			view: { components: [{ type: "text" as const, content: `Page ${page}` }] },
			pageCount: PAGE_COUNT,
		}));
	}

	it("appends the navigation as a buttons node after the page's components, flagged V2", async () => {
		const paginator = createPersistentPaginator({
			customId: CUSTOM_ID,
			fetchPage: createV2Fetcher(),
		});

		const payload = await paginator.render();

		expect(payload.flags).toEqual([MessageFlags.IsComponentsV2]);
		expect(messageComponents(payload).map((component) => component.type)).toEqual([
			ComponentType.TextDisplay,
			ComponentType.ActionRow,
		]);
		expect(buttonIds(messageComponents(payload).slice(1))).toEqual([
			"reminders:page:1",
			"reminders:page:2",
		]);
	});

	it("clears legacy content and embeds when switching a page from V1 to V2", async () => {
		const paginator = createPersistentPaginator({
			customId: CUSTOM_ID,
			fetchPage: createV2Fetcher(),
		});
		const { interaction, editReply } = createButtonClick(encodePaginatorPage(CUSTOM_ID, 2));

		await paginator.handler.handle(interaction, createRuntime());

		expect(editReply).toHaveBeenCalledWith(
			expect.objectContaining({ content: "", embeds: [], flags: [MessageFlags.IsComponentsV2] }),
		);
	});

	it("rejects a slower V1 page after an overlapping click upgrades the message to V2", async () => {
		const slower = createDeferred<PersistentPage>();
		const faster = createDeferred<PersistentPage>();
		const edited = createDeferred<{ attachments: Collection<string, Attachment> }>();
		const fetchPage = vi.fn((page: number) => (page === 1 ? slower.promise : faster.promise));
		const paginator = createPersistentPaginator({ customId: CUSTOM_ID, fetchPage });
		const v1Click = createButtonClick(encodePaginatorPage(CUSTOM_ID, 1));
		const v2Click = createButtonClick(encodePaginatorPage(CUSTOM_ID, 3));
		v2Click.editReply.mockReturnValueOnce(edited.promise);

		const v1 = paginator.handler.handle(v1Click.interaction, createRuntime());
		const v2 = paginator.handler.handle(v2Click.interaction, createRuntime());
		await vi.waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(2));
		faster.resolve({
			view: { components: [{ type: "text", content: "Page 3" }] },
			pageCount: PAGE_COUNT,
		});
		await vi.waitFor(() => expect(v2Click.editReply).toHaveBeenCalledOnce());
		slower.resolve({ view: { content: "Page 1" }, pageCount: PAGE_COUNT });
		edited.resolve({ attachments: new Collection() });
		await v2;

		await expect(v1).rejects.toThrow(ViewLayoutSwitchError);
		expect(v1Click.editReply).not.toHaveBeenCalled();
	});

	it.each(["removal", "upload"] as const)(
		"uses the attachments from an overlapping %s before rendering the next page",
		async (change) => {
			const removing = change === "removal";
			const file = { id: "file", name: "a.txt" } as Attachment;
			const full = new Collection([[file.id, file]]);
			const empty = new Collection<string, Attachment>();
			const before = removing ? full : empty;
			const after = removing ? empty : full;
			const flags = new MessageFlagsBitField(MessageFlags.IsComponentsV2);
			// Reverse which of the two clicks finishes fetching first.
			const mutationPage = removing ? 2 : 1;
			const referencePage = removing ? 1 : 2;
			const reference = createDeferred<PersistentPage>();
			const mutation = createDeferred<PersistentPage>();
			const fetchPage = vi.fn((page: number) =>
				page === mutationPage ? mutation.promise : reference.promise,
			);
			const paginator = createPersistentPaginator({ customId: CUSTOM_ID, fetchPage });
			const mutatingClick = createButtonClick(
				encodePaginatorPage(CUSTOM_ID, mutationPage),
				flags,
				before,
			);
			const referencingClick = createButtonClick(
				encodePaginatorPage(CUSTOM_ID, referencePage),
				flags,
				before,
			);
			const [first, second] = removing
				? [referencingClick, mutatingClick]
				: [mutatingClick, referencingClick];
			const firstResult = paginator.handler.handle(first.interaction, createRuntime());
			const secondResult = paginator.handler.handle(second.interaction, createRuntime());
			const [mutationResult, referenceResult] = removing
				? [secondResult, firstResult]
				: [firstResult, secondResult];
			const delivered = createDeferred<{ attachments: Collection<string, Attachment> }>();
			mutatingClick.editReply.mockReturnValueOnce(delivered.promise);
			await vi.waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(2));
			mutation.resolve({
				view: {
					components: [{ type: "text", content: change }],
					files: removing ? [] : [{ name: file.name, bytes: new Uint8Array([1]) }],
				},
				pageCount: PAGE_COUNT,
			});
			await vi.waitFor(() => expect(mutatingClick.editReply).toHaveBeenCalledOnce());
			reference.resolve({
				view: { components: [{ type: "file", name: file.name }] },
				pageCount: PAGE_COUNT,
			});
			delivered.resolve({ attachments: after });
			await mutationResult;

			if (removing) {
				await expect(referenceResult).rejects.toThrow(MissingAttachmentError);
				expect(referencingClick.editReply).not.toHaveBeenCalled();
			} else {
				await expect(referenceResult).resolves.toBeUndefined();
				expect(referencingClick.editReply).toHaveBeenCalledOnce();
				expect(referencingClick.editReply.mock.lastCall?.[0]).not.toHaveProperty("files");
			}
		},
	);

	it("acknowledges but refuses to edit an existing V2 message with a V1 page", async () => {
		const paginator = createPersistentPaginator({
			customId: CUSTOM_ID,
			fetchPage: createFetcher(),
		});
		const { interaction, deferUpdate, editReply } = createButtonClick(
			encodePaginatorPage(CUSTOM_ID, 2),
			new MessageFlagsBitField(MessageFlags.IsComponentsV2),
		);

		await expect(paginator.handler.handle(interaction, createRuntime())).rejects.toThrow(
			ViewLayoutSwitchError,
		);
		expect(deferUpdate).toHaveBeenCalledOnce();
		expect(editReply).not.toHaveBeenCalled();
	});

	it("retains a referenced file already attached to the V2 message", async () => {
		const file = { id: "file", name: "a.txt" } as Attachment;
		const paginator = createPersistentPaginator({
			customId: CUSTOM_ID,
			fetchPage: async () => ({
				view: { components: [{ type: "file", name: file.name }] },
				pageCount: 1,
			}),
		});
		const { interaction, editReply } = createButtonClick(
			encodePaginatorPage(CUSTOM_ID, 1),
			new MessageFlagsBitField(MessageFlags.IsComponentsV2),
			new Collection([[file.id, file]]),
		);

		await paginator.handler.handle(interaction, createRuntime());

		const message = editReply.mock.lastCall?.[0];
		expect(messageComponents(message)).toEqual([
			expect.objectContaining({ type: ComponentType.File, file: { url: "attachment://a.txt" } }),
		]);
		expect(message).not.toHaveProperty("files");
		expect(message).not.toHaveProperty("attachments");
	});

	it("acknowledges a V2 click before reading the page source", async () => {
		const fetchPage = createV2Fetcher();
		const paginator = createPersistentPaginator({ customId: CUSTOM_ID, fetchPage });
		const { interaction, deferUpdate, editReply } = createButtonClick(
			encodePaginatorPage(CUSTOM_ID, 2),
			new MessageFlagsBitField(MessageFlags.IsComponentsV2),
		);

		await paginator.handler.handle(interaction, createRuntime());

		expect(deferUpdate).toHaveBeenCalledOnce();
		expect(deferUpdate).toHaveBeenCalledBefore(fetchPage);
		expect(fetchPage).toHaveBeenCalledBefore(editReply);
	});

	it("acknowledges but refuses to edit with a missing V2 attachment", async () => {
		const paginator = createPersistentPaginator({
			customId: CUSTOM_ID,
			fetchPage: async () => ({
				view: { components: [{ type: "file", name: "a.txt" }] },
				pageCount: 1,
			}),
		});
		const { interaction, deferUpdate, editReply } = createButtonClick(
			encodePaginatorPage(CUSTOM_ID, 1),
			new MessageFlagsBitField(MessageFlags.IsComponentsV2),
		);

		await expect(paginator.handler.handle(interaction, createRuntime())).rejects.toThrow(
			MissingAttachmentError,
		);
		expect(deferUpdate).toHaveBeenCalledOnce();
		expect(editReply).not.toHaveBeenCalled();
	});

	it("acknowledges but refuses to edit with a page over the V2 text limit", async () => {
		const paginator = createPersistentPaginator({
			customId: CUSTOM_ID,
			fetchPage: async () => ({
				view: { components: [{ type: "text", content: "x".repeat(MAX_V2_TEXT_CHARACTERS + 1) }] },
				pageCount: 1,
			}),
		});
		const { interaction, deferUpdate, editReply } = createButtonClick(
			encodePaginatorPage(CUSTOM_ID, 1),
			new MessageFlagsBitField(MessageFlags.IsComponentsV2),
		);

		await expect(paginator.handler.handle(interaction, createRuntime())).rejects.toThrow(
			ViewLimitError,
		);
		expect(deferUpdate).toHaveBeenCalledOnce();
		expect(editReply).not.toHaveBeenCalled();
	});

	// After a restart the only state left is the customId: the edit a click
	// makes must still carry the flag, or Discord would read it as a V1 message.
	it("keeps the V2 flag on the page a click renders after a restart", async () => {
		const paginator = createPersistentPaginator({
			customId: CUSTOM_ID,
			fetchPage: createV2Fetcher(),
		});
		const { interaction, editReply } = createButtonClick(
			encodePaginatorPage(CUSTOM_ID, 3),
			new MessageFlagsBitField(MessageFlags.IsComponentsV2),
		);

		await paginator.handler.handle(interaction, createRuntime());

		const payload = editReply.mock.lastCall?.[0];
		expect(payload?.flags).toEqual([MessageFlags.IsComponentsV2]);
		expect(buttonIds(messageComponents(payload).slice(1))).toEqual([
			"reminders:page:2",
			"reminders:page:3",
		]);
		expect(disabledFlags(messageComponents(payload).slice(1))).toEqual([false, true]);
	});
});
