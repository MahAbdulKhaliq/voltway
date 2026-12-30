// The running road over the page while the next one is still on its way (B157). Most pages arrive
// before it is due, so it only shows on a slow connection.
import { STAY_EVENT } from './repeat-clicks-client.ts';

type PreparationEvent = Event & { signal: AbortSignal; loader: () => Promise<void> };

const SHOW_AFTER_MS = 300;

export function initPageLoading(): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pill = () => document.querySelector<HTMLElement>('#page-loading');
  const hide = () => {
    clearTimeout(timer);
    if (pill()?.matches(':popover-open')) pill()?.hidePopover();
  };
  document.addEventListener('astro:before-preparation', (event) => {
    const e = event as PreparationEvent;
    hide();
    timer = setTimeout(() => pill()?.showPopover?.(), SHOW_AFTER_MS);
    // Another link was clicked meanwhile: that one starts its own wait.
    e.signal.addEventListener('abort', hide);
    const load = e.loader;
    // Gone once the page is here, or couldn't be loaded, before the pan starts.
    e.loader = async () => {
      await load();
      if (!e.signal.aborted) hide();
    };
  });
  document.addEventListener(STAY_EVENT, hide);
}
