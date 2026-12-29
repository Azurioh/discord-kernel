import { type Attachment, Collection, ComponentType, EmbedBuilder, MessageFlags } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { releaseInteractiveMessage } from "@/discord/components/interactive-message/commit-interactive-message";
import {
	COLLECTOR_IDLE_MS,
	type InteractiveSelect,
	type InteractiveView,
	mountInteractiveMessageCollector,
	type SelectComponentContext,
} from "@/discord/components/interactive-message/interactive-message-collector";
import { createStateStore } from "@/discord/components/interactive-message/state-store";
import { type Button, createButton } from "@/discord/interaction/button";
import { createStringSelect } from "@/discord/interaction/select-menu";
import { type RenderedMessage, renderView } from "@/discord/view/render-view";
import { MissingAttachmentError, ViewLayoutSwitchError } from "@/discord/view/view-errors";
import type { ViewLayout } from "@/discord/view/view-layout";
import { createDeferred } from "../../../support/deferred";
import { createFakeLogger } from "../../../support/fake-logger";

const OWNER_ID = "owner-1";
const OTHER_ID = "intruder-9";

interface Counter {
	value: number;
}

function createView(): InteractiveView<Counter> {
	return {
		render: (state) => ({
			embeds: [new EmbedBuilder().setTitle(`Value ${state.value}`)],
		}),
	};
}

/** A control both layouts render in a button row. */
const INCREMENT = createButton<Counter>({
	id: "increment",
	label: "+1",
	onClick: (ctx) => ctx.update({ value: ctx.state.value + 1 }),
});

const ACCESSORY = createButton<Counter>({ id: "accessory", label: "Accessory" });

const PICK = createStringSelect({ id: "pick", options: [{ label: "One", value: "1" }] });

/** A V1 view carrying a row of controls. */
function v1Controls(): InteractiveView<Counter> {
	return {
		render: (state) => ({
			embeds: [new EmbedBuilder().setTitle(`Value ${state.value}`)],
			rows: [
				{ type: "buttons", buttons: [INCREMENT] },
				{ type: "select", menu: PICK },
			],
		}),
	};
}

/** A V2 view carrying its controls inside and beside a container. */
function v2Controls(): InteractiveView<Counter> {
	return {
		render: (state) => ({
			components: [
				{
					type: "container",
					children: [
						{
							type: "section",
							texts: [`Value ${state.value}`],
							accessory: { button: ACCESSORY },
						},
					],
				},
				{ type: "buttons", buttons: [INCREMENT] },
				{ type: "select", menu: PICK },
			],
		}),
	};
}

/** A view whose layout follows the state: `v2` while the value is 0, `v1` after. */
function switchingView(from: ViewLayout): InteractiveView<Counter> {
	const first = from === "v2" ? v2Controls() : v1Controls();
	const then = from === "v2" ? v1Controls() : v2Controls();
	return { render: (state) => (state.value === 0 ? first : then).render(state) };
}

/** Every interactive component's custom ID and disabled state, including nested controls. */
function controlsOf(message: RenderedMessage): Record<string, boolean> {
	const json = message.components.map((component) => component.toJSON());
	const controls: Record<string, boolean> = {};
	collectControls({ value: json, controls });
	return controls;
}

function collectControls(params: { value: unknown; controls: Record<string, boolean> }): void {
	const { value, controls } = params;
	if (typeof value !== "object" || value === null) {
		return;
	}
	if ("custom_id" in value && typeof value.custom_id === "string" && "disabled" in value) {
		expect(controls).not.toHaveProperty(value.custom_id);
		controls[value.custom_id] = value.disabled === true;
	}
	for (const child of Object.values(value)) {
		collectControls({ value: child, controls });
	}
}

/**
 * Minimal stand-in for a clicked button; the collector only reads these fields,
 * the type guards it sorts button from select menu with, and the message the
 * control sits on — which is what an update plans its attachments against.
 */
