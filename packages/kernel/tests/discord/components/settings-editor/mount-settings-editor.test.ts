import { Collection, ComponentType, EmbedBuilder } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { fixedClock } from "@/clock";
import * as interactiveMount from "@/discord/components/interactive-message/mount-interactive-message-with-update";
import { mountSettingsEditor } from "@/discord/components/settings-editor/mount-settings-editor";
import {
	editorComponentIds,
	type SettingsEditorCardChrome,
	type SettingsEditorEmbedsChrome,
} from "@/discord/components/settings-editor/settings-editor.view";
import { fieldButtonId } from "@/discord/components/settings-editor/settings-editor-card.view";
import { textFieldValue } from "@/discord/components/settings-editor/settings-editor-field-values";
import type { SettingsEditorField } from "@/discord/components/settings-editor/settings-editor-fields";
import type { RenderedMessage } from "@/discord/view/render-view";
import { ViewLimitError } from "@/discord/view/view-errors";
import { MAX_V2_TEXT_CHARACTERS } from "@/discord/view/view-limits";
import { ValidationError } from "@/errors/business-error";
import type { Locale } from "@/i18n/locale";
import type { Translator } from "@/i18n/translator";
import type { Logger } from "@/logger";
import { createDeferred } from "../../../support/deferred";
import { createFakeLogger } from "../../../support/fake-logger";

const OWNER = "admin-1";
const IDS = editorComponentIds("mount-test");
const LOCALE: Locale = "en";
const CLOCK = fixedClock(new Date("2026-02-03T10:00:00.000Z"));

/** Echoes the key, so an assertion names the string the screen asked for. */
const translator = { translate: (_locale: Locale, key: string) => key } as unknown as Translator;

interface Subject {
	readonly name: string;
}

type Field = "name" | "details";

const FIELDS = [
	{
		key: "name",
		labelKey: "field.label",
		hintKey: "field.hint",
		kind: "text",
		style: "short",
		maxLength: 100,
	},
] as const satisfies readonly SettingsEditorField<Field>[];

const GROUP_FIELDS: readonly SettingsEditorField<Field>[] = [
	{ key: "details", labelKey: "group.label", hintKey: "group.hint", kind: "group", fields: FIELDS },
];

function noAttachments(): Collection<string, { name: string }> {
	return new Collection();
}

/** A click on one of the editor's own buttons, by custom id. */
function createClick(customId: string) {
	const update = vi.fn(async () => ({ resource: { message: { attachments: new Collection() } } }));
	return {
		update,
		interaction: {
			customId,
			user: { id: OWNER },
			update,
			isButton: () => true,
			isAnySelectMenu: () => false,
			message: { attachments: noAttachments() },
		},
	};
}

interface MountOptions {
	readonly onWritten: () => Promise<void>;
	readonly logger: Logger;
	readonly chrome?: SettingsEditorCardChrome<Subject, never>;
	readonly group?: boolean;
	readonly beforeSave?: () => Promise<void>;
	readonly preview?: SettingsEditorEmbedsChrome<Subject, never>["preview"];
}

/**
 * Mount a one-field editor and expose its collector and store.
 */
