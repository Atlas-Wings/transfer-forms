// Pickers of the transfer form: the From/To place field (airport or golf list, or an address search),
// the date grid, the time grid (15-min steps) and the phone country list (as book.atlaswings.ma v4, no EH).
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { MIN_SEARCH, SEARCH_PAUSE, newSearch, resolvePlace, searchPlaces, useMapsMode, usingGoogle, type Suggestion } from '../../lib/maps';
import { countries, countryOf } from '../../lib/phone';
import { Ic, type IconName } from './Icon';
import { intlLocale, T, uiLang } from '../../config/copy';

// ---------------- small parts ----------------
export function usePopover<T extends HTMLElement>() {
	const [open, setOpen] = useState(false);
	const [wrap, setWrap] = useState<HTMLDivElement | null>(null);
	const [trigger, setTrigger] = useState<T | null>(null);
	useEffect(() => {
		if (!open) return;
		const down = (e: MouseEvent) => { if (wrap && !wrap.contains(e.target as Node)) setOpen(false); };
		const key = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); trigger?.focus(); } };
		document.addEventListener('mousedown', down);
		document.addEventListener('keydown', key);
		return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
	}, [open, wrap, trigger]);
	const close = () => { setOpen(false); trigger?.focus(); };
	return { open, setOpen, close, wrapRef: setWrap, triggerRef: setTrigger };
}

/** A country flag (SVG from country-flag-icons, served from /flags; Windows has no emoji flags). */
export function Flag({ iso }: { iso: string }) {
	return <img className="flag" src={`/flags/${iso.toUpperCase()}.svg`} alt="" width={18} height={12.5} style={{ width: 18, height: 12.5 }} loading="lazy" decoding="async" />;
}

// ---------------- dates ----------------
// Owner, 26 Dec: names in the form's language (English keeps its own short form: "Sat 19 Dec").
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthTitle = (y: number, m: number) => new Intl.DateTimeFormat(intlLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m, 15)));
/** M T W T F S S in the form's language (Monday first; 1 Jan 2024 was a Monday). */
const weekInitials = () => Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(intlLocale(), { weekday: 'narrow', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1 + i))));
export const parseDay = (iso: string) => new Date(`${iso}T12:00:00Z`);
export const isoOf = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => isoOf(new Date(parseDay(iso).getTime() + n * 864e5));
/** "Sat 19 Dec" (+ " 2026" when `year`). */
export const dayText = (iso: string, year = false) => {
	const d = parseDay(iso);
	if (uiLang() !== 'en') return new Intl.DateTimeFormat(intlLocale(), { weekday: 'short', day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(d);
	return `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}${year ? ` ${d.getUTCFullYear()}` : ''}`;
};

/** The month grid. Days before `min` or after `max` can't be picked. */
export function DatePop({ value, min, max, note, onPick }: { value: string | null; min: string; max: string; note: ReactNode; onPick: (iso: string) => void }) {
	const start = value ?? min;
	const [ym, setYm] = useState(() => start.slice(0, 7));
	const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)) - 1;
	const first = new Date(Date.UTC(y, m, 1));
	const lead = (first.getUTCDay() + 6) % 7; // Monday first
	const len = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
	const move = (n: number) => { const d = new Date(Date.UTC(y, m + n, 1)); setYm(isoOf(d).slice(0, 7)); };
	const canBack = ym > min.slice(0, 7), canNext = ym < max.slice(0, 7);
	return (
		<div className="pop date-pop" role="dialog" aria-label={T.chooseDate}>
			<div className="dp-h">
				<button type="button" className="rb" disabled={!canBack} onClick={() => move(-1)} aria-label={T.prevMonth}><Ic n="ArrowLeft2" v="Linear" size={13.5} /></button>
				<b>{monthTitle(y, m)}</b>
				<button type="button" className="rb" disabled={!canNext} onClick={() => move(1)} aria-label={T.nextMonth}><Ic n="ArrowRight2" v="Linear" size={13.5} /></button>
			</div>
			<div className="dp-g">
				{weekInitials().map((d, i) => <small key={i}>{d}</small>)}
				{Array.from({ length: lead }, (_, i) => <span key={`e${i}`} />)}
				{Array.from({ length: len }, (_, i) => {
					const iso = `${ym}-${String(i + 1).padStart(2, '0')}`;
					const off = iso < min || iso > max;
					return (
						<button type="button" key={iso} disabled={off} className={`dp-d${off ? ' past' : ''}${iso === value ? ' on' : ''}`} onClick={() => onPick(iso)} aria-label={dayText(iso, true)} aria-pressed={iso === value}>
							{i + 1}
						</button>
					);
				})}
			</div>
			<p className="tp-n"><Ic n="InfoCircle" size={12.5} />{note}</p>
		</div>
	);
}

