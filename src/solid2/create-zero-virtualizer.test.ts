import {
  createRoot,
  createSignal,
  createStore,
  flush,
  type Accessor,
} from 'solid-js';
import {beforeEach, describe, expect, test, vi} from 'vitest';
import type {RowsQueryInputs, RowsSnapshot} from '../core/rows.ts';
import {
  createZeroVirtualizer,
  type CreateZeroVirtualizerOptions,
} from './create-zero-virtualizer.ts';
import {makeRows} from '../core/scroll-harness.ts';

// Mock the query-staging layer (the solid twin of the React test mocking
// use-rows.ts): the wrapper's reactive wiring runs for real against a
// controllable rows accessor.
const rowsMock = vi.hoisted(() => ({
  accessor: null as Accessor<RowsSnapshot<unknown>> | null,
  capturedInputs: null as Accessor<RowsQueryInputs<unknown>> | null,
}));

vi.mock('./create-rows.ts', () => ({
  createRows: (args: {inputs: Accessor<RowsQueryInputs<unknown>>}) => {
    rowsMock.capturedInputs = args.inputs;
    return () => rowsMock.accessor!();
  },
}));

const EST = 48;

// Signals may not be written from inside an owner, so only the setup runs in
// the root.
function root<T>(fn: () => T): [T, () => void] {
  return createRoot(dispose => [fn(), dispose]);
}

function makeOptions(
  el: HTMLElement,
): CreateZeroVirtualizerOptions<unknown, unknown, unknown> {
  return {
    estimateSize: () => EST,
    getRowKey: row => (row as {id: string}).id,
    listContextParams: {},
    getScrollElement: () => el,
    // Never reached — createRows is mocked.
    getPageQuery: () => ({query: null as never}),
    getSingleQuery: () => ({query: null as never}),
    toStartRow: row => row,
  };
}

beforeEach(() => {
  rowsMock.accessor = null;
  rowsMock.capturedInputs = null;
});

