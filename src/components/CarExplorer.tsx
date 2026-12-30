// The Charging tab (database-ui.md §2, §5; decision B11): Make → Model → Year → Variant → Trim
// dropdowns, then key figures, the curve viewer, specs, trims and sources for that car,
// all on one screen. The URL follows the choice (/charging?car=…) so it can be shared.

import { useEffect, useMemo, useState } from 'react';
import { t, type MessageKey } from '../i18n/t.ts';
import { displayMinutes } from '../lib/charging.ts';
import { getItem, setItem, KEYS } from '../lib/storage.ts';
import { formatNumber, kmTo, type DistanceUnit } from '../lib/units.ts';
import type { CarDetail, Field, IndexEntry, Source, SourcedValue } from '../lib/types.ts';
import { applyWheelEffect, wheelSizeOptions, ratedOnItsOwn, ratedWheelFor, standardWheel, type WheelEffect } from '../lib/wheel-effect.ts';
import { display } from '../lib/format.ts';
import { temperatureEffect, cToF, fToC, MILD_C, MIN_C, MAX_C, SPARSE_BELOW_C, TEMPERATURE_SOURCE_IDS, type TempUnit } from '../lib/temperature-effect.ts';
import { levelTwoTime } from '../lib/l2-time.ts';
import CurveViewer from './CurveViewer.tsx';
import { carMapInfo, linkPlugs } from '../lib/map-filter.ts';
import { GROUPS } from '../lib/spec-groups.ts';
import { carLabel, carModel, LABEL_VERSION } from '../lib/car-label.ts';
import { addToCompare, getCompare, removeFromCompare, getMyCar, setMyCar, type AddResult, type MyCar } from '../lib/my-car.ts';
import { setTempUnit, TEMP_UNIT_EVENT } from '../lib/temp-unit.ts';
import { Badge, Value, sourceNumber } from './react/Badge.tsx';
import { Accordion } from './react/Accordion.tsx';
import VariantName from './VariantName.tsx';
import { splitVariantName } from '../lib/variant-name.ts';
import { linkWindowFrom } from '../lib/trip-link.ts';
import { replaceUrl } from '../lib/soft-nav.ts';

interface Props { index: IndexEntry[]; wheelEffect: WheelEffect | null; temperature?: { sources: Source[] } | null }

const uniq = <T,>(xs: T[]) => [...new Set(xs)];
const byName = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

/** Trim names repeat the variant ("eDrive40 Gran Coupe (18″ Wheels)"); the dropdown shows only what differs. */
export function trimLabel(trim: string, variant: string): string {
  if (trim === variant) return trim;
  const rest = trim.startsWith(variant) ? trim.slice(variant.length).trim().replace(/^\((.*)\)$/, '$1') : '';
  return rest || trim;
}

