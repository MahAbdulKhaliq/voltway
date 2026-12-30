// The running road over the page while the next one is still on its way (B157). Most pages arrive
// before it is due, so it only shows on a slow connection.
import { STAY_EVENT } from './repeat-clicks-client.ts';

const SHOW_AFTER_MS = 200;

export function initPageLoading(): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pill = () => document.querySelector<HTMLElement>('#page-loading');
  const hide = () => {
    clearTimeout(timer);
    if (pill()?.matches(':popover-open')) pill()?.hidePopover();
  };
  document.addEventListener('astro:before-preparation', (e) => {
    hide();
    timer = setTimeout(() => pill()?.showPopover?.(), SHOW_AFTER_MS);
    // Another link was clicked meanwhile: that one starts its own wait.
    (e as Event & { signal: AbortSignal }).signal.addEventListener('abort', hide);
  });
  document.addEventListener('astro:before-swap', hide);
  document.addEventListener(STAY_EVENT, hide);
  // A page that failed to load is opened the ordinary way; Back can then bring this one back as it was.
  addEventListener('pageshow', hide);
}