async function mountTestEditor(options: MountOptions) {
	const response = {
		attachments: noAttachments(),
		createMessageComponentCollector: vi.fn(() => ({
			on: (event: string, handler: (arg: unknown) => unknown) => {
				handlers.set(event, handler);
			},
			off: (event: string) => {
				handlers.delete(event);
			},
			stop: () => {
				void handlers.get("end")?.(undefined);
			},
		})),
	};
	const handlers = new Map<string, (arg: unknown) => unknown>();
	const editReply = vi.fn(async (_payload: RenderedMessage) => response);
	const fetchReply = vi.fn(async () => response);
	const interaction = {
		user: { id: OWNER },
		client: { user: { displayAvatarURL: () => "https://cdn.example.test/bot.png" } },
		editReply,
		fetchReply,
	} as unknown as Parameters<typeof mountSettingsEditor>[0];

	const embeds: SettingsEditorEmbedsChrome<Subject, never> = {
		titleKey: "screen.title",
		selectPlaceholderKey: "screen.placeholder",
		// Rendered unconditionally, so the reset button — the shortest path to
		// `applyChange` — is always on screen to click.
		hasOverrides: () => true,
		preview: options.preview ?? ((state) => new EmbedBuilder().setDescription(state.subject.name)),
		filesOf: () => [],
	};

	const saveName = async ({
		subject,
		value,
	}: {
		subject: Subject;
		value: string | null | undefined;
	}) => {
		await options.beforeSave?.();
		return { subject: { name: `${subject.name}/${value}` }, assets: [] };
	};
	const screen = await mountSettingsEditor<Subject, never, Field>(interaction, {
		ids: IDS,
		fields: options.group ? GROUP_FIELDS : FIELDS,
		initial: { subject: { name: "before" }, assets: [] },
		currentValue: () => textFieldValue(null),
		save: (subject, _key, submission) => saveName({ subject, value: submission.value }),
		saveGroup: (subject, _key, submissions) =>
			saveName({ subject, value: submissions.name?.value }),
		reset: async () => ({ subject: { name: "after" }, assets: [] }),
		chrome: options.chrome ?? embeds,
		onWritten: options.onWritten,
		translator,
		locale: LOCALE,
		clock: CLOCK,
		logger: options.logger,
	});

	return {
		screen,
		editReply,
		fetchReply,
		end: () => handlers.get("end")?.(undefined),
		collect: (clicked: unknown) => handlers.get("collect")?.(clicked),
	};
}

/** Arm and confirm the reset — the write `applyChange` folds `onWritten` around. */
async function resetThroughConfirmation(collect: (clicked: unknown) => unknown): Promise<void> {
	await collect(createClick(IDS.reset).interaction);
	await collect(createClick(IDS.resetConfirm).interaction);
}

function fieldSelection(awaitModalSubmit: () => Promise<unknown>, field: Field = "name") {
	return {
		customId: IDS.field,
		user: { id: OWNER },
		values: [field],
		isButton: () => false,
		isAnySelectMenu: () => true,
		showModal: vi.fn(async () => undefined),
		awaitModalSubmit,
	};
}

function modalSubmission(value: string, fieldId = "value") {
	const { update } = createClick(IDS.field);
	return {
		isFromMessage: () => true,
		isModalSubmit: () => true,
		fields: { fields: new Map([[fieldId, {}]]), getTextInputValue: () => value },
		message: { attachments: noAttachments() },
		deferUpdate: vi.fn(async () => undefined),
		update,
	};
}

describe.each(["field", "group"] as const)("%s modal saves after closing", (kind) => {
	it.each(["modal", "save"] as const)(
		"acknowledges after stopping during the %s",
		async (stopDuring) => {
			const pendingSubmit = createDeferred<ReturnType<typeof modalSubmission>>();
			const pendingSave = createDeferred<void>();
			const awaitModalSubmit = vi.fn(() => pendingSubmit.promise);
			const beforeSave = vi.fn(() => pendingSave.promise);
			const onWritten = vi.fn(async () => undefined);
			const onEnd = vi.fn();
			const preview = vi.fn(() => new EmbedBuilder().setDescription("preview"));
			const mount = interactiveMount.mountInteractiveMessageWithUpdate;
			const mountSpy = vi.spyOn(interactiveMount, "mountInteractiveMessageWithUpdate");
			mountSpy.mockImplementationOnce((interaction, options) =>
				mount(interaction, { ...options, onEnd }),
			);
			const { screen, collect, editReply, fetchReply } = await mountTestEditor({
				onWritten,
				logger: createFakeLogger(),
				group: kind === "group",
				beforeSave,
				preview,
			}).finally(() => mountSpy.mockRestore());
			const response = modalSubmission("written", kind === "field" ? "value" : "name");
			const saving = collect(
				fieldSelection(awaitModalSubmit, kind === "field" ? "name" : "details"),
			);

			try {
				await vi.waitFor(() => expect(awaitModalSubmit).toHaveBeenCalledOnce());
				if (stopDuring === "save") {
					pendingSubmit.resolve(response);
					await vi.waitFor(() => expect(beforeSave).toHaveBeenCalledOnce());
				}
				screen.stop();
				expect(onEnd).toHaveBeenCalledOnce();
				expect(response.deferUpdate).not.toHaveBeenCalled();
			} finally {
				pendingSubmit.resolve(response);
				pendingSave.resolve(undefined);
				await saving;
			}

			expect(beforeSave).toHaveBeenCalledOnce();
			expect(onWritten).toHaveBeenCalledOnce();
			expect(screen.store.read().subject.name).toBe("before/written");
			expect(response.deferUpdate).toHaveBeenCalledOnce();
			expect(response.update).not.toHaveBeenCalled();
			expect(editReply).toHaveBeenCalledOnce();
			expect(fetchReply).not.toHaveBeenCalled();
			expect(preview).toHaveBeenCalledOnce();
			expect(onEnd).toHaveBeenCalledOnce();
		},
	);
});