describe('createZeroVirtualizer (solid 2 wrapper wiring)', () => {
  test('renders a snapshot and reacts to row updates', () => {
    const el = document.createElement('div');
    const rowsData = [{id: 'a'}, {id: 'b'}, {id: 'c'}];
    const [rows, setRows] = createSignal(
      makeRows({
        rowsLength: 3,
        complete: true,
        rowsEmpty: false,
        atStart: true,
        atEnd: true,
        firstRowIndex: 0,
        rowAt: i => rowsData[i],
      }),
    );
    rowsMock.accessor = rows;

    const [snap, dispose] = root(() =>
      createZeroVirtualizer(() => makeOptions(el)),
    );

    expect(snap().items.map(it => it.key)).toEqual(['a', 'b', 'c']);
    expect(snap().total).toBe(3); // atStart && atEnd → exact
    expect(snap().spaceBefore).toBe(0);
    expect(snap().spaceAfter).toBe(0);

    // New rows flow through the reactive graph into a fresh snapshot.
    const more = [...rowsData, {id: 'd'}];
    setRows(
      makeRows({
        rowsLength: 4,
        complete: true,
        rowsEmpty: false,
        atStart: true,
        atEnd: false,
        firstRowIndex: 0,
        rowAt: i => more[i],
      }),
    );
    flush();
    expect(snap().items).toHaveLength(4);
    expect(snap().total).toBeUndefined(); // end no longer reached
    // The estimate is a high-water mark of the discovered extent — it never
    // projects past the loaded rows, so the bottom padding stays collapsed.
    expect(snap().spaceAfter).toBe(0);
    dispose();
  });

  test('items keep their instance per row key across row updates', () => {
    const el = document.createElement('div');
    const rowsData = [{id: 'a'}, {id: 'b'}, {id: 'c'}];
    const [rows, setRows] = createSignal(
      makeRows({
        rowsLength: 3,
        complete: true,
        rowsEmpty: false,
        atStart: true,
        atEnd: true,
        firstRowIndex: 0,
        rowAt: i => rowsData[i],
      }),
    );
    rowsMock.accessor = rows;

    const [snap, dispose] = root(() =>
      createZeroVirtualizer(() => makeOptions(el)),
    );
    const first = snap().items[0];
    expect(first.key).toBe('a');

    // A new rows snapshot makes the core rebuild every VirtualRow wrapper,
    // but the keyed store projection must keep the instance for 'a' — this
    // is what lets a plain <For> preserve row DOM across paging.
    const more = [...rowsData, {id: 'd'}];
    setRows(
      makeRows({
        rowsLength: 4,
        complete: true,
        rowsEmpty: false,
        atStart: true,
        atEnd: false,
        firstRowIndex: 0,
        rowAt: i => more[i],
      }),
    );
    flush();
    expect(snap().items).toHaveLength(4);
    expect(snap().items[0]).toBe(first);
    dispose();
  });

  test('items follow rows that the query edits in place', () => {
    // Zero's useQuery returns rows as store proxies and changes them in
    // place, without a new rows snapshot.
    const el = document.createElement('div');
    const [rowsData, setRowsData] = createStore([
      {id: 'a', title: 'one'},
      {id: 'b', title: 'two'},
    ]);
    const [rows] = createSignal(
      makeRows({
        rowsLength: 2,
        complete: true,
        rowsEmpty: false,
        atStart: true,
        atEnd: true,
        firstRowIndex: 0,
        rowAt: i => rowsData[i],
      }),
    );
    rowsMock.accessor = rows;

    const listContextParams = {};
    const [snap, dispose] = root(() =>
      createZeroVirtualizer(() => ({...makeOptions(el), listContextParams})),
    );
    const first = snap().items[0];

    setRowsData(draft => {
      draft[0].title = 'changed';
    });
    flush();
    expect(snap().items[0]).toBe(first);
    expect((first.row as {title: string}).title).toBe('changed');
    dispose();
  });

  test('a row that changes column keeps its instance and reports the new lane', () => {
    const el = document.createElement('div');
    const rowsData = [{id: 'a'}, {id: 'b'}, {id: 'c'}];
    const [rows] = createSignal(
      makeRows({
        rowsLength: 3,
        complete: true,
        rowsEmpty: false,
        atStart: true,
        atEnd: true,
        firstRowIndex: 0,
        rowAt: i => rowsData[i],
      }),
    );
    rowsMock.accessor = rows;

    const [lanes, setLanes] = createSignal(1);
    const [snap, dispose] = root(() =>
      createZeroVirtualizer(() => ({
        ...makeOptions(el),
        lanes: lanes(),
      })),
    );
    const second = snap().items[1];
    expect(snap().items.map(it => it.lane)).toEqual([0, 0, 0]);

    // A layout change re-places the rows; the keyed store updates `lane` in
    // place, so a plain <For> keeps each row's DOM while it moves.
    setLanes(2);
    flush();
    expect(snap().items.map(it => it.lane)).toEqual([0, 1, 0]);
    expect(snap().items[1]).toBe(second);
    dispose();
  });

  test('feeds live query inputs to the rows layer', () => {
    const el = document.createElement('div');
    const [rows] = createSignal(makeRows({}));
    rowsMock.accessor = rows;

    const [, dispose] = root(() =>
      createZeroVirtualizer(() => makeOptions(el)),
    );
    const inputs = rowsMock.capturedInputs!;
    expect(inputs().anchor).toEqual({
      index: 0,
      kind: 'forward',
      startRow: undefined,
    });
    expect(inputs().pageSize).toBeGreaterThanOrEqual(50);
    expect(inputs().settled).toBe(false);
    dispose();
  });

  test('result exposes the scrolling element', () => {
    const el = document.createElement('div');
    const rowsData = [{id: 'a'}];
    const [rows, setRows] = createSignal(makeRows({}));
    rowsMock.accessor = rows;

    const getScrollElement = () => el;
    const [snap, dispose] = root(() =>
      createZeroVirtualizer(() => ({
        ...makeOptions(el),
        getScrollElement,
      })),
    );

    expect(snap().scrollElement).toBe(el);

    // And still after a content change.
    setRows(
      makeRows({
        rowsLength: 1,
        complete: true,
        rowsEmpty: false,
        atStart: true,
        atEnd: true,
        firstRowIndex: 0,
        rowAt: i => rowsData[i],
      }),
    );
    flush();
    expect(snap().items).toHaveLength(1);
    expect(snap().scrollElement).toBe(el);
    dispose();
  });

  test('permalink option shapes the initial query inputs', () => {
    const el = document.createElement('div');
    const [rows] = createSignal(makeRows({}));
    rowsMock.accessor = rows;

    const [, dispose] = root(() =>
      createZeroVirtualizer(() => ({
        ...makeOptions(el),
        permalinkID: 'row-42',
      })),
    );
    expect(rowsMock.capturedInputs!().anchor).toEqual({
      index: 1,
      kind: 'permalink',
      id: 'row-42',
    });
    dispose();
  });
});
