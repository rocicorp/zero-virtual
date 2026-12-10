import {createMemo, createSignal, For, onCleanup, Show} from 'solid-js';
import {AddControls} from './AddControls.tsx';
import styles from '../DevPanel.module.css';
import {layoutChoices} from '../layout.ts';
import type {HeightMode} from '../items.ts';

export function DevPanel(props: {
  getScrollElement: () => HTMLElement | null;
  heightMode: HeightMode;
  onHeightModeChange: (v: string) => void;
  /** The layout select's value (see `layoutValue`). */
  layout: string;
  onLayoutChange: (v: string) => void;
  sortDirection: 'asc' | 'desc';
  anchoring: string;
  onAnchoringChange: (v: string) => void;
  follow: string;
  onFollowChange: (v: string) => void;
}) {
  const [open, setOpen] = createSignal(true);
  // By value, not as `[value, label]` pairs: the choices are rebuilt on every
  // layout change, and <For> keys by identity. Fresh pairs would recreate
  // every option, and the select would fall back to its first one.
  const layoutLabels = createMemo(() => new Map(layoutChoices(props.layout)));

  return (
    <Show
      when={open()}
      fallback={
        <button class={styles.launcher} onClick={() => setOpen(true)}>
          <span class={styles.dot} />
          dev panel
          <span class={styles.launcherChevron}>^</span>
        </button>
      }
    >
      <div class={styles.panel}>
        <div class={styles.titleBar}>
          <span class={styles.dot} />
          <span class={styles.titleLabel}>Dev Panel</span>
          <div class={styles.titleSpacer} />
          <button
            class={styles.collapseButton}
            title="Collapse"
            onClick={() => setOpen(false)}
          >
            v
          </button>
        </div>

        <div class={`${styles.section} ${styles.config}`}>
          <label class={styles.fieldLabel}>
            <span class={styles.fieldName}>item sizing</span>
            <select
              class={styles.select}
              value={props.heightMode}
              onChange={e => props.onHeightModeChange(e.currentTarget.value)}
            >
              <option value="fixed">Fixed non-uniform</option>
              <option value="uniform">Fixed uniform</option>
              <option value="dynamic">Dynamic</option>
            </select>
          </label>
          <label class={styles.fieldLabel}>
            <span class={styles.fieldName}>layout</span>
            <select
              class={styles.select}
              value={props.layout}
              onChange={e => props.onLayoutChange(e.currentTarget.value)}
            >
              <For each={[...layoutLabels().keys()]}>
                {value => (
                  <option value={value}>{layoutLabels().get(value)}</option>
                )}
              </For>
            </select>
          </label>
          <AddControls sortDirection={props.sortDirection} />
        </div>

        <div class={`${styles.section} ${styles.stats}`}>
          <div class={styles.statRow}>
            <span class={styles.statName}>scrollTop</span>
            <ScrollTop getScrollElement={props.getScrollElement} />
          </div>
        </div>

        <div class={`${styles.section} ${styles.options}`}>
          <label class={styles.optionRow}>
            <span class={styles.optionName}>anchoring</span>
            <select
              class={styles.optionSelect}
              value={props.anchoring}
              onChange={e => props.onAnchoringChange(e.currentTarget.value)}
            >
              <option value="auto">auto</option>
              <option value="manual">manual</option>
              <option value="native">native</option>
            </select>
          </label>
          <label class={styles.optionRow}>
            <span class={styles.optionName}>follow</span>
            <select
              class={styles.optionSelect}
              value={props.follow}
              onChange={e => props.onFollowChange(e.currentTarget.value)}
            >
              <option value="bottom">bottom (chat)</option>
              <option value="off">none</option>
            </select>
          </label>
        </div>
      </div>
    </Show>
  );
}

/**
 * The scroll position, polled every frame. A component of its own so the
 * loop runs only while the panel is open: it is mounted with the panel and
 * `onCleanup` stops it when the panel closes.
 */
function ScrollTop(props: {getScrollElement: () => HTMLElement | null}) {
  const [scrollTop, setScrollTop] = createSignal(0);
  const tick = () => {
    const el = props.getScrollElement();
    setScrollTop(el ? Math.round(el.scrollTop) : 0);
    raf = requestAnimationFrame(tick);
  };
  let raf = requestAnimationFrame(tick);
  onCleanup(() => cancelAnimationFrame(raf));

  return <span class={styles.statValue}>{scrollTop()}</span>;
}