it("handles a reset while a field modal is open and saves against the reset subject", async () => {
	const { screen, collect } = await mountTestEditor({
		onWritten: async () => undefined,
		logger: createFakeLogger(),
	});
	const submission = createDeferred<unknown>();
	const awaitModalSubmit = vi.fn(() => submission.promise);
	const pendingModal = collect(fieldSelection(awaitModalSubmit));
	await vi.waitFor(() => expect(awaitModalSubmit).toHaveBeenCalledOnce());
	const reset = resetThroughConfirmation(collect);
	try {
		await vi.waitFor(() => expect(screen.store.read().subject.name).toBe("after"));
	} finally {
		submission.resolve(modalSubmission("submitted"));
		await Promise.all([reset, pendingModal]);
	}
	expect(screen.store.read().subject.name).toBe("after/submitted");
});

it("uses the last saved subject even when Discord rejected its modal response", async () => {
	const onWritten = vi.fn(async () => undefined);
	const { screen, collect } = await mountTestEditor({ onWritten, logger: createFakeLogger() });
	const first = modalSubmission("first");
	first.update.mockRejectedValueOnce(new ValidationError("Discord refused the response"));
	const second = modalSubmission("second");

	await collect(fieldSelection(async () => first));
	await collect(fieldSelection(async () => second));

	expect(onWritten).toHaveBeenCalledTimes(2);
	expect(second.update).toHaveBeenCalledOnce();
	expect(screen.store.read().subject.name).toBe("before/first/second");
});

it.each(["rendering", "delivery"] as const)(
	"disables the last displayed settings card when the next screen fails during %s",
	async (failure) => {
		const onWritten = vi.fn(async () => undefined);
		const logger = createFakeLogger();
		const { screen, collect, end, editReply } = await mountTestEditor({
			onWritten,
			logger,
			chrome: {
				layout: "card",
				titleKey: "screen.title",
				preview: ({ subject }) => [
					{
						type: "text",
						content:
							failure === "rendering" && subject.name === "before/saved"
								? "x".repeat(MAX_V2_TEXT_CHARACTERS + 1)
								: subject.name,
					},
				],
				filesOf: () => [],
			},
		});
		const submission = modalSubmission("saved");
		submission.update.mockRejectedValueOnce(new ValidationError("Discord refused the response"));
		const field = fieldButtonId(IDS, "name");

		await collect({
			...createClick(field).interaction,
			showModal: vi.fn(async () => undefined),
			awaitModalSubmit: async () => submission,
		});
		expect(onWritten).toHaveBeenCalledOnce();
		expect(screen.store.read().subject.name).toBe("before/saved");
		expect(submission.update).toHaveBeenCalledTimes(failure === "delivery" ? 1 : 0);
		expect(logger.error).toHaveBeenCalledWith(
			expect.objectContaining({
				err: expect.objectContaining(
					failure === "rendering"
						? { name: ViewLimitError.name }
						: { message: "Discord refused the response" },
				),
			}),
			"Failed to update interactive message",
		);

		await end();

		expect(editReply).toHaveBeenCalledTimes(2);
		const ended = editReply.mock.lastCall?.[0];
		const blocks = ended?.components.flatMap((component) => {
			const json = component.toJSON();
			return json.type === ComponentType.Container ? json.components : [];
		});
		expect(blocks).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ type: ComponentType.TextDisplay, content: "before" }),
				expect.objectContaining({
					type: ComponentType.Section,
					accessory: expect.objectContaining({ custom_id: field, disabled: true }),
				}),
			]),
		);
		expect(ended).not.toHaveProperty("files");
		expect(ended).not.toHaveProperty("attachments");
	},
);

