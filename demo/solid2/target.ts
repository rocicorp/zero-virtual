// What the shared Solid demo (../shared/solid) runs on here: it imports the
// virtualizer binding and Zero's Solid entry from `demo-target`, which this
// demo's Vite and TypeScript configs point at this file.
export * from '../../src/solid2/index.ts';
export {useQuery, useZero} from '@rocicorp/zero/solid2';

export const title = 'Zero Virtual Demo (Solid 2)';
