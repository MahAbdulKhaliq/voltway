// Header chip (B40): My car (menu: open it, change it, forget it), on every page (owner,
// 2026-11-18). It follows the "voltway:mycar" event, so it updates live when a page changes it.
// The compare count is on the Compare nav link instead ("Compare (n)", Base.astro). "Pick your car" and "Change car" open the car
// picker in a dialog on the page the visitor is on (B54); the car list loads when it first opens.
// The menu also holds My car's plug switches (B55): NACS, CCS1, CHAdeMO, used by the trip
// planner. The car's own plug is on by default; the trip panel opens this menu with the
// "voltway:mycar-menu" event. The car dialog opens on "voltway:pick-car" (B58) and shows the
// same switches for the car being chosen.
// B120: "Modify car settings" (menu item, or the "voltway:mycar-settings" event from the trip
// panel) opens a dialog with the trim, wheels, heat pump and plugs; changed wheels or heat pump
// put a "*" after the car's name.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../i18n/t.ts';
import { getMyCar, setMyCar, settingsChanged, type MyCar } from '../lib/my-car.ts';
import CarPicker from './CarPicker.tsx';
import { CarSettingsPanel } from './CarSettings.tsx';
import { carChipParts, carLabel, carModel, LABEL_VERSION } from '../lib/car-label.ts';
import type { IndexEntry } from '../lib/types.ts';
import { DC_PLUGS, carMapInfo, defaultDcPlugs, type DcPlug } from '../lib/map-filter.ts';
import type { MessageKey } from '../i18n/t.ts';