/** Hours inside the service hours, then 00 / 15 / 30 / 45. */
/** `after` (owner, 30 Dec: a golf return): only times after it can be picked; earlier ones show, turned off. */
export function TimePop({ value, from, to, note, onDone, after }: { value: string | null; from: string; to: string; note: ReactNode; onDone: (hhmm: string) => void; after?: string | null }) {
	const hours = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')).filter((h) => h >= from.slice(0, 2) && h <= to.slice(0, 2));
	const ok = (hh: string, m: string) => `${hh}:${m}` >= from && `${hh}:${m}` <= to && (!after || `${hh}:${m}` > after);
	const hourOk = (hh: string) => ['00', '15', '30', '45'].some((m) => ok(hh, m));
	const firstOk = hours.find(hourOk) ?? hours[0];
	const [h, setH] = useState(value?.slice(0, 2) ?? (hours.includes('12') && hourOk('12') ? '12' : firstOk));
	const [mm, setMm] = useState(value?.slice(3, 5) ?? (['00', '15', '30', '45'].find((m) => ok(value?.slice(0, 2) ?? (hours.includes('12') && hourOk('12') ? '12' : firstOk), m)) ?? '00'));
	const hourRef = useRef<HTMLDivElement>(null);
	useEffect(() => { hourRef.current?.querySelector('.on')?.scrollIntoView({ block: 'center' }); }, []);
	return (
		<div className="pop time-pop" role="dialog" aria-label={T.chooseTime}>
			<div className="tp-cols">
				<div ref={hourRef} className="tp-h">
					<small>{T.hour}</small>
					{hours.map((x) => <button type="button" key={x} disabled={!hourOk(x)} className={`tp-c${x === h ? ' on' : ''}`} onClick={() => { setH(x); if (!ok(x, mm)) { const m = ['00', '15', '30', '45'].find((y) => ok(x, y)); if (m) setMm(m); } }} aria-pressed={x === h}>{x}</button>)}
				</div>
				<div>
					<small>{T.minutes}</small>
					{['00', '15', '30', '45'].map((x) => <button type="button" key={x} disabled={!ok(h, x)} className={`tp-c${x === mm ? ' on' : ''}`} onClick={() => setMm(x)} aria-pressed={x === mm}>{x}</button>)}
				</div>
			</div>
			<p className="tp-n"><Ic n="InfoCircle" size={12.5} />{note}</p>
			<button type="button" className="btn-main sm" disabled={!ok(h, mm)} onClick={() => onDone(`${h}:${mm}`)}>{T.done(`${h}:${mm}`)}</button>
		</div>
	);
}

// ---------------- places ----------------
/** airport: a Google result typed "airport" (the search is in Morocco only): its pickup gets a flight number field. */
export type PlaceValue = { kind: 'airport' | 'golf' | 'address'; id?: string; label: string; sub: string; lat?: number; lng?: number; placeId?: string; icon?: IconName; airport?: boolean };
export type ListItem = { id: string; label: string; sub: string; lat: number; lng: number; icon: IconName };
const KIND_ICON: Record<Suggestion['kind'], IconName> = { hotel: 'Building4', house: 'House2', street: 'Location', place: 'Location' };

