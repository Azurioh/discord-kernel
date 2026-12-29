import type { Attachment } from "discord.js";
import { createKeyedQueue } from "@/concurrency/keyed-queue";
import { openToAnyone } from "@/discord/components/component-access";
import type {
	ComponentHandler,
	ComponentRuntime,
	RoutableInteraction,
} from "@/discord/components/component-router";
import {
	clampPage,
	isFirstPage,
	isLastPage,
	nextPage,
	type PageState,
	previousPage,
} from "@/discord/components/paginator/page-state";
import {
	type PaginatorLabels,
	resolveLabels,
} from "@/discord/components/paginator/paginator-buttons";
import { withNavigation } from "@/discord/components/paginator/with-navigation";
import { createButton } from "@/discord/interaction/button";
import { messageViewLayout, type RenderedMessage, renderView } from "@/discord/view/render-view";
import type { ButtonsRow, View } from "@/discord/view/view";
import { type ViewLayout, viewLayout } from "@/discord/view/view-layout";

/** Separator the {@link ComponentRouter} already matches a handler prefix on. */
const ID_SEPARATOR = ":";
/** Marks the segment holding the encoded page, so other state can be added later. */
const PAGE_SEGMENT = "page";
/** Pages are 1-based, mirroring {@link PageState}. */
const FIRST_PAGE = 1;

/**
 * A page total is whatever the source reports, which may be 0 for an emptied
 * dataset or non-finite from a miscounted query. Both would push the 1-based
 * page index out of range, so treat them as a single empty page.
 */
function normalisePageCount(pageCount: number): number {
	if (!Number.isFinite(pageCount)) {
		return FIRST_PAGE;
	}
	return Math.max(FIRST_PAGE, Math.floor(pageCount));
}

/** Message state shared by all requests currently fetching or editing it. */
interface PendingPageEdits {
	layout: ViewLayout;
	attachments: readonly Attachment[];
	requests: number;
}

/** One rendered page: what the caller's data source produces for a page index. */
export interface PersistentPage {
	/** The page, in either layout; the paginator appends its navigation row to it. */
	view: View<PageState>;
	/** Total number of pages, re-evaluated on every fetch since the data may have changed. */
	pageCount: number;
}

/**
 * Produces the page at `page` (1-based). Asynchronous and injected because a
 * persistent paginator cannot keep the dataset in memory: after a restart the
 * only surviving state is the customId, so every click re-reads the source.
 *
 * A click on a Components V2 message fetches and validates the page before
 * acknowledgment so that a V1 result can be rejected without sending anything.
 * The fetch, including any refetch after clamping, and rendering must fit
 * Discord's three-second acknowledgment window. V1 messages defer before fetching.
 */
export type PersistentPageFetcher = (page: number) => Promise<PersistentPage>;

export interface PersistentPaginatorOptions {
	/** Handler prefix; navigation buttons extend it with the target page. */
	customId: string;
	fetchPage: PersistentPageFetcher;
	labels?: Partial<PaginatorLabels>;
}

export interface PersistentPaginator {
	readonly customId: string;
	/** The first message, rendered; the caller sends it however it replies. */
	render(page?: number): Promise<RenderedMessage>;
	/** Register this on the module's `components` so clicks keep working after a restart. */
	readonly handler: ComponentHandler;
}

/** Build the customId a navigation button carries: `<prefix>:page:<n>`. */
export function encodePaginatorPage(customId: string, page: number): string {
	return [customId, PAGE_SEGMENT, String(page)].join(ID_SEPARATOR);
}

/**
 * Read the page back out of a clicked customId. Returns `null` for anything that
 * is not a well-formed page reference — a message from an older deploy may carry
 * a shape this build no longer writes, and that must not throw.
 */
export function decodePaginatorPage(customId: string, clickedId: string): number | null {
	const prefix = `${customId}${ID_SEPARATOR}${PAGE_SEGMENT}${ID_SEPARATOR}`;
	if (!clickedId.startsWith(prefix)) {
		return null;
	}
	const raw = clickedId.slice(prefix.length);
	// `Number` alone accepts "", " " and "1e3"; only plain digits are ours.
	if (!/^\d+$/.test(raw)) {
		return null;
	}
	const page = Number(raw);
	if (page < FIRST_PAGE) {
		return null;
	}
	return page;
}