export default function CarExplorer({ index, wheelEffect, temperature = null }: Props) {
  const cars = index; // B98: every car, whatever its markets
  const [carId, setCarId] = useState<string | null>(null);
  const [trimId, setTrimId] = useState<string | null>(null);
  const [car, setCar] = useState<CarDetail | null>(null);
  const [error, setError] = useState(false);
  const [unit, setUnit] = useState<DistanceUnit>('km');
  const [wheelIn, setWheelIn] = useState<number | null>(null); // null = the trim's rated wheels
  // Outside temperature (B116): kept in °C; the field's text is in the shown unit, so typing "-" works.
  const [tempUnit, setTempUnitState] = useState<TempUnit>('C');
  const [tempText, setTempText] = useState(String(MILD_C));
  const [pickerOpen, setPickerOpen] = useState(false); // B18: closed once a car is chosen
  const [linkMissing, setLinkMissing] = useState(false); // a ?car= link that matches no car
  const [myCar, setMyCarState] = useState<MyCar | null>(null);
  const [compare, setCompareList] = useState<string[]>([]);
  const [compareNote, setCompareNote] = useState<AddResult | null>(null);
  // B31: "How fast would my car charge here?" links carry the station's top DC kW (?kw=) for this car only.
  const [linkKw, setLinkKw] = useState<{ carId: string; kw: number } | null>(null);
  const [linkWindow, setLinkWindow] = useState<{ carId: string; start: number; end: number } | null>(null);
  // Heat pump checkbox (B116, owner 2026-11-20): only for trims where it's optional; unticked = the safe case.
  const [hpFitted, setHpFitted] = useState(false);
  // B120: showing My car, Wheels and Heat pump start from its saved settings; any other car from the defaults.
  useEffect(() => {
    const first = car?.trims[0]?.id ?? null;
    const mine = myCar && car && myCar.carId === car.id && carId === car.id && (car.trims.length < 2 || (myCar.trimId ?? first) === (trimId ?? first)) ? myCar : null;
    setWheelIn(mine?.wheelIn ?? null);
    setHpFitted(Boolean(mine?.heatPump));
  }, [carId, trimId, car, myCar?.carId, myCar?.trimId, myCar?.wheelIn, myCar?.heatPump]); // eslint-disable-line react-hooks/exhaustive-deps
  // °C/°F (B116) is remembered; with no saved choice it follows the distance unit (miles → °F),
  // also when km/mi is switched later (design §1).
  useEffect(() => {
    const saved = getItem(KEYS.tempUnit);
    const u: TempUnit = saved === 'C' || saved === 'F' ? saved : getItem(KEYS.units) === 'mi' ? 'F' : 'C';
    setTempUnitState(u);
    if (u === 'F') setTempText(String(Math.round(cToF(MILD_C))));
    const onUnits = (e: Event) => {
      const s = getItem(KEYS.tempUnit);
      if (s === 'C' || s === 'F') return;
      const next: TempUnit = (e as CustomEvent<DistanceUnit>).detail === 'mi' ? 'F' : 'C';
      setTempUnitState((prev) => {
        if (prev !== next) setTempText((txt) => {
          const n = txt.trim() === '' ? Number.NaN : Number(txt);
          if (!Number.isFinite(n)) return txt;
          return String(Math.round(next === 'F' ? cToF(n) : fToC(n)));
        });
        return next;
      });
    };
    window.addEventListener('voltway:units', onUnits);
    // B123: °C | °F changed in Settings (or here): convert the typed temperature.
    const onTemp = (e: Event) => {
      const next = (e as CustomEvent<TempUnit>).detail;
      setTempUnitState((prev) => {
        if (prev !== next) setTempText((txt) => {
          const n = txt.trim() === '' ? Number.NaN : Number(txt);
          return Number.isFinite(n) ? String(Math.round(next === 'F' ? cToF(n) : fToC(n))) : txt;
        });
        return next;
      });
    };
    window.addEventListener(TEMP_UNIT_EVENT, onTemp);
    return () => { window.removeEventListener('voltway:units', onUnits); window.removeEventListener(TEMP_UNIT_EVENT, onTemp); };
  }, []);

  // First car: the link (?car=), else My car, else the first car in the list (B58: no first-load
  // picker; cars are chosen in the header's car dialog). An empty ?car= counts as no link (TD-P4).
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const linked = params.get('car') || null;
    const mine = getMyCar();
    const known = (id: string | null | undefined) => Boolean(id && cars.some((c) => c.id === id));
    setMyCarState(mine);
    setCompareList(getCompare());
    setLinkMissing(known(linked) ? false : Boolean(linked));
    if (known(linked)) {
      setCarId(linked);
      setTrimId(params.get('trim'));
      const kw = Number(params.get('kw'));
      if (params.has('kw') && Number.isFinite(kw) && kw >= 1 && kw <= 1000) setLinkKw({ carId: linked!, kw: Math.round(kw) });
      // A trip stop's window (3.12): ?from=<arrival %>&to=<charge-to %>.
      const win = linkWindowFrom(params);
      if (win) setLinkWindow({ carId: linked!, ...win });
    } else if (known(mine?.carId)) {
      setCarId(mine!.carId);
      setTrimId(mine!.trimId);
    } else {
      setCarId(cars[0]?.id ?? null);
      setTrimId(null);
    }
    setUnit(getItem(KEYS.units) === 'mi' ? 'mi' : 'km');
    const onUnits = (e: Event) => setUnit((e as CustomEvent<DistanceUnit>).detail);
    const onMine = (e: Event) => {
      const mine = (e as CustomEvent<MyCar | null>).detail;
      setMyCarState(mine);
      // "Forget my car" (QP5, B58): back to the first car in the list.
      if (mine === null) {
        setCarId(cars[0]?.id ?? null);
        setTrimId(null);
        replaceUrl('/charging');
      } else if (known(mine.carId)) {
        // Picked in the header's car dialog (B54): show that car here too.
        setCarId(mine.carId);
        setTrimId(mine.trimId);
      }
    };
    const onCompare = (e: Event) => setCompareList((e as CustomEvent<string[]>).detail);
    window.addEventListener('voltway:units', onUnits);
    window.addEventListener('voltway:mycar', onMine);
    window.addEventListener('voltway:compare', onCompare);
    return () => {
      window.removeEventListener('voltway:units', onUnits);
      window.removeEventListener('voltway:mycar', onMine);
      window.removeEventListener('voltway:compare', onCompare);
    };
  }, [cars]);

  // Load the chosen car; keep the URL and "last car" in step.
  useEffect(() => {
    if (!carId) return;
    let alive = true;
    setError(false);
    fetch(`/data/cars/${carId}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((c: CarDetail) => {
        if (!alive) return;
        setCar(c);
        setTrimId((tr) => (c.trims.some((x) => x.id === tr) ? tr : c.trims[0]?.id ?? null));
      })
      .catch(() => alive && setError(true));
    return () => { alive = false; };
  }, [carId]);

  useEffect(() => {
    if (!carId) return;
    // Built by hand so the car id keeps readable slashes (/charging?car=make/model/year/variant).
    const trimPart = trimId && car && car.trims.length > 1 ? `&trim=${encodeURIComponent(trimId)}` : '';
    replaceUrl(`/charging?car=${carId.split('/').map(encodeURIComponent).join('/')}${trimPart}`);
  }, [carId, trimId, car]);

  // Dropdown options, each level narrowed by the one above.
  const current = cars.find((c) => c.id === carId);
  const makes = uniq(cars.map((c) => c.make)).sort(byName);
  const models = current ? uniq(cars.filter((c) => c.make === current.make).map((c) => c.model)).sort(byName) : [];
  const years = current ? uniq(cars.filter((c) => c.make === current.make && c.model === current.model).map((c) => c.year)).sort((a, b) => b - a) : [];
  const variants = current ? cars.filter((c) => c.make === current.make && c.model === current.model && c.year === current.year).sort((a, b) => byName(a.name, b.name)) : [];

  const pick = (make: string, model?: string, year?: number) => {
    const pool = cars.filter((c) => c.make === make && (!model || c.model === model) && (!year || c.year === year));
    const sorted = [...pool].sort((a, b) => byName(a.model, b.model) || b.year - a.year || byName(a.name, b.name));
    if (sorted[0]) { setCarId(sorted[0].id); setTrimId(null); setLinkMissing(false); }
  };

  const loading = !car || car.id !== carId;
  const trim = car?.trims.find((x) => x.id === trimId) ?? car?.trims[0];
  const f = car?.fields ?? {};
  const label = (k: string) => t(`field.${k}` as MessageKey);
  const usable = f.capacity_usable_kwh ?? null;
  const battery = usable ?? f.capacity_gross_kwh ?? null;
  const ac: Field = trim?.ac_max_kw ?? f.ac_max_kw ?? null;
  // B104: the Level 2 time follows the picked trim's onboard charger (the car's time is rated with the first trim's).
  const refAc = (car?.trims[0]?.ac_max_kw ?? f.ac_max_kw)?.value.value as number | undefined;
  const trimAc = ac?.value.value as number | undefined;
  const carL2 = f.recharge_time_240v_h ?? null;
  const l2: Field = levelTwoTime(carL2, trim?.recharge_time_240v_h ?? null, refAc, trimAc,
    t('l2.basis', { trim: formatNumber(trimAc ?? 0, 1), ref: formatNumber(refAc ?? 0, 1), hours: formatNumber((carL2?.value.value as number) ?? 0, 1) }));
  // Figures rated for this trim when it has its own rating, else the variant's.
  const rated: Record<string, Field> = {
    range_km: trim?.range_km ?? f.range_km ?? null,
    consumption_combined_wh_per_km: trim?.consumption_combined_wh_per_km ?? f.consumption_combined_wh_per_km ?? null,
    consumption_city_wh_per_km: trim?.consumption_city_wh_per_km ?? f.consumption_city_wh_per_km ?? null,
    consumption_highway_wh_per_km: trim?.consumption_highway_wh_per_km ?? f.consumption_highway_wh_per_km ?? null,
  };
  // Wheel size (B13): the wheels the shown rating belongs to are the baseline (the trim's own when it
  // is rated on its own, else the variant's); the trim's wheels or a picked size give a rough estimate.
  const baseWheel = trim?.wheels.find((w) => w.is_standard) ?? trim?.wheels[0];
  const baseIn = car && trim ? ratedWheelFor(car.trims, trim) : null;
  const chosenIn = wheelIn ?? baseWheel?.diameter_in ?? baseIn;
  const adjusting = Boolean(wheelEffect && baseIn !== null && chosenIn !== null && chosenIn !== baseIn);
  const factor = adjusting ? applyWheelEffect(baseIn!, chosenIn!, wheelEffect!, {}).factor : 1;
  const pct = (x: number) => formatNumber(x * 100, 1);
  const basis = wheelEffect
    ? t('wheel.basis', { size: chosenIn ?? '', base: baseIn ?? '', pct: pct(wheelEffect.pct_per_inch), low: pct(wheelEffect.low), high: pct(wheelEffect.high), pairs: wheelEffect.pairs })
    : '';
  // B91: when a trim is rated at the picked wheel size too (NRCan wheel-split rows merged into one
  // trim), that official figure is shown instead of an estimate.
  const wheelRated = adjusting ? trim?.wheels.find((w) => w.diameter_in === chosenIn && w.rated_range_km) : undefined;
  const official: Record<string, SourcedValue | undefined> = {
    range_km: wheelRated?.rated_range_km,
    consumption_combined_wh_per_km: wheelRated?.rated_consumption_wh_per_km,
  };
  // Outside temperature (B116): scales consumption by 1 / (share of mild-weather range kept).
  const parsedTemp = tempText.trim() === '' ? Number.NaN : Number(tempText);
  const tempC = Number.isFinite(parsedTemp) ? (tempUnit === 'F' ? fToC(parsedTemp) : parsedTemp) : MILD_C;
  const heatPump = trim?.heat_pump ? String(trim.heat_pump.value.value) : null;
  const chemistry = f.chemistry ? String(f.chemistry.value.value) : null;
  const temp = temperatureEffect(tempC, heatPump, chemistry, { heatPumpFitted: hpFitted });
  const tempAdjusting = Boolean(temperature) && Math.abs(temp.factor - 1) > 1e-9;
  const showTemp = (c: number) => `${formatNumber(Math.round(tempUnit === 'F' ? cToF(c) : c))} ${t(`temp.unit.${tempUnit}` as MessageKey)}`;
  const signedPct = (share: number) => { const n = Math.round((share - 1) * 100); return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0'; };
  const usedC = Math.min(MAX_C, Math.max(MIN_C, tempC));
  const tempBasis = tempAdjusting
    ? t('temp.basis', { temp: showTemp(usedC), pct: Math.round(temp.retained * 100), best: Math.round(temp.band.best * 100), worst: Math.round(temp.band.worst * 100), heating: t(`temp.heating.${temp.curve}` as MessageKey) }) + (temp.lfpPenalty > 0 ? ` ${t('temp.lfpBasis', { pts: Math.round(temp.lfpPenalty * 100) })}` : '')
      + (temp.sparse ? ` ${t('temp.sparse', { temp: showTemp(SPARSE_BELOW_C) })}` : '')
    : '';
  const estimate = (k: string): Field => {
    const o = official[k];
    const base: Field = o ? { value: o, others: [], conflict: false } : rated[k];
    const wheelOn = adjusting && !o;
    if (!base || typeof base.value.value !== 'number' || (!wheelOn && !tempAdjusting)) return base;
    const total = (wheelOn ? factor : 1) * (tempAdjusting ? temp.factor : 1);
    const v = k === 'range_km' ? base.value.value / total : base.value.value * total;
    const notes = [wheelOn ? basis : '', tempBasis].filter(Boolean).join(' ');
    const source = tempAdjusting ? TEMPERATURE_SOURCE_IDS[0] : wheelEffect!.source_ids[0] ?? base.value.source_id;
    return {
      value: { value: Math.round(v * 10) / 10, unit: base.value.unit, kind: 'estimated', source_id: source, notes },
      others: [base.value, ...base.others],
      conflict: false,
    };
  };
  // An estimate (wheels or temperature) rather than an official figure: shown with "~" and "Rated: …".
  const isEstimate = (k: string) => (adjusting && !official[k]) || (tempAdjusting && Boolean(rated[k] || official[k]));
  const shown: Record<string, Field> = Object.fromEntries(Object.keys(rated).map((k) => [k, estimate(k)]));
  const range = shown.range_km;
  const ratedLine = (k: string) => {
    const ref = official[k] ?? rated[k]?.value;
    return isEstimate(k) && ref ? <span className="rated">{t('tile.rated', { value: display(ref, unit).text })}</span> : null;
  };
  const factorySizes = new Set((car?.trims ?? []).flatMap((x) => x.wheels.map((w) => w.diameter_in)));
  const officialTrim = adjusting ? car?.trims.find((x) => x.id !== trim?.id && x.wheels.some((w) => w.diameter_in === chosenIn) && (x.range_km || x.consumption_combined_wh_per_km)) : undefined;
  const sizes = baseIn !== null ? wheelSizeOptions([...factorySizes], baseIn) : []; // B93
  const defaultCurve = car?.curves.find((c) => c.is_display_default);
  // B24: when the 10–80 % window reaches past the measured points, the tiles' figures are estimated.
  const extended = Boolean(car?.derived.extrapolated) && defaultCurve?.kind !== 'estimated';
  const extendedNote = extended && defaultCurve
    ? t('tile.extendedNote', { from: formatNumber(defaultCurve.points[0].soc_percent), to: formatNumber(defaultCurve.points.at(-1)!.soc_percent) })
    : '';
  const curveField: Field = defaultCurve
    ? { value: { value: 0, kind: extended ? 'estimated' : defaultCurve.kind, source_id: defaultCurve.source_id, notes: extended ? extendedNote : defaultCurve.basis ?? defaultCurve.notes }, others: [], conflict: false }
    : null;
  // Wheel size (B13), shown with the curve controls since it changes range and km added (B20).
  const wheelControl = (
    <label className="wheel-pick">
      <span>{t('wheel.label')}</span>
      {baseIn !== null && wheelEffect ? (
        <>
          <select value={chosenIn ?? ''} onChange={(e) => setWheelIn(Number(e.target.value))}>
            {sizes.map((n) => (
              <option key={n} value={n}>
                {n === baseIn ? t('wheel.rated', { size: n }) : factorySizes.has(n) ? t('wheel.factory', { size: n }) : t('wheel.option', { size: n })}
              </option>
            ))}
          </select>
          {adjusting
            ? <span className="control-note est-change">{t('wheel.change', { pct: (factor >= 1 ? '+' : '') + pct(factor - 1) })}</span>
            : baseWheel?.tire_size && <span className="control-note">{t('wheel.tire', { tire: baseWheel.tire_size })}</span>}
          {officialTrim && (
            <button type="button" className="control-note linkish" onClick={() => setTrimId(officialTrim.id)}>{t('wheel.useOfficial', { trim: trimLabel(officialTrim.name, car?.name ?? '') })}</button>
          )}
        </>
      ) : (
        <span className="unknown" title={t('wheel.unknownHelp')}>{t('badge.unknown')}</span>
      )}
    </label>
  );
  // Outside temperature (B116), with a °C/°F switch like km/mi; fills the cells under Range basis / Wheels.
  const switchTempUnit = (u: TempUnit) => {
    if (u === tempUnit) return;
    setTempUnit(u); // B123: site-wide; the listener below converts the field
  };
  const tempControl = temperature ? (
    <div className="temp-pick">
      <label>
        <span>{t('temp.label')}</span>
        <span className="temp-input">
          <input
            type="number" inputMode="numeric" step={1}
            min={Math.round(tempUnit === 'F' ? cToF(MIN_C) : MIN_C)} max={Math.round(tempUnit === 'F' ? cToF(MAX_C) : MAX_C)}
            value={tempText} aria-label={t('temp.inputLabel', { unit: t(`temp.unit.${tempUnit}` as MessageKey) })}
            onChange={(e) => setTempText(e.target.value)}
          />
          <span className="temp-unit" aria-hidden="true">{t(`temp.unit.${tempUnit}` as MessageKey)}</span>
        </span>
      </label>
      <div className="seg-field">
        <span id="temp-units" className="seg-label">{t('temp.units')}</span>
        <div className="seg" role="group" aria-labelledby="temp-units">
          {(['C', 'F'] as const).map((u) => (
            <button key={u} type="button" aria-pressed={tempUnit === u} onClick={() => switchTempUnit(u)}>{t(`temp.unit.${u}` as MessageKey)}</button>
          ))}
        </div>
      </div>
      {temp.heatPumpOptional && (
        <label className="temp-hp" title={t('temp.heatPumpHelp')}>
          <input type="checkbox" checked={hpFitted} onChange={(e) => setHpFitted(e.target.checked)} aria-describedby="temp-hp-help" />
          <span>{t('temp.heatPump')}</span>
          <span id="temp-hp-help" className="sr-only">{t('temp.heatPumpHelp')}</span>
        </label>
      )}
      <p className="temp-notes" aria-live="polite">
        <span className="control-note est-change">{tempAdjusting ? t('temp.change', { pct: signedPct(temp.retained), best: signedPct(temp.band.best), worst: signedPct(temp.band.worst) }) : t('temp.mild')}</span>
        {tempAdjusting && temp.withHeatPump !== null && <span className="control-note">{t('temp.withHeatPump', { pct: signedPct(temp.withHeatPump), best: signedPct(temp.withHeatPumpBand!.best), worst: signedPct(temp.withHeatPumpBand!.worst) })}</span>}
        {tempAdjusting && temp.heatPumpUnknown && tempC < MILD_C && <span className="control-note">{t('temp.heatPumpUnknown')}</span>}
        {temp.clamped && <span className="control-note">{t('temp.clamped', { value: showTemp(usedC) })}</span>}
        {temp.lfpNote && <span className="control-note">{t('temp.lfpNote')}</span>}
        {tempAdjusting && temp.curve === 'heat_pump' && (() => {
          // How much range the heat pump keeps over none here (owner 2026-11-20); none in the heat or the deepest cold.
          const pts = Math.round(temp.heatPumpSaving * 100);
          const standard = heatPump === 'standard';
          return <span className="control-note">{pts > 0
            ? t(standard ? 'temp.hasHeatPump' : 'temp.fittedHeatPump', { pct: pts })
            : t(standard ? 'temp.hasHeatPumpNone' : 'temp.fittedHeatPumpNone')}</span>;
        })()}
        {tempAdjusting && tempC < MILD_C && heatPump === 'none' && <span className="control-note">{t('temp.noHeatPump')}</span>}
      </p>
    </div>
  ) : null;
  // Trims table (4.3): a trim with no rating of its own but other wheels than the variant's rating
  // gets the wheel estimate instead of "Same as variant".
  const variantWheel = car ? standardWheel(car.trims[0]) : null;
  const trimRange = (x: NonNullable<typeof trim>): { field: Field; approx: boolean } | null => {
    if (x.range_km) return { field: x.range_km, approx: false };
    const own = standardWheel(x);
    const r = f.range_km;
    if (ratedOnItsOwn(x) || !wheelEffect || own === null || variantWheel === null || own === variantWheel || !r || typeof r.value.value !== 'number') return null;
    const est = applyWheelEffect(variantWheel, own, wheelEffect, { rangeKm: r.value.value });
    const notes = t('wheel.basis', { size: own, base: variantWheel, pct: pct(wheelEffect.pct_per_inch), low: pct(wheelEffect.low), high: pct(wheelEffect.high), pairs: wheelEffect.pairs });
    return {
      field: { value: { value: Math.round(est.rangeKm! * 10) / 10, unit: r.value.unit, kind: 'estimated', source_id: wheelEffect.source_ids[0] ?? r.value.source_id, notes }, others: [r.value, ...r.others], conflict: false },
      approx: true,
    };
  };
  const d = car?.derived;
  // Added per 10 min (QA 9.1): uses the shown trim's consumption (with any wheel or temperature
  // estimate) on the viewer's default basis: combined, else highway (B117).
  const per10Key = shown.consumption_combined_wh_per_km ? 'consumption_combined_wh_per_km' : 'consumption_highway_wh_per_km';
  const hwWh = shown[per10Key]?.value.value as number | undefined;
  const per10Estimated = isEstimate(per10Key);
  const mathsKwh = battery?.value.value as number | undefined;
  const per10 = d && d.minutes_10_80 && hwWh && mathsKwh ? ((mathsKwh * 0.7 * 1000) / hwWh / d.minutes_10_80) * 10 : null;
  const distance = (km: number) => t(unit === 'km' ? 'fmt.km' : 'fmt.mi', { value: formatNumber(kmTo(km, unit)) });
  const sources = [...(car?.sources ?? []), ...(tempAdjusting ? (temperature?.sources ?? []).filter((s) => !car?.sources.some((c) => c.id === s.id)) : [])];
  // Closed "Car figures" section still shows the headline numbers.
  const detailsPreview = [battery, range, f.dc_max_kw ?? null]
    .filter((x): x is NonNullable<Field> => Boolean(x))
    .map((x) => display(x.value, unit).text)
    .join(' · ');

  // The My car label leaves out the regulator's code (4.16, carLabel).
  const labelFor = (id: string) => {
    const e = cars.find((c) => c.id === id);
    return e ? carLabel(e) : id;
  };
  // Trims matter only when the variant has several; "no trim" means its first (standard) trim.
  const firstTrim = car?.trims[0]?.id ?? null;
  const carRule = useMemo(() => (car ? carMapInfo(car).rule : null), [car]);
  const mapPlugs = carRule ? linkPlugs(carRule) : null;
  const isMine = Boolean(myCar && car && myCar.carId === car.id && (car.trims.length < 2 || (myCar.trimId ?? firstTrim) === (trimId ?? firstTrim)));
  const inCompare = Boolean(carId && compare.includes(carId));


  return (
    <div className="explorer">
      <Accordion
        className="picker"
        headingId="pick"
        title={t('charging.selectVehicle')}
        preview={current ? t('charging.pickedCar', { year: current.year, make: current.make, model: current.model, variant: splitVariantName(current.name).plain }) : null}
        open={pickerOpen}
        onToggle={setPickerOpen}
      >
        <div className="selects">
          <label><span>{t('charging.make')}</span>
            <select value={current?.make ?? ''} onChange={(e) => pick(e.target.value)}>
              {makes.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
          <label><span>{t('charging.model')}</span>
            <select value={current?.model ?? ''} onChange={(e) => current && pick(current.make, e.target.value)}>
              {models.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
          <label><span>{t('charging.year')}</span>
            <select value={current?.year ?? ''} onChange={(e) => current && pick(current.make, current.model, Number(e.target.value))}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <label><span>{t('charging.variant')}</span>
            <select value={carId ?? ''} onChange={(e) => { setCarId(e.target.value); setTrimId(null); setLinkMissing(false); }}>
              {variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </label>
          <label><span>{t('charging.trim')}</span>
            <select value={trim?.id ?? ''} disabled={!car || car.trims.length < 2} onChange={(e) => setTrimId(e.target.value)}>
              {(car?.trims ?? []).map((x) => <option key={x.id} value={x.id}>{trimLabel(x.name, car?.name ?? "")}</option>)}
            </select>
          </label>
        </div>
      </Accordion>

      {linkMissing && <p className="banner" role="status">{t('charging.linkNotFound')}</p>}
      {error && <p className="banner">{t('charging.loadError')}</p>}
      {!error && loading && <p className="muted"><span className="road-loader" aria-hidden="true"><span /></span>{t('charging.loading')}</p>}

      {!error && !loading && car && (
        <>
          <header className="car-head">
            <p className="muted eyebrow">{car.year} · {car.make.name} · {t(`body.${car.model.body_type}` as MessageKey)} · {t(`value.${car.drivetrain}` as MessageKey)}</p>
            <h1>{car.model.name} <span className="variant"><VariantName name={car.name} /></span></h1>
            <div className="car-actions">
              <button type="button" className={`btn small${isMine ? ' primary' : ''}`} aria-pressed={isMine} onClick={() => !isMine && setMyCar({ carId: car.id, trimId: car.trims.length > 1 ? trimId : null, label: labelFor(car.id), model: (() => { const e = cars.find((c) => c.id === car.id); return e ? carModel(e) : undefined; })(), labelV: LABEL_VERSION })}>
                {isMine ? t('mycar.isMine') : t('mycar.set')}
              </button>
              <button type="button" className={`btn small cmp-toggle${inCompare ? ' on' : ''}`}
                aria-label={t(inCompare ? 'browse.compareRemoveFor' : 'browse.compareFor', { car: `${car.make.name} ${car.model.name} ${car.name}` })}
                onClick={() => { if (inCompare) { removeFromCompare(car.id); setCompareNote(null); } else setCompareNote(addToCompare(car.id)); }}>
                {inCompare ? t('browse.compareRemove') : t('browse.compare')}
              </button>
            </div>
            {compareNote === 'full' && <p className="banner small" role="status">{t('browse.compareFull')}</p>}
          </header>

          <section aria-labelledby="curve">
            <h2 id="curve">{t('car.curve')}</h2>
            {car.curves.length ? (
              <CurveViewer
                extraControls={wheelControl}
                climateControls={tempControl}
                key={car.id}
                initialChargerKw={linkKw?.carId === car.id ? linkKw.kw : null}
                initialWindow={linkWindow?.carId === car.id ? { start: linkWindow.start, end: linkWindow.end } : null}
                mapPlugs={mapPlugs}
                curves={car.curves}
                usableKwh={(battery?.value.value as number) ?? null}
                batteryIsGross={!usable && Boolean(f.capacity_gross_kwh)}
                consumptionEstimated={['highway', 'combined', 'city'].some((b) => isEstimate(`consumption_${b}_wh_per_km`))}
                consumption={{
                  highway: (shown.consumption_highway_wh_per_km?.value.value as number) ?? null,
                  combined: (shown.consumption_combined_wh_per_km?.value.value as number) ?? null,
                  city: (shown.consumption_city_wh_per_km?.value.value as number) ?? null,
                }}
                sources={sources.map((s) => ({ id: s.id, title: s.title, url: s.url, n: sourceNumber(sources, s.id) }))}
              />
            ) : <p className="card muted">{t('car.noCurve')}</p>}
          </section>

          <Accordion headingId="key" title={t('car.details')} preview={detailsPreview}>
            <p className="muted small acc-help">{t('car.detailsHelp')}</p>
            <div className="readouts tiles">
              <div className="readout"><p className="readout-label">{t('tile.range')}</p><div className="readout-value"><Value field={range} sources={sources} label={t('tile.range')} unit={unit} approx={isEstimate('range_km')} />{ratedLine('range_km')}</div></div>
              <div className="readout"><p className="readout-label">{t('tile.efficiency')}</p><div className="readout-value"><Value field={shown.consumption_combined_wh_per_km} sources={sources} label={t('tile.efficiency')} unit={unit} approx={isEstimate('consumption_combined_wh_per_km')} />{ratedLine('consumption_combined_wh_per_km')}</div></div>
              <div className="readout"><p className="readout-label">{usable ? t('tile.battery') : t('tile.batteryGross')}</p><div className="readout-value"><Value field={battery} sources={sources} label={t('tile.battery')} unit={unit} /></div></div>
              <div className="readout"><p className="readout-label">{t('tile.dcPeak')}</p><div className="readout-value"><Value field={f.dc_max_kw ?? null} sources={sources} label={t('tile.dcPeak')} unit={unit} /></div></div>
              <div className="readout"><p className="readout-label">{t('tile.time1080')}</p><div className="readout-value">
                {d && d.minutes_10_80 !== null ? (
                  <span className="fv">{d.estimated ? t('fmt.approxMin', { value: displayMinutes(d.minutes_10_80, true) }) : t('fmt.min', { value: displayMinutes(d.minutes_10_80, false) })} <Badge field={curveField} sources={sources} label={t('tile.time1080')} unit={unit} /></span>
                ) : <span className="unknown">{t('badge.unknown')}</span>}
              </div></div>
              <div className="readout"><p className="readout-label">{t('tile.kmPer10')}</p><div className="readout-value">
                {per10 !== null ? (
                  <span className="fv">{d!.estimated || adjusting || per10Estimated ? '~' : ''}{distance(per10)} <Badge field={per10Estimated ? shown[per10Key] : curveField} sources={sources} label={t('tile.kmPer10')} unit={unit} /></span>
                ) : <span className="unknown">{t('badge.unknown')}</span>}
              </div></div>
            </div>
          </Accordion>

          <Accordion headingId="specs" title={t('car.specs')}>
            <div className="spec-grid">
              {GROUPS.map((g) => (
                <div className="panel" key={g.title}>
                  <h3>{t(g.title)}</h3>
                  <table className="stack-table">
                    <tbody>
                      {g.fields.map((k) => {
                        const field: Field = k in shown ? shown[k] : k === 'ac_max_kw' ? ac : k === 'recharge_time_240v_h' ? l2 : f[k] ?? null;
                        return <tr key={k}><th scope="row">{label(k)}</th><td data-label={label(k)}><Value field={field} sources={sources} label={label(k)} unit={unit} approx={k in shown && isEstimate(k)} />{k in shown && ratedLine(k)}</td></tr>;
                      })}
                      {g.title === 'group.ports' && (
                        <tr><th scope="row">{t('field.heat_pump')}</th><td data-label={t('field.heat_pump')}><Value field={trim?.heat_pump ?? null} sources={sources} label={t('field.heat_pump')} unit={unit} /></td></tr>
                      )}
                      {g.title === 'group.efficiency' && (
                        // B47: the route planner's mass; a missing one shows as Estimated with its basis.
                        <tr><th scope="row">{label('curb_weight_kg')}</th><td data-label={label('curb_weight_kg')}><Value field={f.curb_weight_kg ?? null} sources={sources} label={label('curb_weight_kg')} unit={unit} /></td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          </Accordion>

          <Accordion headingId="trims" title={t('car.trims')} preview={t(car.trims.length === 1 ? 'car.trimCount.one' : 'car.trimCount.other', { count: car.trims.length })}>
            <div className="panel trims">
              <table className="stack-table">
                <thead><tr><th>{t('car.trimName')}</th><th>{t('field.heat_pump')}</th><th>{t('car.wheels')}</th><th>{t('car.trimRange')}</th></tr></thead>
                <tbody>
                  {car.trims.map((x) => { const tr = trimRange(x); return (
                    <tr key={x.id} className={x.id === trim?.id ? 'current' : ''}>
                      <td data-label={t('car.trimName')}>{x.name}</td>
                      <td data-label={t('field.heat_pump')}><Value field={x.heat_pump} sources={sources} label={t('field.heat_pump')} unit={unit} /></td>
                      <td data-label={t('car.wheels')}>{x.wheels.length ? x.wheels.map((w) => t(w.is_standard ? 'car.wheelStandard' : 'car.wheelSize', { size: w.diameter_in })).join(', ') : <span className="unknown">{t('badge.unknown')}</span>}</td>
                      <td data-label={t('car.trimRange')}>{tr ? <Value field={tr.field} sources={sources} label={t('car.trimRange')} unit={unit} approx={tr.approx} /> : <span className="muted">{t('car.sameAsVariant')}</span>}</td>
                    </tr>
                  ); })}
                </tbody>
              </table>
            </div>
          </Accordion>

          <Accordion id="sources-acc" headingId="sources" title={t('car.sources')} preview={t(sources.length === 1 ? 'car.sourceCount.one' : 'car.sourceCount.other', { count: sources.length })}>
            <p className="muted small">{t('car.sourcesIntro')}</p>
            <ol className="sources panel">
              {sources.map((s, i) => (
                <li key={s.id} id={`source-${i + 1}`}>
                  <a href={s.url} rel="noopener" target="_blank">{s.title}</a>
                  <span className="source-meta muted small">{t('badge.accessed', { date: s.accessed_on })}{s.license && <> · {t('car.licence', { licence: s.license })}</>}</span>
                </li>
              ))}
            </ol>
          </Accordion>
          <p className="small report"><a href="https://github.com/MahAbdulKhaliq/voltway/issues" rel="noopener" target="_blank">{t('car.reportProblem')}</a></p>
        </>
      )}

      <style>{`
        .explorer { display: grid; gap: 24px; }
        .explorer .car-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
        .explorer .selects { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }
        .explorer .selects label { display: grid; gap: 4px; font-size: 0.875rem; color: var(--muted); min-width: 0; }
        .explorer .eyebrow { margin: 0 0 4px; font-size: 0.9rem; }
        .explorer .variant { color: var(--muted); font-weight: 500; }
        .explorer .tiles { grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); }
        .explorer .tiles .readout { padding: 12px 14px; }
        .explorer .tiles .readout-label { margin-bottom: 4px; }
        .explorer .trims { padding: 6px 16px; }
        .explorer .trims tr.current td { background: color-mix(in srgb, var(--accent-soft) 70%, transparent); }
        .explorer .acc-help { margin: 0 0 12px; }
        .explorer .report { margin: -12px 0 0; }
        .explorer .linkish { display: block; margin-top: 6px; padding: 0; border: 0; background: none; color: var(--accent); font: inherit; font-size: 0.8rem; font-weight: 600; text-align: left; cursor: pointer; text-decoration: underline; }
        .explorer .rated { display: block; font-size: 0.8rem; font-weight: 400; color: var(--muted); margin-top: 4px; }
        .explorer .spec-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 12px; }
        .explorer .spec-grid th { width: 46%; }
        .explorer tr.current td:first-child { font-weight: 650; }
        .explorer .sources { list-style: none; counter-reset: src; margin: 0; padding: 4px 16px; }
        .explorer .sources li { counter-increment: src; display: grid; grid-template-columns: 2.2em 1fr; column-gap: 8px; padding: 10px 6px; border-bottom: 1px solid color-mix(in srgb, var(--field-border) 35%, transparent); border-radius: 6px; scroll-margin: 96px; }
        .explorer .sources li:last-child { border-bottom: 0; }
        .explorer .sources li::before { content: counter(src); grid-row: span 2; font-family: var(--display); font-weight: 700; color: var(--muted); font-variant-numeric: tabular-nums; }
        .explorer .sources .source-meta { display: block; margin-top: 2px; }
        .explorer .sources li.flash { animation: src-flash 2s ease-out; }
        @keyframes src-flash { from { background: var(--accent-soft); } to { background: transparent; } }
        @media (max-width: 640px) { .explorer { gap: 16px; } .explorer .tiles .readout-value { font-size: 1.05rem; } }
        .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
      `}</style>
    </div>
  );
}