/** One end of the trip. `list` = pick from the airports / golf courses; else an address (Google search, or text + pin). */
export function PlaceField({ side, value, list, listLabel, near, invalid, error, onChange, onDropPin, dropping }: {
	side: 'from' | 'to';
	value: PlaceValue | null;
	list: ListItem[] | null;
	listLabel?: string;
	near: { lat: number; lng: number; radiusKm: number } | null;
	invalid?: boolean;
	error?: ReactNode;
	onChange: (v: PlaceValue | null) => void;
	onDropPin: () => void;
	dropping: boolean;
}) {
	const p = usePopover<HTMLButtonElement>();
	const uid = useId();
	const [q, setQ] = useState('');
	const [found, setFound] = useState<Suggestion[]>([]);
	const [active, setActive] = useState(0);
	const [editing, setEditing] = useState(false);
	const input = useRef<HTMLInputElement>(null);
	const isList = !!list;
	// Google, or OpenStreetMap when there is no key or Google failed in this visit (the typed text stays in `q`).
	// The key is asked when the field opens (null = still deciding: shown as OpenStreetMap until Google is sure).
	const maps = useMapsMode(editing && !isList);
	const google = maps === true;

	useEffect(() => {
		if (maps === false) { setFound([]); return; } // never Google results on the OpenStreetMap map
		if (isList || !editing) return;
		if (q.trim().length < MIN_SEARCH) { setFound([]); return; } // at least 3 letters (each search costs)
		let live = true;
		const t = setTimeout(() => { searchPlaces(q, near).then((r) => { if (live) setFound(r); }).catch(() => { if (live) setFound([]); }); }, SEARCH_PAUSE);
		return () => { live = false; clearTimeout(t); };
	}, [q, editing, isList, maps]); // eslint-disable-line react-hooks/exhaustive-deps

	const label = side === 'from' ? T.from : T.to;
	const dot = <span className={`pl-dot ${side === 'from' ? 'a' : 'b'}`} />;

	if (isList) {
		const pickItem = (x: ListItem) => { onChange({ kind: listLabel === 'golf' ? 'golf' : 'airport', id: x.id, label: x.label, sub: x.sub, lat: x.lat, lng: x.lng, icon: x.icon }); p.close(); };
		return (
			<div className="rel" ref={p.wrapRef}>
				<button type="button" ref={p.triggerRef} className={`pl${p.open ? ' focus' : ''}${invalid ? ' bad' : ''}`} aria-haspopup="listbox" aria-expanded={p.open} onClick={() => p.setOpen(!p.open)}>
					{dot}
					<span className="two grow">
						<small className="pl-l">{label}</small>
						{value ? <b className="ell" title={value.label}>{value.label}</b> : <b className="ph">{listLabel === 'golf' ? T.chooseGolf : T.chooseAirport}</b>}
						{value && <small className="ell muted">{value.sub}</small>}
					</span>
					<span className="pl-ic"><Ic n="ArrowDown2" size={14.5} /></span>
				</button>
				{p.open && (
					<div className="pop place-pop" role="listbox" aria-label={label}>
						{list!.map((x) => (
							<button type="button" key={x.id} role="option" aria-selected={value?.id === x.id} className={`pp-r${value?.id === x.id ? ' on' : ''}`} onClick={() => pickItem(x)}>
								<span className="pp-ic"><Ic n={x.icon} size={16} /></span>
								<span className="two"><b>{x.label}</b><small className="muted">{x.sub}</small></span>
							</button>
						))}
					</div>
				)}
				{error}
			</div>
		);
	}

	// An address. Google: type → suggestions. No key: the text is the address, then a pin on the map.
	const startEdit = () => { newSearch(); setEditing(true); setQ(value?.kind === 'address' ? value.label : ''); setActive(0); p.setOpen(true); setTimeout(() => input.current?.focus(), 0); };
	const finishText = () => {
		const t = q.trim();
		if (!google) onChange(t ? { kind: 'address', label: t, sub: value?.kind === 'address' && value.label === t ? value.sub : T.address, lat: value?.kind === 'address' ? value.lat : undefined, lng: value?.kind === 'address' ? value.lng : undefined, icon: 'Location' } : null);
		setEditing(false);
		p.setOpen(false);
	};
	const choose = async (s: Suggestion) => {
		setEditing(false);
		p.setOpen(false);
		const r = await resolvePlace(s).catch(() => null);
		// Google failed on this pick: keep the name the client chose; they drop the pin on the map.
		if (!r && !usingGoogle()) { onChange({ kind: 'address', label: s.name, sub: T.address, icon: KIND_ICON[s.kind] }); return; }
		const airport = ((s.raw as { types?: string[] } | undefined)?.types ?? []).includes('airport') || undefined;
		if (r) onChange({ kind: 'address', label: r.label, sub: r.sub, lat: r.lat, lng: r.lng, placeId: r.placeId, icon: airport ? 'Airplane' : KIND_ICON[s.kind], airport });
	};
	const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
		if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(found.length - 1, a + 1)); }
		else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
		else if (e.key === 'Enter') { e.preventDefault(); if (found[active]) void choose(found[active]); else finishText(); }
		else if (e.key === 'Escape') { e.preventDefault(); setEditing(false); p.setOpen(false); }
	};
	const needsPin = value?.kind === 'address' && (value.lat == null || value.lng == null);
	return (
		<div className="rel" ref={p.wrapRef}>
			<div className={`pl${editing ? ' focus' : ''}${invalid ? ' bad' : ''}`} onClick={() => !editing && startEdit()}>
				{dot}
				<span className="two grow">
					<small className="pl-l">{label}</small>
					{editing ? (
						<input
							ref={input}
							className="pl-input"
							value={q}
							onChange={(e) => { setQ(e.target.value); setActive(0); }}
							onKeyDown={onKey}
							onBlur={() => { if (!google) finishText(); }}
							placeholder={google ? T.addressPh : T.typeAddress}
							aria-label={T.addressAria(label)}
							role="combobox"
							aria-expanded={found.length > 0}
							aria-controls={`${uid}-l`}
							aria-activedescendant={found.length ? `${uid}-o${active}` : undefined}
							autoComplete="off"
						/>
					) : value ? (
						<b className="ell" title={value.label}>{value.label}</b>
					) : (
						<b className="ph">{T.addressPh}</b>
					)}
					{!editing && value && <small className={`ell ${needsPin ? 'warn' : 'muted'}`}>{needsPin ? T.dropPin : value.sub}</small>}
				</span>
				<span className="pl-ic"><Ic n={value?.icon ?? 'Location'} size={16} /></span>
			</div>
			{editing && (google || q.length > 0) && (
				<div className="pop place-pop" role="listbox" id={`${uid}-l`} aria-label={label} onMouseDown={(e) => e.preventDefault()}>
					{found.map((s, i) => (
						<button type="button" id={`${uid}-o${i}`} key={s.id} role="option" aria-selected={i === active} className={`pp-r${i === active ? ' on' : ''}`} onMouseMove={() => setActive(i)} onClick={() => void choose(s)}>
							<span className="pp-ic"><Ic n={KIND_ICON[s.kind]} size={16} /></span>
							<span className="two"><b>{s.name}</b><small className="muted">{s.sub}</small></span>
						</button>
					))}
					{!google && <div className="pp-note"><Ic n="InfoCircle" size={12.5} />{T.typeThenPin}</div>}
					<div className="pp-f">
						<Ic n="Map1" size={13.5} />
						{google ? T.cantFind : T.then}{' '}
						<button type="button" className="lnk" onClick={() => { if (!google) finishText(); else { setEditing(false); p.setOpen(false); if (!value && q.trim()) onChange({ kind: 'address', label: q.trim(), sub: T.address, icon: 'Location' }); } onDropPin(); }}>
							{T.dropPin}
						</button>
					</div>
				</div>
			)}
			{dropping && <span className="pl-pinning"><Ic n="Location" size={12.5} />{T.clickMap}</span>}
			{error}
		</div>
	);
}

