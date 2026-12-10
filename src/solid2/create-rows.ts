import {useQuery} from '@rocicorp/zero/solid2';
import {createMemo, type Accessor} from 'solid-js';
import {
  assembleRows,
  buildPageQueries,
  buildSingleQuery,
  type RowsQueryInputs,
  type RowsSnapshot,
} from '../core/rows.ts';
import type {GetPageQuery, GetSingleQuery} from '../zero-types.ts';

/**
 * Binds the virtualizer's staged queries to Zero's Solid 2 bindings. All
 * windowing math lives in the framework-free core ({@linkcode assembleRows});
 * this owns only the query staging — three `useQuery` slots (queries 2 and 3
 * depend on query 1's result, which is the permalink anchor's lookup or, under
 * a page anchor, the id probe's), each fed by an accessor so Solid
 * re-subscribes reactively as the inputs change.
 */
export function createRows<TRow, TStartRow>(args: {
  inputs: Accessor<RowsQueryInputs<TStartRow>>;
  getPageQuery: Accessor<GetPageQuery<TRow, TStartRow>>;
  getSingleQuery: Accessor<GetSingleQuery<TRow>>;
  toStartRow: Accessor<(row: TRow) => TStartRow>;
}): Accessor<RowsSnapshot<TRow>> {
  // Stage 1: single-item lookup (permalink only; null keeps the slot stable).
  const q1 = createMemo(() =>
    buildSingleQuery(args.inputs(), args.getSingleQuery()),
  );
  const [singleRow, singleDetails] = useQuery(
    () => q1()?.query ?? null,
    () => q1()?.options ?? {},
  );
  const typedSingleRow = () => singleRow() as TRow | undefined;

  // Stage 2: page-before rows (permalink) OR the main page rows. Stage 3:
  // page-after rows (permalink only).
  const pages = createMemo(() =>
    buildPageQueries(
      args.inputs(),
      args.getPageQuery(),
      args.toStartRow(),
      typedSingleRow(),
    ),
  );
  const [mainRows, mainDetails] = useQuery(
    () => pages().main?.query ?? null,
    () => pages().main?.options ?? {},
  );
  const [afterRows, afterDetails] = useQuery(
    () => pages().after?.query ?? null,
    () => pages().after?.options ?? {},
  );

  // A memo is enough here, unlike in the Solid 1 binding: Zero's Solid 2
  // `useQuery` holds its result in a derived store, so reading the rows
  // brings the view up to date with the query first. The inputs are never
  // paired with the rows of the queries they replaced.
  return createMemo(() =>
    assembleRows(args.inputs(), {
      singleRow: typedSingleRow(),
      singleComplete: singleDetails().type === 'complete',
      mainRows: page(mainRows() as unknown as TRow[] | undefined),
      mainComplete: mainDetails().type === 'complete',
      afterRows: page(afterRows() as unknown as TRow[] | undefined),
      afterComplete: afterDetails().type === 'complete',
    }),
  );
}

/**
 * The rows of a page as they are now. `useQuery` returns one store array per
 * query and changes it in place; copying it reads every position, so the
 * assembly runs again when a row moves. A move leaves the length as it was,
 * and Solid 2 does not report a value that ends up unchanged. The core caches
 * by snapshot, so without a new one a moved row would stay where it was. The
 * rows themselves are not copied and stay live.
 */
function page<TRow>(rows: TRow[] | undefined): TRow[] | undefined {
  return rows && [...rows];
}