/**
 * A paginator whose whole state lives in the component customId, routed by the
 * {@link ComponentRouter}. Unlike `mountPaginator` — a collector holding items
 * and page in a closure, owner-scoped and dead after an idle timeout — this one
 * has no memory: it survives restarts and never expires, at the cost of refetching
 * the page on every click. Use it for long-lived, shared messages; use the
 * collector for transient, single-user flows.
 */
export function createPersistentPaginator(
	options: PersistentPaginatorOptions,
): PersistentPaginator {
	const { customId, fetchPage } = options;
	const labels = resolveLabels(options.labels);
	const edits = createKeyedQueue();
	const pending = new Map<string, PendingPageEdits>();

	function navigation(state: PageState, count: number): ButtonsRow<PageState> | null {
		// A single page has nothing to navigate to, so it carries no navigation row at all.
		if (count <= 1) {
			return null;
		}
		// No `onClick`: behaviour is carried by the encoded customId and resolved by
		// the router, which is what lets these buttons outlive the process.
		const buttons = [
			createButton<PageState>({
				id: encodePaginatorPage(customId, previousPage(state, count).page),
				label: labels.previous,
				emoji: labels.previousEmoji,
				style: "secondary",
				disabled: (current) => isFirstPage(current),
			}),
			createButton<PageState>({
				id: encodePaginatorPage(customId, nextPage(state, count).page),
				label: labels.next,
				emoji: labels.nextEmoji,
				style: "secondary",
				disabled: (current) => isLastPage(current, count),
			}),
		];
		return { type: "buttons", buttons };
	}

	/**
	 * Fetch a page, then clamp it against the freshly returned total. The total is
	 * only known after a fetch, so an out-of-range request (a stale button, a
	 * shrunken dataset) costs one extra read rather than an empty page.
	 */
	async function loadPage(requested: number): Promise<{ view: View<PageState>; state: PageState }> {
		const asked = Math.max(requested, FIRST_PAGE);
		const fetched = await fetchPage(asked);
		// A source that reports no page (emptied dataset) or a nonsensical total
		// must not clamp the index to 0: the contract is 1-based, and refetching an
		// index the caller was never told it could receive is worse than rendering
		// the empty first page it already returned.
		const pageCount = normalisePageCount(fetched.pageCount);
		const page = clampPage(asked, pageCount);
		const resolved = page === asked ? fetched : await fetchPage(page);
		const state = { page };
		return {
			view: withNavigation(
				resolved.view,
				navigation(state, normalisePageCount(resolved.pageCount)),
			),
			state,
		};
	}

	async function handleClick(
		interaction: RoutableInteraction,
		runtime: ComponentRuntime,
	): Promise<void> {
		if (!interaction.isButton()) {
			return;
		}
		const decoded = decodePaginatorPage(customId, interaction.customId);
		if (decoded === null) {
			runtime.logger.warn(
				{ customId: interaction.customId },
				"Unreadable paginator page, falling back to the first page",
			);
		}
		const { id, flags, attachments } = interaction.message;
		const incomingLayout = messageViewLayout(flags);
		const active = pending.get(id) ?? {
			layout: incomingLayout,
			attachments: [...attachments.values()],
			requests: 0,
		};
		active.requests++;
		if (incomingLayout === "v2") {
			active.layout = "v2";
		}
		pending.set(id, active);

		try {
			if (incomingLayout === "v1") {
				await interaction.deferUpdate();
			}
			const { view, state } = await loadPage(decoded ?? FIRST_PAGE);
			await edits.run(id, async () => {
				const rendered = renderView(view, {
					state,
					previous: active.layout,
					attachments: active.attachments,
				});
				if (incomingLayout === "v2") {
					await interaction.deferUpdate();
				}
				const edited = await interaction.editReply(rendered);
				active.attachments = [...edited.attachments.values()];
				if (viewLayout(view) === "v2") {
					active.layout = "v2";
				}
			});
		} finally {
			active.requests--;
			if (active.requests === 0) {
				pending.delete(id);
			}
		}
	}

	return {
		customId,
		render: async (page = FIRST_PAGE) => {
			// A first message carries no attachment yet: every file the page states is uploaded.
			const { view, state } = await loadPage(page);
			return renderView(view, { state, attachments: [] });
		},
		handler: {
			customId,
			// Navigation only re-renders what the message already showed to
			// whoever can see the channel; it grants no access of its own.
			authorize: openToAnyone("paging a message reveals nothing its reader could not already see"),
			handle: handleClick,
		},
	};
}