export default function HeaderChips() {
  const [mine, setMine] = useState<MyCar | null>(null);
  const [open, setOpen] = useState(false);
  /** The plug switches in the menu: folded unless "Change plugs" opened the menu for them. */
  const [plugsOpen, setPlugsOpen] = useState(false);
  // B129 (owner 2026-11-20): the plugs fold keeps its state while the page is open (closing the menu
  // doesn't fold it); a new page load starts it closed.
  const [ready, setReady] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [cars, setCars] = useState<IndexEntry[] | null>(null);
  const [carsFailed, setCarsFailed] = useState(false);
  const [picking, setPicking] = useState(false);
  const settingsDialog = useRef<HTMLDialogElement>(null);
  const [setting, setSetting] = useState(false);
  // The car's own port (for the default plug switches), read from its car file when the menu opens.
  const [port, setPort] = useState<{ carId: string; port: string | null; adapter?: string | null } | null>(null);
  const focusPlugs = useRef(false);
  // The car chip shows the longest of its three names that fits (B71): model, + year, + trim.
  const carText = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState(2);
  // Start again from the longest name whenever the room may have changed; the count forces a
  // fresh measure even when fit is already 2.
  const [, setMeasure] = useState(0);
  const remeasure = () => { setFit(2); setMeasure((n) => n + 1); };
  useEffect(() => {
    window.addEventListener('resize', remeasure);
    // B152: the header persists across pages, and the room for the pill differs per page.
    document.addEventListener('astro:after-swap', remeasure);
    const frame = requestAnimationFrame(remeasure);
    document.fonts?.ready.then(remeasure);
    return () => { window.removeEventListener('resize', remeasure); document.removeEventListener('astro:after-swap', remeasure); cancelAnimationFrame(frame); };
  }, []);
  useEffect(remeasure, [mine]);
  useLayoutEffect(() => {
    const el = carText.current;
    if (el && fit > 0 && el.scrollWidth > el.clientWidth + 1) setFit(fit - 1);
  });
  // A car saved with an older label format (before B71, or before make + model labels): relabel it once.
  useEffect(() => {
    if (!mine || mine.labelV === LABEL_VERSION) return;
    let live = true;
    fetch('/data/index.json')
      .then((r) => (r.ok ? (r.json() as Promise<IndexEntry[]>) : Promise.reject(r.status)))
      .then((list) => {
        const e = list.find((c) => c.id === mine.carId);
        if (live && e && getMyCar()?.carId === mine.carId) setMyCar({ ...mine, label: carLabel(e), model: carModel(e), labelV: LABEL_VERSION });
      })
      .catch(() => {});
    return () => { live = false; };
  }, [mine]);

  useEffect(() => {
    setMine(getMyCar());
    setReady(true);
    const onMine = (e: Event) => setMine((e as CustomEvent<MyCar | null>).detail);
    // Another tab changed storage.
    const onStorage = () => setMine(getMyCar());
    window.addEventListener('voltway:mycar', onMine);
    window.addEventListener('storage', onStorage);
    // The trip panel's "Change" next to the plugs it used opens this menu at the plug switches.
    // Opened after the asking click has finished bubbling, or the click-outside listener below
    // (added as soon as the menu opens) sees that same click and closes it again.
    const onMenu = () => { focusPlugs.current = true; setPlugsOpen(true); setTimeout(() => setOpen(true), 0); };
    window.addEventListener('voltway:mycar-menu', onMenu);
    // B58: the trip form's "Choose your car", "Change car" and the map's car tile open the car dialog.
    const onPickCar = () => openPickerRef.current(document.activeElement as HTMLElement | null);
    window.addEventListener('voltway:pick-car', onPickCar);
    const onSettings = () => openSettingsRef.current(document.activeElement as HTMLElement | null);
    window.addEventListener('voltway:mycar-settings', onSettings);
    return () => {
      window.removeEventListener('voltway:mycar-settings', onSettings);
      window.removeEventListener('voltway:pick-car', onPickCar);
      window.removeEventListener('voltway:mycar-menu', onMenu);
      window.removeEventListener('voltway:mycar', onMine);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // The menu closes on Escape (focus back to the chip) and on a click outside it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); setOpen(false); button.current?.focus(); } };
    const onClick = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    const first = focusPlugs.current ? '[role=menuitemcheckbox]' : '[role=menuitem]';
    const el = root.current?.querySelector<HTMLButtonElement>(first);
    el?.focus();
    // The plug switches stay disabled until the car file arrives; the effect below retries then.
    if (document.activeElement === el) focusPlugs.current = false;
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('click', onClick); };
  }, [open]);

  useEffect(() => {
    if (!open || !mine || port?.carId === mine.carId) return;
    let live = true;
    const carId = mine.carId;
    fetch(`/data/cars/${carId}.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((file) => {
        const info = carMapInfo(file);
        if (live) setPort({ carId, port: info.port, adapter: info.adapter });
      })
      .catch(() => live && setPort({ carId, port: null }));
    return () => { live = false; };
  }, [open, mine, port]);
  const plugsOn: DcPlug[] | null = mine
    ? mine.plugs ?? (port?.carId === mine.carId ? defaultDcPlugs(port.port, port.adapter) : null)
    : null;
  // "Change plugs" asked for the switches before they were ready: focus the first one now.
  useEffect(() => {
    if (!open || !plugsOn || !focusPlugs.current) return;
    focusPlugs.current = false;
    root.current?.querySelector<HTMLElement>('[role=menuitemcheckbox]')?.focus();
  }, [open, plugsOn]);
  const togglePlug = (p: DcPlug) => {
    if (!mine || !plugsOn) return;
    const next = plugsOn.includes(p) ? plugsOn.filter((x) => x !== p) : [...plugsOn, p];
    setMyCar({ ...mine, plugs: DC_PLUGS.filter((x) => next.includes(x)) });
  };

  // The picker dialog: a modal <dialog>, so focus stays inside, Escape closes it and focus goes back.
  const openPicker = (from: HTMLElement | null) => {
    opener.current = from ?? button.current;
    setOpen(false);
    setPicking(true);
    dialog.current?.showModal();
    // The browser can keep or move the scroll on open (focus goes to the search box): start at the title.
    requestAnimationFrame(() => dialog.current && (dialog.current.scrollTop = 0));
    if (!cars) {
      setCarsFailed(false);
      fetch('/data/index.json')
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((list: IndexEntry[]) => setCars(list))
        .catch(() => setCarsFailed(true));
    }
  };
  const openPickerRef = useRef(openPicker);
  openPickerRef.current = openPicker;
  // B120: the Modify car settings dialog (a modal <dialog> like the picker).
  const openSettings = (from: HTMLElement | null) => {
    if (!getMyCar()) return;
    opener.current = from ?? button.current;
    setOpen(false);
    setSetting(true);
    settingsDialog.current?.showModal();
    requestAnimationFrame(() => settingsDialog.current && (settingsDialog.current.scrollTop = 0));
  };
  const openSettingsRef = useRef(openSettings);
  openSettingsRef.current = openSettings;
  const closeSettings = () => settingsDialog.current?.close();
  const closePicker = () => dialog.current?.close();
  useEffect(() => {
    // Focus the search box once the picker is in the dialog.
    if (picking && cars) dialog.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus();
  }, [picking, cars]);
  const onPick = (carId: string, trimId: string | null, plugs: DcPlug[] | null, extra?: Pick<MyCar, 'wheelIn' | 'heatPump'>) => {
    const e = cars?.find((c) => c.id === carId);
    // B58: the plug switches shown in the dialog are saved with the car (none changed and a new
    // car: its own plug, worked out from its file when needed).
    setMyCar({ carId, trimId, label: e ? carLabel(e) : undefined, model: e ? carModel(e) : undefined, labelV: LABEL_VERSION, ...(plugs ? { plugs } : {}), ...extra });
    closePicker();
  };

  if (!ready) return null;
  const changed = settingsChanged(mine);
  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(root.current?.querySelectorAll<HTMLElement>('[role=menuitem], [role=menuitemcheckbox]') ?? [])].filter((el) => !el.closest('.fold.shut'));
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  };

  return (
    <div className="chips">
      {mine ? (
        <div className="chip-menu" ref={root}>
          <button type="button" ref={button} className="chip" aria-haspopup="menu" aria-expanded={open} aria-label={t('mycar.chip', { car: carChipParts(mine)[2] }) + (changed ? ` (${t('mycar.changed')})` : '')} title={carChipParts(mine)[2] + (changed ? ` * ${t('mycar.changed')}` : '')} onClick={() => setOpen((o) => !o)}>
            {/* B71: no "My car:" once a car is picked; as much of the name as fits. */}
            <span className="chip-text" ref={carText}>{carChipParts(mine)[fit]}</span>{changed && <span className="car-changed" aria-hidden="true">*</span>} <span aria-hidden="true">▾</span>
          </button>
          {open && (
            <div className="chip-pop" role="menu" aria-label={t('mycar.menu')} onKeyDown={onMenuKey}>
              <button type="button" role="menuitem" onClick={() => openSettings(button.current)}>{t('mycar.settings')}</button>
              <button type="button" role="menuitem" onClick={() => openPicker(button.current)}>{t('mycar.change')}</button>
              <button type="button" role="menuitem" onClick={() => { setMyCar(null); setOpen(false); button.current?.focus(); }}>{t('mycar.forget')}</button>
              <div className="chip-plugs" role="group" aria-labelledby="mycar-plugs-label">
                {/* Owner 2026-11-20: folds to its title and the plugs that are on, like Trip settings in Settings. */}
                <button type="button" role="menuitem" className="chip-plugs-fold" aria-expanded={plugsOpen} aria-controls="mycar-plugs-list"
                  onClick={(e) => { e.stopPropagation(); setPlugsOpen((o) => !o); }}>
                  <span className="chip-plugs-fold-text">
                    <span id="mycar-plugs-label" className="chip-plugs-label">{t('mycar.plugsMenu')}</span>
                    {!plugsOpen && plugsOn && <span className="chip-plugs-sum">{plugsOn.length ? plugsOn.map((p) => t(`value.${p}` as MessageKey)).join(', ') : t('route.plugsNoneShort')}</span>}
                  </span>
                  <span className="acc-chev" aria-hidden="true" />
                </button>
                <div className={`fold${plugsOpen ? '' : ' shut'}`}><div id="mycar-plugs-list" className="chip-plugs-list">
                {DC_PLUGS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={plugsOn ? plugsOn.includes(p) : false}
                    disabled={!plugsOn}
                    className="chip-plug"
                    onClick={(e) => { e.stopPropagation(); togglePlug(p); }}
                  >
                    <span className="switch" aria-hidden="true" />
                    <span>{t(`value.${p}` as MessageKey)}</span>
                  </button>
                ))}
                </div></div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <button type="button" className="chip" aria-haspopup="dialog" onClick={(e) => openPicker(e.currentTarget)}><span className="chip-text">{t('mycar.none')}</span></button>
      )}
      <dialog
        ref={dialog}
        className="picker-dialog"
        aria-label={t('picker.title')}
        onClose={() => { setPicking(false); (opener.current?.isConnected ? opener.current : document.querySelector<HTMLElement>('.chips .chip'))?.focus(); }}
        onClick={(e) => { if (e.target === e.currentTarget) closePicker(); }}
      >
        <button type="button" className="icon-btn picker-close" aria-label={t('picker.close')} onClick={closePicker}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
        {picking && (cars
          ? <>
              <CarPicker cars={cars} level={2} onPick={onPick} onCancel={closePicker} tripTags
                savedPlugs={mine?.plugs ? { carId: mine.carId, plugs: mine.plugs } : null} saved={mine} initialCar={mine?.carId ?? null} />
            </>
          : <p className="picker-wait" role="status">{carsFailed ? t('picker.loadFailed') : t('picker.loading')}</p>)}
      </dialog>
      <dialog
        ref={settingsDialog}
        className="picker-dialog settings-dialog"
        aria-label={t('mycar.settingsTitle')}
        onClose={() => { setSetting(false); (opener.current?.isConnected ? opener.current : document.querySelector<HTMLElement>('.chips .chip'))?.focus(); }}
        onClick={(e) => { if (e.target === e.currentTarget) closeSettings(); }}
      >
        <button type="button" className="icon-btn picker-close" aria-label={t('mycar.settingsClose')} onClick={closeSettings}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
        {setting && mine && <CarSettingsPanel mine={mine} onDone={closeSettings} />}
      </dialog>
    </div>
  );
}