describe("mountSettingsEditor: onWritten's failure after a successful write", () => {
	/**
	 * The write already landed by the time `onWritten` runs — see
	 * `applyChange`'s own doc. A `BusinessError` out of the hook is not a
	 * refusal to write, and must not be folded into one: the administrator
	 * would then be told their change was rejected when it was not, the worst
	 * of both outcomes.
	 */
	it("still confirms the write, carrying the new subject, when onWritten throws", async () => {
		const logger = createFakeLogger();
		const onWritten = vi.fn(async () => {
			throw new ValidationError("refresh failed");
		});
		const { screen, collect } = await mountTestEditor({ onWritten, logger });

		await resetThroughConfirmation(collect);

		const state = screen.store.read();
		expect(onWritten).toHaveBeenCalledTimes(1);
		expect(state.subject).toEqual({ name: "after" });
		expect(state.notice).toEqual({ text: expect.any(String), tone: "confirmation" });
	});

	/** Logged rather than shown or re-thrown — an incident to trace, not a message to hand back. */
	it("logs onWritten's failure instead of showing or re-throwing it", async () => {
		const logger = createFakeLogger();
		const failure = new ValidationError("refresh failed");
		const onWritten = vi.fn(async () => {
			throw failure;
		});
		const { collect } = await mountTestEditor({ onWritten, logger });

		await expect(resetThroughConfirmation(collect)).resolves.toBeUndefined();

		expect(logger.error).toHaveBeenCalledTimes(1);
		expect(logger.error).toHaveBeenCalledWith(
			expect.objectContaining({ err: expect.anything() }),
			expect.stringContaining("onWritten"),
		);
	});

	it("carries the new subject and a confirmation notice when onWritten succeeds", async () => {
		const logger = createFakeLogger();
		const onWritten = vi.fn(async () => undefined);
		const { screen, collect } = await mountTestEditor({ onWritten, logger });

		await resetThroughConfirmation(collect);

		const state = screen.store.read();
		expect(state.subject).toEqual({ name: "after" });
		expect(state.notice?.tone).toBe("confirmation");
		expect(logger.error).not.toHaveBeenCalled();
	});
});

