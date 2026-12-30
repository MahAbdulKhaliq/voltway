// The base map shared by the charger map and the trip map (DESIGN-3 3.12): OpenFreeMap style per
// theme, recoloured to Voltway's Road Paint look before it draws (DESIGN-4, map-style.ts), the map credits (B30), zoom buttons, no rotation, and a style swap when the theme changes.
// A style swap drops every added source and layer, so callers add theirs back in `onStyleLoad`.

import maplibregl from 'maplibre-gl';
import { MAP } from '../config.ts';
import { t } from '../i18n/t.ts';
import { currentTheme, type Theme } from '../scripts/theme-client.ts';
import { reducedMotion } from './motion.ts';
import { DARK_SHIELD, MAP_PALETTE, roadPaintStyle, shieldImage } from './map-style.ts';

export const styleFor = (theme: Theme): string => (theme === 'dark' ? MAP.darkStyleUrl : MAP.styleUrl);

export interface BaseMapOptions {
  container: HTMLElement;
  center?: [number, number];
  zoom?: number;
  /** Fit to these bounds instead of center/zoom: [west, south, east, north]. */
  bounds?: [number, number, number, number];
  /** Called after every style load (first load and each theme swap) to add sources and layers. */
  onStyleLoad: (map: maplibregl.Map) => void;
}

export interface BaseMap {
  map: maplibregl.Map;
  /** Asks for the style again after it failed to load. */
  retry: () => void;
  /** Removes the theme listeners and the map. */
  dispose: () => void;
}

/** B89 round 4 (owner): the ⓘ keeps its look and the credits unroll from it. MapLibre swaps the
 *  pill between its small and full size at once; the full pill is drawn straight away and a
 *  rounded clip opens from the ⓘ corner (bottom right) to the whole pill, so the text never
 *  reflows. Closing runs the clip back to the ⓘ before the pill is made small (MapLibre's own
 *  click is held until then). Instant with Animations off. */
const CREDITS_MS = 380, CREDITS_EASE = 'cubic-bezier(0.33, 1, 0.68, 1)'; // ease-out cubic: the fold back in
// Opening: an even unroll outward (an ease-out front-loads it, so the text pops in at once).
const CREDITS_OPEN_MS = 460, CREDITS_OPEN_EASE = 'cubic-bezier(0.45, 0, 0.25, 1)';
function animateCredits(pill: HTMLElement) {
  const SHOW = 'maplibregl-compact-show';
  let small: DOMRect | null = null;
  let closing = false;
  const clip = (big: DOMRect, s: DOMRect) => `inset(${Math.max(0, big.height - s.height)}px 0px 0px ${Math.max(0, big.width - s.width)}px round 13px)`;
  pill.addEventListener('click', (e) => {
    if (!(e.target as HTMLElement).closest('.maplibregl-ctrl-attrib-button')) return;
    if (reducedMotion() || typeof pill.animate !== 'function') return;
    if (!pill.classList.contains(SHOW)) { small = pill.getBoundingClientRect(); return; }
    // Closing: hold MapLibre's toggle (and the native <details> one) until the clip has run.
    e.stopPropagation();
    e.preventDefault();
    if (closing) return;
    closing = true;
    const big = pill.getBoundingClientRect();
    const btn = pill.querySelector<HTMLElement>('.maplibregl-ctrl-attrib-button')!.getBoundingClientRect();
    const to = new DOMRect(0, 0, big.right - btn.left + 1, big.bottom - btn.top + 1);
    pill.animate([{ clipPath: 'inset(0px 0px 0px 0px round 13px)' }, { clipPath: clip(big, to) }], { duration: CREDITS_MS - 60, easing: CREDITS_EASE })
      .finished.then(() => {
        // What MapLibre's own toggle does to close.
        pill.setAttribute('open', '');
        pill.classList.remove(SHOW);
      }).catch(() => {}).finally(() => { closing = false; });
  }, true);
  new MutationObserver(() => {
    const from = small;
    small = null;
    if (!from || !pill.classList.contains(SHOW)) return;
    const big = pill.getBoundingClientRect();
    pill.animate([{ clipPath: clip(big, from) }, { clipPath: 'inset(0px 0px 0px 0px round 13px)' }], { duration: CREDITS_OPEN_MS, easing: CREDITS_OPEN_EASE });
  }).observe(pill, { attributes: true, attributeFilter: ['class'] });
}

/** A theme change: how long the map's fade takes, and the longest it waits for the new map to be drawn. */
const MAP_FADE_MS = 350, MAP_COVER_MAX_MS = 2500;
/** Redrawing the map blocks the page for a moment: it waits until the theme's circle (B153) has mostly opened. */
const MAP_START_MS = 300;

