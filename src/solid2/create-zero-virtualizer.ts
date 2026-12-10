import {
  createEffect,
  createMemo,
  createProjection,
  createSignal,
  onCleanup,
  untrack,
  type Accessor,
} from 'solid-js';
import {
  elementScroller,
  windowScroller,
  type Scroller,
} from '../core/scroll.ts';
import type {VirtualRow} from '../core/types.ts';
import {
  virtualizerResult,
  ZeroVirtualizer,
  type VirtualizerResult,
} from '../core/virtualizer.ts';
import type {VirtualizerBindingOptions} from '../zero-types.ts';
import {createRows} from './create-rows.ts';

/**
 * Options for {@linkcode createZeroVirtualizer}: the core options (see
 * {@linkcode VirtualizerBindingOptions}) plus the Solid-side wiring — the
 * scroll element getter and the query functions (bound via
 * `@rocicorp/zero/solid2`).
 */
export type CreateZeroVirtualizerOptions<TListContextParams, TRow, TStartRow> =
  VirtualizerBindingOptions<TListContextParams, TRow, TStartRow>;

/**
 * Result of {@linkcode createZeroVirtualizer}: the snapshot plus the current
 * scrolling element (`scrollElement`, a live getter — not a reactive
 * source), and `scrollToItem` for jumping to a row by id. See
 * {@linkcode VirtualizerResult} for field semantics.
 */
export type CreateZeroVirtualizerResult<TRow> = VirtualizerResult<TRow>;

/**
 * Solid 2 binding for the Zero virtualizer: a thin reactive shell over the
 * framework-agnostic {@linkcode ZeroVirtualizer} core (the same core the
 * React hook and the Solid 1 binding use).
 *
 * Returns an accessor of the current snapshot. The snapshot itself is
 * coarse-grained (its identity only changes when content does), but `items`
 * is a store reconciled by row key: a {@linkcode VirtualRow} keeps its
 * instance while its key stays in the list, so a plain `<For>` preserves row
 * DOM across paging — which is what scroll anchoring measures against.
 *
 * Call during component setup (uses `onCleanup`).
 */
function createZeroVirtualizerImpl<TListContextParams, TRow, TStartRow>(
  options: Accessor<
    CreateZeroVirtualizerOptions<TListContextParams, TRow, TStartRow>
  >,
  scroller: Scroller,
): Accessor<CreateZeroVirtualizerResult<TRow>> {
  // The constructor is pure (no DOM / listeners / timers), so eager
  // construction during setup is safe. Untracked: these are only the initial
  // options, and every later value reaches the core through `stagedOptions` below.
  const core = new ZeroVirtualizer<TListContextParams, TRow, TStartRow>(
    untrack(options),
    scroller,
  );

  // Bridge core-driven changes (scroll, timers, transitions) into Solid's
  // reactive graph.
  const [version, setVersion] = createSignal(0);
  const unsubscribe = core.subscribe(() => setVersion(v => v + 1));
  onCleanup(() => {
    unsubscribe();
    core.detach();
  });

  // The core is staged from the memos that read it, mirroring the React
  // wrapper's render-time setOptions/setRows. Staging is silent (it never
  // notifies), so it is safe in a computation, and doing it in the reader is
  // what guarantees the order: options, then query inputs, then rows, then the
  // snapshot.
  //
  // The core's own reads are untracked: it may look at rows, which are store
  // proxies, and the options must not be staged again because a row changed.
  const stagedOptions = createMemo(() => {
    const current = options();
    untrack(() => core.setOptions(current));
    return current;
  });

  const inputs = createMemo(() => {
    version();
    stagedOptions();
    return untrack(() => core.getQueryInputs());
  });

  const rows = createRows<TRow, TStartRow>({
    inputs,
    getPageQuery: () => stagedOptions().getPageQuery,
    getSingleQuery: () => stagedOptions().getSingleQuery,
    toStartRow: () => stagedOptions().toStartRow,
  });

  // Tracked, unlike the staging above: the snapshot is built from the rows
  // it reads, so it has to follow them.
  const snapshot = createMemo(() => {
    version();
    stagedOptions();
    core.setRows(rows());
    return core.getSnapshot();
  });

  // Post-DOM-update pass: effects run after the DOM is patched (still
  // pre-paint) — the `useLayoutEffect` slot of the React wrapper. An effect
  // does not compare what it computes, so this runs on every pass.
  createEffect(
    () => {
      snapshot();
      return stagedOptions().getScrollElement;
    },
    getScrollElement =>
      // Untracked: the core reads rows, which are store proxies, and Solid
      // reports reads in an effect callback as ones that will never update.
      untrack(() => {
        core.attach(getScrollElement());
        core.afterDOMUpdate();
      }),
  );

  // Keyed projection of the snapshot's items. The core rebuilds every
  // VirtualRow wrapper when the loaded window changes, so reference-keyed
  // rendering (`<For>`) would recreate all row DOM on each page load.
  // Reconciling into a store keyed by row key keeps each wrapper's instance
  // stable (the same approach as @tanstack/solid-virtual). A wrapper's `row`
  // follows the query's row, edits made in place included, but it is this
  // store's proxy of it and not the object `useQuery` handed out.
  const items = createProjection<VirtualRow<TRow>[]>(
    () => snapshot().items as VirtualRow<TRow>[],
    [],
    {key: 'key'},
  );

  const getScrollElement = createMemo(() => stagedOptions().getScrollElement);
  return createMemo(() =>
    virtualizerResult({...snapshot(), items}, getScrollElement(), scroller, {
      scrollToItem: core.scrollToItem,
      firstVisibleItem: core.firstVisibleItem,
      lastVisibleItem: core.lastVisibleItem,
    }),
  );
}

/**
 * Virtualized, infinitely-paginated list that scrolls inside an overflow
 * element. `getScrollElement` returns that element (which is also where the
 * rows are rendered).
 */
export function createZeroVirtualizer<TListContextParams, TRow, TStartRow>(
  options: Accessor<
    CreateZeroVirtualizerOptions<TListContextParams, TRow, TStartRow>
  >,
): Accessor<CreateZeroVirtualizerResult<TRow>> {
  return createZeroVirtualizerImpl(options, elementScroller);
}

/**
 * Like {@linkcode createZeroVirtualizer}, but the list scrolls the window
 * rather than an overflow element (`getScrollElement` returns the element the
 * rows are rendered into; the window is the scroll container).
 */
export function createZeroWindowVirtualizer<
  TListContextParams,
  TRow,
  TStartRow,
>(
  options: Accessor<
    CreateZeroVirtualizerOptions<TListContextParams, TRow, TStartRow>
  >,
): Accessor<CreateZeroVirtualizerResult<TRow>> {
  return createZeroVirtualizerImpl(options, windowScroller);
}