describe("mountSettingsEditor: a card layout's per-entry button icon", () => {
	type IconField = "withIcon" | "withoutIcon";
	interface IconSubject {
		readonly name: string;
	}

	const ICON_FIELDS: readonly SettingsEditorField<IconField>[] = [
		{
			key: "withIcon",
			labelKey: "field.withIcon.label",
			hintKey: "field.withIcon.hint",
			kind: "text",
			style: "short",
			maxLength: 10,
			icon: "🎯",
		},
		{
			key: "withoutIcon",
			labelKey: "field.withoutIcon.label",
			hintKey: "field.withoutIcon.hint",
			kind: "text",
			style: "short",
			maxLength: 10,
		},
	];

	interface SectionJson {
		readonly type: number;
		readonly accessory?: {
			readonly custom_id?: string;
			readonly emoji?: { readonly name?: string };
		};
	}

	/** Mount a minimal card-layout screen and hand back the first render's own container. */
	async function mountIconScreen() {
		const response = {
			attachments: noAttachments(),
			createMessageComponentCollector: vi.fn(() => ({
				on: () => undefined,
				off: () => undefined,
				stop: () => undefined,
			})),
		};
		const editReply = vi.fn(
			async (payload: { components: { toJSON(): { components: SectionJson[] } }[] }) => {
				void payload;
				return response;
			},
		);
		const interaction = {
			user: { id: OWNER },
			client: { user: { displayAvatarURL: () => "https://cdn.example.test/bot.png" } },
			editReply,
		} as unknown as Parameters<typeof mountSettingsEditor>[0];

		const chrome: SettingsEditorCardChrome<IconSubject, never> = {
			layout: "card",
			titleKey: "screen.title",
			preview: () => [],
			filesOf: () => [],
		};

		await mountSettingsEditor<IconSubject, never, IconField>(interaction, {
			ids: editorComponentIds("icon-test"),
			fields: ICON_FIELDS,
			initial: { subject: { name: "x" }, assets: [] },
			currentValue: () => textFieldValue(null),
			save: async (subject) => ({ subject, assets: [] }),
			reset: async (subject) => ({ subject, assets: [] }),
			chrome,
			translator,
			locale: LOCALE,
			clock: CLOCK,
			logger: createFakeLogger(),
		});

		const payload = editReply.mock.calls[0]?.[0];
		const [container] = payload?.components ?? [];
		if (container === undefined) {
			throw new Error("Rendered message carries no card container.");
		}
		return container
			.toJSON()
			.components.filter((block): block is SectionJson => block.type === ComponentType.Section);
	}

	/**
	 * An entry declaring its own `icon` carries it on the button the card
	 * layout builds for it; an entry declaring none keeps the generic pencil —
	 * exactly what every entry wore before `icon` existed.
	 */
	it("wears the declared icon, and falls back to the generic pencil when none is declared", async () => {
		const [withIcon, withoutIcon] = await mountIconScreen();

		expect(withIcon?.accessory?.emoji?.name).toBe("🎯");
		expect(withoutIcon?.accessory?.emoji?.name).toBe("✏️");
	});
});

describe("mountSettingsEditor: a card layout's displayValue hook", () => {
	/** Every text the payload renders, serialised, so an assertion can look for one value. */
	function renderedText(payload: unknown): string {
		const { components } = payload as { components: { toJSON(): unknown }[] };
		return JSON.stringify(components.map((component) => component.toJSON()));
	}

	it("shows the current value on the card and refreshes it after a write", async () => {
		const handlers = new Map<string, (arg: unknown) => unknown>();
		const response = {
			attachments: noAttachments(),
			createMessageComponentCollector: vi.fn(() => ({
				on: (event: string, handler: (arg: unknown) => unknown) => {
					handlers.set(event, handler);
				},
				off: () => undefined,
				stop: () => undefined,
			})),
		};
		const editReply = vi.fn(async (payload: unknown) => {
			void payload;
			return response;
		});
		const interaction = {
			user: { id: OWNER },
			client: { user: { displayAvatarURL: () => "https://cdn.example.test/bot.png" } },
			editReply,
		} as unknown as Parameters<typeof mountSettingsEditor>[0];
		const chrome: SettingsEditorCardChrome<Subject, never> = {
			layout: "card",
			titleKey: "screen.title",
			hasOverrides: () => true,
			preview: () => [],
			filesOf: () => [],
		};

		await mountSettingsEditor<Subject, never, Field>(interaction, {
			ids: IDS,
			fields: FIELDS,
			initial: { subject: { name: "value-before" }, assets: [] },
			currentValue: () => textFieldValue(null),
			displayValue: (subject) => subject.name,
			save: async (subject) => ({ subject, assets: [] }),
			reset: async () => ({ subject: { name: "value-after" }, assets: [] }),
			chrome,
			// Keeps the params, so the value the "Current" line carries shows.
			translator: {
				translate: (_locale: Locale, key: string, params?: Record<string, string>) =>
					`${key}${JSON.stringify(params ?? {})}`,
			} as unknown as Translator,
			locale: LOCALE,
			clock: CLOCK,
			logger: createFakeLogger(),
		});
		expect(renderedText(editReply.mock.calls[0]?.[0])).toContain("value-before");

		const collect = (clicked: unknown) => handlers.get("collect")?.(clicked);
		await collect(createClick(IDS.reset).interaction);
		const confirm = createClick(IDS.resetConfirm);
		await collect(confirm.interaction);

		const updated = renderedText((confirm.update.mock.calls as unknown[][])[0]?.[0]);
		expect(updated).toContain("value-after");
		expect(updated).not.toContain("value-before");
	});
});
