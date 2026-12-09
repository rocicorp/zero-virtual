import {
  createMemo,
  createProjection,
  createRoot,
  createSignal,
  flush,
  type Accessor,
} from 'solid-js';
import {beforeEach, describe, expect, test, vi} from 'vitest';
import type {RowsQueryInputs, RowsSnapshot} from '../core/rows.ts';
import {createRows} from './create-rows.ts';

// Fake @rocicorp/zero/solid2: record each useQuery slot's accessors and hand
// back controllable signals, so the staging logic is exercised for real.
type Slot = {
  querySignal: Accessor<unknown>;
  setData: (v: unknown) => void;
  setDetails: (v: {type: string}) => void;
};
const slots = vi.hoisted(() => [] as Slot[]);
// When set, useQuery answers from a derived store instead: `fetch` is the
// rows a query has locally, complete at once.
const derivedSlots = vi.hoisted(() => ({
  fetch: null as ((query: unknown) => unknown) | null,
  // The draft of each slot's store. Like the real binding's view, a test can
  // keep writing to one after the derivation that received it has returned.
  drafts: [] as [unknown, {type: string}][],
}));

vi.mock('@rocicorp/zero/solid2', () => ({
  useQuery: (querySignal: Accessor<unknown>) => {
    const {fetch} = derivedSlots;
    if (fetch) {
      const state = createProjection<[unknown, {type: string}]>(
        draft => {
          derivedSlots.drafts.push(draft);
          const query = querySignal();
          draft[0] = query ? fetch(query) : undefined;
          draft[1] = {type: query ? 'complete' : 'unknown'};
        },
        [undefined, {type: 'unknown'}],
      );
      return [() => state[0], () => state[1]];
    }
    const [data, setData] = createSignal<unknown>(undefined);
    const [details, setDetails] = createSignal<{type: string}>({
      type: 'unknown',
    });
    slots.push({
      querySignal,
      setData: v => setData(() => v),
      setDetails,
    });
    return [data, details];
  },
}));

beforeEach(() => {
  derivedSlots.fetch = null;
  derivedSlots.drafts.length = 0;
  slots.length = 0;
});

type Row = {id: string};
const toStartRow = (row: Row) => ({id: row.id});

function setup(
  inputs: Accessor<RowsQueryInputs<{id: string}>>,
  observe?: (rows: Accessor<RowsSnapshot<Row>>) => void,
) {
  const getPageQuery = vi.fn((opts: unknown) => ({
    query: {kind: 'page', opts} as unknown,
  }));
  const getSingleQuery = vi.fn((opts: unknown) => ({
    query: {kind: 'single', opts} as unknown,
  }));
  let rows!: ReturnType<typeof createRows<Row, {id: string}>>;
  const dispose = createRoot(d => {
    rows = createRows<Row, {id: string}>({
      inputs,
      // oxlint-disable-next-line no-explicit-any
      getPageQuery: () => getPageQuery as any,
      // oxlint-disable-next-line no-explicit-any
      getSingleQuery: () => getSingleQuery as any,
      toStartRow: () => toStartRow,
    });
    observe?.(rows);
    return d;
  });
  return {rows, getPageQuery, getSingleQuery, dispose};
}