function createClick(
	customId: string,
	userId = OWNER_ID,
	attachments = new Collection<string, Attachment>(),
) {
	const update = vi.fn<(payload: RenderedMessage) => Promise<unknown>>().mockResolvedValue({
		resource: { message: { attachments } },
	});
	return {
		update,
		interaction: {
			customId,
			user: { id: userId },
			update,
			isButton: () => true,
			isAnySelectMenu: () => false,
			message: { attachments },
		} as unknown as Parameters<NonNullable<Button<Counter>["onClick"]>>[0]["interaction"],
	};
}

/** The same, for a menu: `values` is what the collector unwraps into the context. */
function createPick(customId: string, values: string[], userId = OWNER_ID) {
	const update = vi.fn(async () => ({ resource: { message: { attachments: new Collection() } } }));
	return {
		update,
		interaction: {
			customId,
			user: { id: userId },
			values,
			update,
			isButton: () => false,
			isAnySelectMenu: () => true,
			message: { attachments: new Collection() },
		} as unknown as SelectComponentContext<Counter>["interaction"],
	};
}

/**
 * Harness around the collector: captures the options handed to discord.js and
 * the event handlers, so a test can fire a click or an expiry by hand.
 */
function mount(
	buttons: Button<Counter>[],
	initial: Counter = { value: 0 },
	selects: InteractiveSelect<Counter>[] = [],
	onEnd?: () => Promise<void> | void,
	rendering: {
		view?: InteractiveView<Counter>;
		layout?: ViewLayout;
		attachments?: Collection<string, Attachment>;
	} = {},
) {
	const handlers = new Map<string, (arg: unknown) => unknown>();
	const collectorOptions: { idle?: number; filter?: (clicked: unknown) => boolean } = {};

	const createMessageComponentCollector = vi.fn((options: Record<string, unknown>) => {
		Object.assign(collectorOptions, options);
		return {
			on(event: string, handler: (arg: unknown) => unknown) {
				handlers.set(event, handler);
			},
			off(event: string) {
				handlers.delete(event);
			},
			stop() {
				stopped.push("stop");
				// discord.js fires `end` on stop; whether a listener is still attached
				// is precisely what `handle.stop()` decides.
				handlers.get("end")?.(undefined);
			},
		};
	});

	const editReply = vi
		.fn<(payload: RenderedMessage) => Promise<void>>()
		.mockResolvedValue(undefined);
	const logger = createFakeLogger();
	const store = createStateStore(initial);
	const view = rendering.view ?? createView();

	const stopped: string[] = [];
	const handle = mountInteractiveMessageCollector({
		interaction: { editReply } as unknown as Parameters<
			typeof mountInteractiveMessageCollector<Counter>
		>[0]["interaction"],
		response: {
			id: "message",
			attachments: rendering.attachments ?? new Collection(),
			createMessageComponentCollector,
		} as unknown as Parameters<typeof mountInteractiveMessageCollector<Counter>>[0]["response"],
		buttons,
		selects,
		view,
		layout: rendering.layout ?? "v1",
		store,
		ownerId: OWNER_ID,
		idleMs: COLLECTOR_IDLE_MS,
		...(onEnd === undefined ? {} : { onEnd }),
		logger,
	});

	return {
		collectorOptions,
		editReply,
		handle,
		stopped,
		logger,
		store,
		view,
		collect: (arg: unknown) => handlers.get("collect")?.(arg),
		end: () => handlers.get("end")?.(undefined),
	};
}