// ---------------- phone country ----------------
const POPULAR = ['GB', 'FR', 'MA', 'ES', 'DE'];
/** Flag + dial code; a list with search, Popular, then all countries (no EH). ↑ ↓ Enter Esc. */
export function CountrySelect({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
	const p = usePopover<HTMLButtonElement>();
	const uid = useId();
	const [q, setQ] = useState('');
	const [active, setActive] = useState(0);
	const c = countryOf(value);
	const all = countries();
	const s = q.trim().toLowerCase();
	const rank = (x: (typeof all)[number]) => {
		const n = x.name.toLowerCase();
		if (x.iso.toLowerCase() === s || n.startsWith(s)) return 0;
		if (n.split(/[\s,()-]+/).some((w) => w.startsWith(s))) return 1;
		if (n.includes(s)) return 2;
		return x.dial.startsWith(s.replace(/^\+?/, '+')) ? 3 : 9;
	};
	const found = s ? all.map((x) => [x, rank(x)] as const).filter(([, r]) => r < 9).sort((a, b) => a[1] - b[1]).map(([x]) => x) : all.filter((x) => !POPULAR.includes(x.iso));
	const top = s ? [] : POPULAR.map(countryOf);
	const rows = [...top, ...found];
	useEffect(() => { if (p.open) setActive(s ? 0 : Math.max(0, rows.findIndex((x) => x.iso === value))); }, [p.open, s]); // eslint-disable-line react-hooks/exhaustive-deps
	useEffect(() => { if (p.open) document.getElementById(`${uid}-c${active}`)?.scrollIntoView({ block: 'nearest' }); }, [active, uid, p.open]);
	const choose = (i: number) => { const x = rows[i]; if (!x) return; onChange(x.iso); setQ(''); p.close(); };
	const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
		if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(rows.length - 1, a + 1)); }
		else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
		else if (e.key === 'Enter') { e.preventDefault(); choose(active); }
		else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setQ(''); p.close(); }
	};
	// A plain function, not a component made in the render (that remounted every row on each hover).
	const row = (x: (typeof all)[number], i: number, key: string) => (
		<div key={key} id={`${uid}-c${i}`} role="option" aria-selected={x.iso === value} className={`ccl-r${x.iso === value ? ' on' : ''}${i === active ? ' act' : ''}`} onMouseMove={() => i !== active && setActive(i)} onClick={() => choose(i)}>
			<Flag iso={x.iso} /><span className="ell">{x.name}</span><span className="num muted">{x.dial}</span>
			{x.iso === value && <Ic n="TickCircle" v="Bold" size={14.5} />}
		</div>
	);
	return (
		<div className="cc-w" ref={p.wrapRef}>
			<button type="button" ref={p.triggerRef} className={`cc${p.open ? ' on' : ''}`} aria-haspopup="listbox" aria-expanded={p.open} aria-label={T.country(c.name, c.dial)} onClick={() => p.setOpen(!p.open)}>
				<Flag iso={c.iso} /><span className="num">{c.dial}</span><Ic n="ArrowDown2" size={11.5} />
			</button>
			{p.open && (
				<div className="pop ccl">
					<label className="ccl-s">
						<Ic n="SearchNormal1" v="Linear" size={14.5} />
						<input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder={T.searchCountry} aria-label={T.searchCountry} role="combobox" aria-expanded="true" aria-controls={`${uid}-cl`} aria-activedescendant={rows.length ? `${uid}-c${active}` : undefined} />
					</label>
					<div className="ccl-list" role="listbox" id={`${uid}-cl`} aria-label={T.countryAria}>
						{top.length > 0 && <small className="ccl-h">{T.popular}</small>}
						{top.map((x, i) => row(x, i, `p${x.iso}`))}
						{top.length > 0 && <small className="ccl-h">{T.allCountries}</small>}
						{found.map((x, n) => row(x, n + top.length, x.iso))}
						{found.length === 0 && <small className="ccl-h">{T.noCountry}</small>}
					</div>
				</div>
			)}
		</div>
	);
}