describe('createRows (solid 2 staging over the core builders)', () => {
  test('forward anchor: main query is built (accessors invoked) and rows assemble', () => {
    const [inputs] = createSignal<RowsQueryInputs<{id: string}>>({
      pageSize: 4,
      anchor: {index: 0, kind: 'forward', startRow: undefined},
      settled: false,
      probeID: null,
    });
    const {rows, getPageQuery, dispose} = setup(inputs);

    expect(slots).toHaveLength(3);
    // Slot 1 (the single-row lookup) stays null under a forward anchor with
    // nothing being probed.
    expect(slots[0].querySignal()).toBeNull();
    // Slot 2 carries a *built* page query — i.e. the getPageQuery accessor was
    // invoked and its result invoked with staged options (not passed along as
    // a function).
    const main = slots[1].querySignal() as {kind: string; opts: unknown};
    expect(main.kind).toBe('page');
    expect(getPageQuery).toHaveBeenCalledWith({
      limit: 5, // pageSize + 1 (has-more sentinel)
      start: null,
      dir: 'forward',
      settled: false,
    });
    // Slot 3 (page-after) is permalink-only.
    expect(slots[2].querySignal()).toBeNull();

    // Feed 5 rows (pageSize + 1): window is 4 rows, more below.
    slots[1].setData([{id: 'a'}, {id: 'b'}, {id: 'c'}, {id: 'd'}, {id: 'e'}]);
    slots[1].setDetails({type: 'complete'});
    flush();
    const snap = rows();
    expect(snap.rowsLength).toBe(4);
    expect(snap.complete).toBe(true);
    expect(snap.atStart).toBe(true);
    expect(snap.atEnd).toBe(false);
    expect(snap.rowAt(1)).toEqual({id: 'b'});
    dispose();
  });

  test('permalink anchor: stages queries 2/3 on query 1 result', () => {
    const [inputs] = createSignal<RowsQueryInputs<{id: string}>>({
      pageSize: 4,
      anchor: {index: 1, kind: 'permalink', id: 'x'},
      settled: false,
      probeID: null,
    });
    const {rows, getSingleQuery, getPageQuery, dispose} = setup(inputs);

    // Stage 1 built from the single-row lookup; stages 2/3 wait on its result.
    const single = slots[0].querySignal() as {kind: string};
    expect(single.kind).toBe('single');
    expect(getSingleQuery).toHaveBeenCalledWith({id: 'x', settled: false});
    expect(slots[1].querySignal()).toBeNull();
    expect(slots[2].querySignal()).toBeNull();

    // The single row arrives → the before/after page queries appear, anchored
    // on the row's start data.
    slots[0].setData({id: 'x'});
    slots[0].setDetails({type: 'complete'});
    flush();
    expect(slots[1].querySignal()).not.toBeNull();
    expect(slots[2].querySignal()).not.toBeNull();
    expect(getPageQuery).toHaveBeenCalledWith({
      limit: 3, // halfPageSize + 1
      start: {id: 'x'},
      dir: 'backward',
      settled: false,
    });
    expect(getPageQuery).toHaveBeenCalledWith({
      limit: 2, // halfPageSize
      start: {id: 'x'},
      dir: 'forward',
      settled: false,
    });

    slots[1].setData([{id: 'w'}]);
    slots[1].setDetails({type: 'complete'});
    slots[2].setData([{id: 'y'}]);
    slots[2].setDetails({type: 'complete'});
    flush();
    const snap = rows();
    expect(snap.rowAt(1)).toEqual({id: 'x'});
    expect(snap.rowAt(0)).toEqual({id: 'w'});
    expect(snap.rowAt(2)).toEqual({id: 'y'});
    expect(snap.complete).toBe(true);
    expect(snap.firstRowIndex).toBe(0);
    dispose();
  });

  test('new inputs are never paired with the rows of the queries they replaced', () => {
    // The real useQuery holds its result in a derived store that follows the
    // query. This fake does the same, which is what the assembly relies on.
    const [inputs, setInputs] = createSignal<RowsQueryInputs<{id: string}>>({
      pageSize: 2,
      anchor: {index: 0, kind: 'forward', startRow: undefined},
      settled: false,
      probeID: null,
    });
    const pagesByDir: Record<string, Row[]> = {
      forward: [{id: 'a'}, {id: 'b'}],
      backward: [{id: 'z'}, {id: 'y'}],
    };
    derivedSlots.fetch = query =>
      pagesByDir[(query as {opts: {dir: string}}).opts.dir];

    const seen: string[] = [];
    const {dispose} = setup(inputs, rows => {
      createMemo(() => {
        const snap = rows();
        seen.push(
          `${inputs().anchor.kind} ${snap.complete} ${snap.rowAt(snap.firstRowIndex)?.id}`,
        );
      });
    });

    setInputs({
      pageSize: 2,
      anchor: {index: 10, kind: 'backward', startRow: {id: 'm'}},
      settled: false,
      probeID: null,
    });
    flush();
    dispose();

    expect(seen).toEqual(['forward true a', 'backward true y']);
  });

  test('a row the query moves in place moves in the snapshot', () => {
    const [inputs] = createSignal<RowsQueryInputs<{id: string}>>({
      pageSize: 4,
      anchor: {index: 0, kind: 'forward', startRow: undefined},
      settled: false,
      probeID: null,
    });
    derivedSlots.fetch = () => [{id: 'a'}, {id: 'b'}, {id: 'c'}];
    const {rows, dispose} = setup(inputs);
    const before = rows();
    expect([0, 1, 2].map(i => before.rowAt(i)?.id)).toEqual(['a', 'b', 'c']);

    // What Zero's view does when a row's sort key changes: it takes the row
    // out and puts it back in, so the length ends up where it started.
    const main = derivedSlots.drafts[1][0] as Row[];
    const [moved] = main.splice(0, 1);
    main.splice(2, 0, moved);
    flush();

    const after = rows();
    expect([0, 1, 2].map(i => after.rowAt(i)?.id)).toEqual(['b', 'c', 'a']);
    // The core caches what it built from a snapshot by the snapshot's
    // identity, so it has to be a new one.
    expect(after).not.toBe(before);
    dispose();
  });
});