describe("mountInteractiveMessageCollector", () => {
	it("only accepts interactions from the owner", () => {
		const { collectorOptions } = mount([]);

		expect(collectorOptions.filter?.({ user: { id: OWNER_ID } })).toBe(true);
		expect(collectorOptions.filter?.({ user: { id: OTHER_ID } })).toBe(false);
	});

	it("bounds the lifetime with an idle delay, which discord.js rearms on every collect", () => {
		// The rearming itself belongs to discord.js: passing `idle` (rather than
		// `time`, which would be an absolute deadline) is what buys it.
		const { collectorOptions } = mount([]);

		expect(collectorOptions.idle).toBe(COLLECTOR_IDLE_MS);
		expect(collectorOptions).not.toHaveProperty("time");
	});

	it("routes a click to the button carrying that custom id", async () => {
		const onClick = vi.fn();
		const buttons = [
			createButton<Counter>({ id: "increment", onClick }),
			createButton<Counter>({ id: "reset", onClick: vi.fn() }),
		];
		const { collect } = mount(buttons);

		await collect(createClick("increment").interaction);

		expect(onClick).toHaveBeenCalledTimes(1);
		expect(onClick.mock.calls[0]?.[0].state).toEqual({ value: 0 });
	});

	it("ignores an unknown custom id without throwing", async () => {
		const onClick = vi.fn();
		const { collect, logger } = mount([createButton<Counter>({ id: "increment", onClick })]);

		await expect(
			collect(createClick("gone-in-a-previous-version").interaction),
		).resolves.toBeUndefined();

		expect(onClick).not.toHaveBeenCalled();
		expect(logger.warn).not.toHaveBeenCalled();
	});

	it("advances the shared state and re-renders on update", async () => {
		const buttons = [
			createButton<Counter>({
				id: "increment",
				onClick: (ctx) => ctx.update({ value: ctx.state.value + 1 }),
			}),
		];
		const { collect, store } = mount(buttons);
		const click = createClick("increment");

		await collect(click.interaction);

		expect(store.read()).toEqual({ value: 1 });
		expect(click.update).toHaveBeenCalledTimes(1);
	});

	it.each([
		["V1", v1Controls(), "v1", { increment: true, pick: true }],
		["V2", v2Controls(), "v2", { increment: true, pick: true, accessory: true }],
	] as const)(
		"leaves every %s control visibly inert once the collector ends",
		async (_layout, view, layout, controls) => {
			const { end, editReply } = mount([INCREMENT], { value: 0 }, [], undefined, { view, layout });

			end();

			await vi.waitFor(() => expect(editReply).toHaveBeenCalledTimes(1));
			const ended = (editReply.mock.calls as unknown as [RenderedMessage][])[0]?.[0];
			if (ended === undefined) {
				throw new Error("expected the ended render to be sent");
			}
			expect(controlsOf(ended)).toEqual(controls);
			// Neutralising the controls leaves the message's attachments alone.
			expect(ended).not.toHaveProperty("files");
			expect(ended).not.toHaveProperty("attachments");
		},
	);

	it("keeps a V2 message flagged on its ended render", async () => {
		const { end, editReply } = mount([INCREMENT], { value: 0 }, [], undefined, {
			view: v2Controls(),
			layout: "v2",
		});

		end();

		await vi.waitFor(() =>
			expect(editReply).toHaveBeenCalledWith(
				expect.objectContaining({ flags: [MessageFlags.IsComponentsV2] }),
			),
		);
	});

	it("refuses an update going from V2 back to V1, sending nothing", async () => {
		const { collect, store, logger } = mount([INCREMENT], { value: 0 }, [], undefined, {
			view: switchingView("v2"),
			layout: "v2",
		});
		const click = createClick("increment");

		await collect(click.interaction);

		expect(click.update).not.toHaveBeenCalled();
		expect(store.read()).toEqual({ value: 0 });
		expect(logger.error).toHaveBeenCalledWith(
			expect.objectContaining({
				err: expect.objectContaining({ name: ViewLayoutSwitchError.name }),
			}),
			"Failed to update interactive message",
		);
	});

	it("sends an update going from V1 to V2 with the V2 flag", async () => {
		const { collect } = mount([INCREMENT], { value: 0 }, [], undefined, {
			view: switchingView("v1"),
			layout: "v1",
		});
		const click = createClick("increment");

		await collect(click.interaction);

		expect(click.update).toHaveBeenCalledTimes(1);
		const sent = (click.update.mock.calls as unknown as [RenderedMessage][])[0]?.[0];
		expect(sent).toMatchObject({ content: "", embeds: [], flags: [MessageFlags.IsComponentsV2] });
		expect(sent?.components.map((component) => component.toJSON().type)).toEqual([
			ComponentType.Container,
			ComponentType.ActionRow,
			ComponentType.ActionRow,
		]);
	});

	it("retains the V1 state and layout when Discord rejects a V2 update", async () => {
		const reset = createButton<Counter>({
			id: "reset",
			label: "Reset",
			onClick: (ctx) => ctx.update({ value: 0 }),
		});
		const { collect, store } = mount([INCREMENT, reset], { value: 0 }, [], undefined, {
			view: switchingView("v1"),
			layout: "v1",
		});
		const failed = createClick("increment");
		failed.update.mockRejectedValueOnce(new Error("Update failed"));

		await collect(failed.interaction);

		expect(store.read()).toEqual({ value: 0 });
		const retry = createClick("reset");
		await collect(retry.interaction);
		expect(retry.update).toHaveBeenCalledTimes(1);
	});

	it("routes overlapping clicks against the last successful state", async () => {
		const { collect, store } = mount([INCREMENT]);
		const release = createDeferred<unknown>();
		const first = createClick("increment");
		first.update.mockReturnValueOnce(release.promise);
		const second = createClick("increment");

		const firstHandled = collect(first.interaction);
		await vi.waitFor(() => expect(first.update).toHaveBeenCalledOnce());
		const secondHandled = collect(second.interaction);
		release.resolve({ resource: { message: { attachments: new Collection() } } });
		await Promise.all([firstHandled, secondHandled]);

		expect(store.read()).toEqual({ value: 2 });
	});

	it("runs an async button handler from its snapshot through its update", async () => {
		const lookup = createDeferred<void>();
		const started = vi.fn();
		const delayed = createButton<Counter>({
			id: "delayed",
			onClick: async (ctx) => {
				started();
				await lookup.promise;
				await ctx.update({ value: ctx.state.value + 1 });
			},
		});
		const { collect, store } = mount([delayed, INCREMENT]);
		const first = collect(createClick(delayed.id).interaction);
		await vi.waitFor(() => expect(started).toHaveBeenCalledOnce());
		const second = collect(createClick(INCREMENT.id).interaction);
		lookup.resolve(undefined);
		await Promise.all([first, second]);

		expect(store.read()).toEqual({ value: 2 });
	});

	it("handles a second click while a modal handler still awaits submission", async () => {
		const prompt = createDeferred<void>();
		const opened = vi.fn(() => prompt.promise);
		const modal = createButton<Counter>({
			id: "modal",
			onClick: (ctx) => {
				releaseInteractiveMessage(ctx);
				return opened();
			},
		});
		const { collect, store } = mount([modal, INCREMENT]);

		const waiting = collect(createClick(modal.id).interaction);
		await vi.waitFor(() => expect(opened).toHaveBeenCalledOnce());
		const click = createClick(INCREMENT.id);
		const handled = collect(click.interaction);
		try {
			await vi.waitFor(() => expect(click.update).toHaveBeenCalledOnce());
			expect(store.read()).toEqual({ value: 1 });
		} finally {
			prompt.resolve(undefined);
			await Promise.all([waiting, handled]);
		}
	});

	it.each(["removed", "uploaded"] as const)(
		"uses the resulting message attachments after a file is %s",
		async (change) => {
			const removed = change === "removed";
			const file = { id: "file", name: "a.txt" } as Attachment;
			const empty = new Collection<string, Attachment>();
			const full = new Collection([[file.id, file]]);
			const before = removed ? full : empty;
			const after = removed ? empty : full;
			const view: InteractiveView<Counter> = {
				render: ({ value }) => {
					if (value === 0 && !removed) {
						return { components: [{ type: "text", content: "Waiting for a file" }] };
					}
					if (value === 1) {
						return {
							components: [{ type: "text", content: change }],
							files: removed ? [] : [{ name: file.name, bytes: new Uint8Array([1]) }],
						};
					}
					return { components: [{ type: "file", name: file.name }] };
				},
			};
			const initial = { value: 0 };
			expect(
				renderView(view.render(initial), { state: initial, attachments: [...before.values()] })
					.components,
			).toHaveLength(1);
			const { collect, end, editReply, logger, store } = mount(
				[INCREMENT],
				initial,
				[],
				undefined,
				{ view, layout: "v2", attachments: before },
			);
			const release = createDeferred<unknown>();
			const first = createClick(INCREMENT.id, OWNER_ID, before);
			first.update.mockReturnValueOnce(release.promise);
			const firstHandled = collect(first.interaction);
			await vi.waitFor(() => expect(first.update).toHaveBeenCalledOnce());
			const second = createClick(INCREMENT.id, OWNER_ID, before);
			second.update.mockResolvedValueOnce({ resource: { message: { attachments: after } } });
			const secondHandled = collect(second.interaction);
			release.resolve({ resource: { message: { attachments: after } } });
			await Promise.all([firstHandled, secondHandled]);

			if (removed) {
				expect(second.update).not.toHaveBeenCalled();
				expect(store.read()).toEqual({ value: 1 });
				expect(logger.error).toHaveBeenCalledWith(
					expect.objectContaining({
						err: expect.objectContaining({ name: MissingAttachmentError.name }),
					}),
					expect.any(String),
				);
			} else {
				expect(second.update).toHaveBeenCalledOnce();
				expect(second.update.mock.lastCall?.[0]).not.toHaveProperty("files");
				expect(store.read()).toEqual({ value: 2 });
			}
			await end();
			expect(editReply).toHaveBeenCalledOnce();
			expect(editReply.mock.lastCall?.[0]).not.toHaveProperty("files");
		},
	);

	it.each(["idle", "explicit stop"] as const)(
		"publishes the committed state once on %s after a pending update",
		async (reason) => {
			const onEnd = vi.fn(() => {
				published.push(store.read().value);
			});
			const published: number[] = [];
			const { collect, end, handle, editReply, store } = mount(
				[INCREMENT],
				{ value: 0 },
				[],
				onEnd,
			);
			const click = createClick(INCREMENT.id);
			const release = createDeferred<unknown>();
			click.update.mockReturnValueOnce(release.promise);
			const handled = collect(click.interaction);
			await vi.waitFor(() => expect(click.update).toHaveBeenCalledOnce());

			const closing = reason === "idle" ? end() : handle.stop();
			const publishedDuringEdit = [...published];
			release.resolve({ resource: { message: { attachments: new Collection() } } });
			await Promise.all([handled, closing]);
			await vi.waitFor(() => expect(onEnd).toHaveBeenCalledOnce());

			expect(published).toEqual([1]);
			expect(publishedDuringEdit).toEqual([]);
			expect(editReply).toHaveBeenCalledTimes(reason === "idle" ? 1 : 0);
		},
	);

	it("refuses V1 after a V1 → V2 update, following the layout from render to render", async () => {
		const toggle = createButton<Counter>({
			id: "toggle",
			label: "Toggle",
			onClick: (ctx) => ctx.update({ value: ctx.state.value === 0 ? 1 : 0 }),
		});
		const { collect, logger } = mount([toggle], { value: 0 }, [], undefined, {
			view: switchingView("v1"),
			layout: "v1",
		});

		await collect(createClick("toggle").interaction);
		const back = createClick("toggle");
		await collect(back.interaction);

		expect(back.update).not.toHaveBeenCalled();
		expect(logger.error).toHaveBeenCalledTimes(1);
	});

	it("stops without neutralising controls the caller already replaced", () => {
		// After a confirmed deletion the message — and its channel — are gone, so
		// the usual disabling edit would be aimed at nothing.
		const { handle, editReply, stopped } = mount([]);

		handle.stop();

		expect(stopped).toEqual(["stop"]);
		expect(editReply).not.toHaveBeenCalled();
	});

	// What a screen owes on closing — pushing its result to whatever it
	// configures — must not depend on how it closed.
	it("runs the closing work when the collector expires", async () => {
		const onEnd = vi.fn(async () => undefined);
		const { end } = mount([], { value: 0 }, [], onEnd);

		await end();

		expect(onEnd).toHaveBeenCalledTimes(1);
	});

	it("runs it on an explicit stop as well, controls or no controls", async () => {
		const onEnd = vi.fn(async () => undefined);
		const { handle, editReply } = mount([], { value: 0 }, [], onEnd);

		handle.stop();
		await vi.waitFor(() => expect(onEnd).toHaveBeenCalledTimes(1));

		expect(editReply).not.toHaveBeenCalled();
	});

	it("logs a failing closing work instead of letting it escape", async () => {
		const onEnd = vi.fn(async () => {
			throw new Error("the panel is gone");
		});
		const { end, logger } = mount([], { value: 0 }, [], onEnd);

		await expect(end()).resolves.toBeUndefined();

		expect(logger.warn).toHaveBeenCalledWith(
			{ err: expect.objectContaining({ message: "the panel is gone" }) },
			"Failed to close interactive message",
		);
	});

	it("routes a pick to the select menu carrying that custom id, values unwrapped", async () => {
		const onSelect = vi.fn();
		const { collect } = mount([], { value: 0 }, [{ id: "field", onSelect }]);

		await collect(createPick("field", ["title"]).interaction);

		expect(onSelect).toHaveBeenCalledTimes(1);
		expect(onSelect.mock.calls[0]?.[0].values).toEqual(["title"]);
		expect(onSelect.mock.calls[0]?.[0].state).toEqual({ value: 0 });
	});

	it("advances the shared state and re-renders on a pick's update", async () => {
		const selects = [
			{
				id: "field",
				onSelect: (ctx: SelectComponentContext<Counter>) =>
					ctx.update({ value: ctx.state.value + 1 }),
			},
		];
		const { collect, store } = mount([], { value: 0 }, selects);
		const pick = createPick("field", ["title"]);

		await collect(pick.interaction);

		expect(store.read()).toEqual({ value: 1 });
		expect(pick.update).toHaveBeenCalledTimes(1);
	});

	it("never hands a pick to a button sharing its custom id", async () => {
		const onClick = vi.fn();
		const { collect } = mount([createButton<Counter>({ id: "shared", onClick })], { value: 0 }, []);

		await collect(createPick("shared", ["title"]).interaction);

		expect(onClick).not.toHaveBeenCalled();
	});

	/**
	 * At `error` and with the whole error: a throw here leaves the click
	 * unanswered, so it is a defect to be found. The regression this closes: only
	 * `error.message` was logged, and the one that actually happened in
	 * production was `CombinedPropertyError`, whose message is the constant
	 * "Received one or more errors" — everything naming the culprit sat in the
	 * errors nested under it.
	 */
	it("logs a failing handler whole, instead of letting it escape the collector", async () => {
		const buttons = [
			createButton<Counter>({
				id: "boom",
				onClick: () => {
					throw new Error("handler exploded");
				},
			}),
		];
		const { collect, logger } = mount(buttons);

		await expect(collect(createClick("boom").interaction)).resolves.toBeUndefined();

		expect(logger.error).toHaveBeenCalledWith(
			{
				err: expect.objectContaining({
					message: "handler exploded",
					stack: expect.stringContaining("handler exploded"),
				}),
				customId: "boom",
			},
			"Failed to update interactive message",
		);
	});

	it("keeps what an aggregate wraps, which is the only thing naming the culprit", async () => {
		const nested = new Error("Invalid string length: expected.length <= 100");
		const aggregate = new Error("Received one or more errors");
		(aggregate as unknown as { errors: unknown[] }).errors = [["description", nested]];
		const buttons = [
			createButton<Counter>({
				id: "boom",
				onClick: () => {
					throw aggregate;
				},
			}),
		];
		const { collect, logger } = mount(buttons);

		await collect(createClick("boom").interaction);

		expect(logger.error).toHaveBeenCalledWith(
			expect.objectContaining({
				err: expect.objectContaining({
					message: "Received one or more errors",
					causes: [
						expect.objectContaining({ message: "Invalid string length: expected.length <= 100" }),
					],
				}),
			}),
			"Failed to update interactive message",
		);
	});
});