export function createBaseMap({ container, center, zoom, bounds, onStyleLoad }: BaseMapOptions): BaseMap {
  let theme = currentTheme();
  const map = new maplibregl.Map({
    container,
    // Starts as bare land in the theme colour; the real style follows once it is fetched and recoloured.
    style: { version: 8, sources: {}, layers: [{ id: 'land', type: 'background', paint: { 'background-color': MAP_PALETTE[theme].land } }] },
    ...(bounds ? { bounds, fitBoundsOptions: { padding: 40 } } : { center: center ?? MAP.defaultView.center, zoom: zoom ?? MAP.defaultView.zoom }),
    // B30: the charger data credit (DOE/NLR, NRCan) sits on the map itself, linking to About.
    // B59, B62: the credits fold into MapLibre's compact ⓘ button, which opens them.
    attributionControl: {
      compact: true,
      customAttribution: [`<a href="/about">${t('map.creditsAbout')}</a>`, MAP.attribution, `<a href="/about#data">${t('map.chargerCredit')}</a>`],
    },
    dragRotate: false,
    pitchWithRotate: false,
  });
  // The hosted style is fetched, recoloured, then committed: the map never shows the stock colours.
  let disposed = false;
  const applyStyle = (commit: (style: maplibregl.StyleSpecification | string) => void) => {
    const wanted = theme;
    const current = () => !disposed && wanted === theme;
    fetch(styleFor(wanted))
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((style) => { if (current()) commit(roadPaintStyle(style, wanted)); })
      // If the style can't be fetched here, let the map try the address itself and report its own error.
      .catch(() => { if (current()) commit(styleFor(wanted)); });
  };
  const retry = () => applyStyle((style) => map.setStyle(style, { diff: false }));
  retry();
  map.touchZoomRotate.disableRotation();
  // The compact credits start folded (MapLibre opens them until the first drag).
  map.once('load', () => {
    const el = map.getContainer().querySelector('.maplibregl-ctrl-attrib.maplibregl-compact');
    el?.classList.remove('maplibregl-compact-show');
    el?.removeAttribute('open');
    if (el instanceof HTMLElement) animateCredits(el);
  });
  // Zoom buttons sit bottom right, above the credits: the top right belongs to the navigation pill (DESIGN-4 4.6); the map key and Locate me sit with them (B54).
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
  map.on('style.load', () => onStyleLoad(map));
  // The dark style names a few POI icons its sprite lacks; draw them blank instead of warning.
  map.on('styleimagemissing', (e) => {
    if (e.id === DARK_SHIELD && !map.hasImage(e.id)) { const sh = shieldImage(); map.addImage(e.id, sh.image, sh.options); return; }
    if (!map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
  });

  // B156: a new theme's map fades in once it is drawn. Until then a still copy of the old one covers it,
  // so the rest of the page never waits for the map and no half-drawn map shows.
  let cover: HTMLCanvasElement | null = null;
  let stopWaiting = () => {};
  const coverMap = () => {
    const live = map.getCanvas();
    const copy = document.createElement('canvas');
    copy.width = live.width;
    copy.height = live.height;
    copy.className = 'map-cover';
    copy.style.width = live.style.width;
    copy.style.height = live.style.height;
    const ctx = copy.getContext('2d');
    ctx?.drawImage(live, 0, 0);
    // The theme changed again before the last fade ended: copy what is on screen, both layers.
    if (ctx && cover) {
      ctx.globalAlpha = Number(getComputedStyle(cover).opacity);
      ctx.drawImage(cover, 0, 0, copy.width, copy.height);
    }
    cover?.remove();
    cover = copy;
    live.after(copy);
  };
  const fadeCover = () => {
    stopWaiting();
    const old = cover;
    if (!old) return;
    const remove = () => { old.remove(); if (cover === old) cover = null; };
    if (reducedMotion()) return remove();
    old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MAP_FADE_MS, easing: 'ease-in-out', fill: 'forwards' }).finished.then(remove, remove);
  };
  const fadeWhenDrawn = () => {
    // "render" comes first, before the labels have faded in; "idle" covers a map whose last frame was
    // drawn just before it counted as loaded.
    const drawn = () => { if (map.loaded()) fadeCover(); };
    const watch = () => { map.on('render', drawn); map.on('idle', drawn); };
    map.once('style.load', watch);
    // The copy can't follow the map, so it also goes when the map moves or loads slowly.
    map.once('movestart', fadeCover);
    const timer = setTimeout(fadeCover, MAP_COVER_MAX_MS);
    stopWaiting = () => {
      map.off('style.load', watch);
      map.off('render', drawn);
      map.off('idle', drawn);
      map.off('movestart', fadeCover);
      clearTimeout(timer);
      stopWaiting = () => {};
    };
  };

  const onTheme = () => {
    const next = currentTheme();
    if (next === theme) return;
    theme = next;
    stopWaiting(); // an earlier change, not drawn yet: its colours never show
    const started = performance.now();
    const wait = () => ('themeReveal' in document.documentElement.dataset ? Math.max(0, MAP_START_MS - (performance.now() - started)) : 0);
    applyStyle((style) => setTimeout(() => {
      if (disposed || next !== theme) return;
      // The drawn pixels can be read only while the map is rendering.
      map.once('render', () => {
        if (disposed || next !== theme) return;
        stopWaiting();
        if (!container.closest('[inert]')) coverMap(); // not while parked behind another page (B152)
        fadeWhenDrawn();
        map.setStyle(style, { diff: false });
      });
      map.triggerRepaint();
    }, wait()));
  };
  window.addEventListener('voltway:theme', onTheme);
  const mq = matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', onTheme);

  return {
    map,
    retry,
    dispose: () => {
      disposed = true;
      stopWaiting();
      window.removeEventListener('voltway:theme', onTheme);
      mq.removeEventListener('change', onTheme);
      map.remove();
    },
  };
}
