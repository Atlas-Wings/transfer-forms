// Atlas Wings public TRANSFER form (transfer.atlaswings.ma). Ported from the approved design
// (design/transfer-form/public, owner 14 Dec 2026). 3 steps: Trip · Car · Details → "Pay €X" (Stripe, batch 11) or "Send request".
// Prices in EUR, by distance, always from the server's quote (design/transfer-form/api-contract.md).
import { applyLook, devLook, parseLook } from '../../lib/appearance';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { getRoad, cancelPayment, checkPromo, checkZone, getPaymentStatus, getProduct, getQuote, getSettings, isSendError, onFormOff, sendRequest } from '../../lib/api';
import { KIND_TYPE, zonesFor, zoneSides } from '../../lib/zones';
import { captureArrival, type Arrival } from '../../lib/arrival';
import { detectCountry, toE164 } from '../../lib/phone';
import type { End, PayChoice, Promo, PromoCheck, PromoError, Quote, QuoteBody, QuoteVehicle, Reasons, RequestBody, SendResult, TransferProduct, TransferSettings, TransferType } from '../../lib/types';
import { afterPromo, promoOff, PromoBox } from './Promo';
import { Ic, type IconName } from './Icon';
import { CountrySelect, DatePop, Flag, PlaceField, TimePop, addDays, dayText, type ListItem, type PlaceValue } from './pickers';
import { RouteMap, type MarkLabel } from './RouteMap';
import { useMapsMode } from '../../lib/maps';
import { decodePolyline } from '../../lib/polyline';
import { FooterLegal, LegalLine } from './Legal';
import { HoldBar } from './HoldBar';
import { useHold, type HoldResume } from './useHold';
import { PayOnPage, minor, type CardPay, type PayInfo, type PayMethod, type Wallet } from './PayOnPage';
import { onPagePay } from '../../lib/stripe';
import { USE_MOCK } from '../../lib/api';
import { useProvider, type Provider } from '../../lib/provider';
import { Lockup } from './Lockup';
import { intlLocale, isUiLang, setUiLang, T, UI_LANGS, type UiLang } from '../../config/copy';

type Step = 1 | 2 | 3 | 'done';
const TYPES: [TransferType, () => string, IconName][] = [['airport', () => T.typeAirport, 'Airplane'], ['cityToCity', () => T.typeCity, 'Routing2'], ['inCity', () => T.typeInCity, 'Building'], ['golf', () => T.typeGolf, 'Flag']];
const LANGS: [string, string][] = [['en', 'English'], ['fr', 'Français'], ['es', 'Español'], ['de', 'Deutsch'], ['it', 'Italiano'], ['pt', 'Português'], ['nl', 'Nederlands'], ['ar', 'العربية']];
/** Owner, 26 Dec: the flag before each language in the menu (Arabic → Morocco). */
const LANG_FLAG: Record<string, string> = { en: 'GB', fr: 'FR', es: 'ES', de: 'DE', it: 'IT', pt: 'PT', nl: 'NL', ar: 'MA' };
const WHATSAPP = (import.meta.env.PUBLIC_WHATSAPP_NUMBER ?? '').replace(/\D/g, '');
/** Owner, 26 Dec: the Help number is Form settings › Help (transfer settings helpWhatsapp, as the booking form);
 *  PUBLIC_WHATSAPP_NUMBER is only a fallback. No number = no WhatsApp buttons. */
const waLinkOf = (n: string | null | undefined): string | null => { const d = (n ?? '').replace(/\D/g, '') || WHATSAPP; return d ? `https://wa.me/${d}` : null; };
// Money in the form's language (English: €51, €51.50; French: 51 €, 51,50 €).
const eur = (n: number) => new Intl.NumberFormat(intlLocale(), { style: 'currency', currency: 'EUR', minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n);
/** Owner, 26 Dec: this visit's interface language (sessionStorage). */
const LANG_KEY = 'aw_ui_lang';
/** Owner, 31 Dec (languages, as the booking form): ?lang=, else this visit's choice, else the browser's languages, each
 *  only when switched on (`on`); else English when on, else the first one on. `on` empty = not known yet: all. */
function startLang(on: string[] = []): UiLang {
	const ok = (c: unknown): c is UiLang => isUiLang(c) && (!on.length || on.includes(c));
	const q = new URLSearchParams(location.search).get('lang');
	if (ok(q)) return q;
	try { const v = sessionStorage.getItem(LANG_KEY); if (ok(v)) return v; } catch { /* ignore */ }
	for (const b of navigator.languages ?? [navigator.language]) { const c = String(b).slice(0, 2).toLowerCase(); if (ok(c)) return c; }
	return on.length && !on.includes('en') ? (on.find(isUiLang) ?? 'en') : 'en';
}
/** The languages of the menu: those switched on that the form is written in, in the hub's order. */
const langsOn = (list: string[] | null | undefined): UiLang[] => { const l = (list ?? []).map((c) => String(c).toLowerCase()).filter(isUiLang); return [...new Set(l)]; };
/** "AT 805": 2 letters/digits + 1..4 digits (contract §d). */
const FLIGHT = /^[A-Z0-9]{2}\s?\d{1,4}$/;
/** Distance in km (haversine), for "is this pin at an airport". */
const kmBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => { const R = 6371, r = (d: number) => (d * Math.PI) / 180; const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const cleanFlight = (s: string) => s.toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/^([A-Z0-9]{2})\s*(\d)/, '$1 $2').slice(0, 8);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** Batch 11: the trip is kept in this tab while the client is on Stripe's page, so "cancel" can retry and "paid" can
 *  show the summary. Session storage only (this tab), removed once the booking is confirmed. */
const PAY_KEY = 'aw_transfer_pay';
type Saved = { trip: Trip; carId: string | null; extras: Record<string, number>; who: { name: string; country: string; number: string; email: string; lang?: string; note: string; noteOn?: boolean }; choice: PayChoice; refs: { reference: string; returnReference: string | null }; amount: number | null; promo?: Promo | null };
/** Owner, 25 Dec: set when a paid booking comes back. A page the browser brings back from its back/forward cache
 *  with that trip still filled in sees it and loads again, empty. */
const DONE_KEY = 'aw_transfer_done';
// Owner, 30 Dec (reload keeps the step): the whole trip, per brand + product, in this tab only (never card data).
type HeldPay = { sig: string; reference: string; returnReference: string | null; clientSecret: string; amount: number; expiresAt: number };
// v 2 (owner, 30 Dec): drafts of the form that still chose a car or a payment for the client are not restored.
type Draft = { v: 2; trip: Trip; carId: string | null; extras: Record<string, number>; who: { name: string; country: string; number: string; email: string; email2: string; note: string; noteOn: boolean }; choice: PayChoice | null; method: PayMethod | null; promo: Promo | null; step: 1 | 2 | 3; hold: HoldResume | null; heldPay: HeldPay | null };
const draftKey = (brand: string | null, slug: string) => `aw-transfer:${brand || '_'}:${slug || '_'}`;
const readDraft = (k: string): Draft | null => { try { const d = JSON.parse(sessionStorage.getItem(k) ?? 'null') as Draft | null; return d && d.v === 2 && d.trip ? d : null; } catch { return null; } };
/** ?step=2 / ?step=3 (step 1: none). push = a new history entry (Next / Back); else the address is only corrected. */
const urlStep = (): 1 | 2 | 3 => { const n = new URLSearchParams(location.search).get('step'); return n === '2' ? 2 : n === '3' ? 3 : 1; };
function setUrlStep(n: 1 | 2 | 3 | null, push: boolean) {
	try {
		const u = new URL(location.href);
		if (n === 2 || n === 3) u.searchParams.set('step', String(n)); else u.searchParams.delete('step');
		if (u.href === location.href) return;
		if (push) history.pushState({ awStep: n ?? 1 }, '', u.pathname + u.search + u.hash); else history.replaceState({ ...(history.state ?? {}), awStep: n ?? 1 }, '', u.pathname + u.search + u.hash);
	} catch { /* ignore */ }
}
const readSaved = (): Saved | null => { try { return JSON.parse(sessionStorage.getItem(PAY_KEY) ?? 'null') as Saved | null; } catch { return null; } };
/** "paid" / "cancelled" return from Stripe (read once, then removed from the address bar). */
// A payment link from the back office (or a "paid" return in another browser) has no saved trip here: it lands on
// `?paid=REF` or `?payment=cancelled&reference=REF` and gets a short page of its own ("other").
type Back = { kind: 'paid'; ref: string } | { kind: 'cancelled'; ref: string; token: string } | { kind: 'other'; ref: string; ok: boolean } | null;
function readBack(savedRef: string | null): Back {
	const u = new URL(location.href), p = u.searchParams;
	const paid = p.get('paid'), cancelled = p.get('cancelled'), token = p.get('token');
	const linkOff = p.get('payment') === 'cancelled' ? p.get('reference') : null;
	if (!paid && !cancelled && !linkOff) return null;
	for (const k of ['paid', 'cancelled', 'token', 'payment', 'reference']) p.delete(k);
	history.replaceState(history.state, '', u.pathname + (p.toString() ? `?${p}` : '') + u.hash);
	if (linkOff) return { kind: 'other', ref: linkOff.slice(0, 40), ok: false };
	if (paid) return paid === savedRef ? { kind: 'paid', ref: paid.slice(0, 40) } : { kind: 'other', ref: paid.slice(0, 40), ok: true };
	return { kind: 'cancelled', ref: (cancelled ?? '').slice(0, 40), token: (token ?? '').slice(0, 200) };
}

function useIsPhone() {
	const [phone, setPhone] = useState(false);
	useEffect(() => {
		// A phone, or a big size on a tablet (lib/appearance updateNarrow: the width divided by the size setting).
		const m = window.matchMedia('(max-width: 767px)');
		const on = () => setPhone(m.matches || document.documentElement.dataset.narrow === '1');
		on();
		m.addEventListener('change', on);
		window.addEventListener('aw-narrow', on);
		return () => { m.removeEventListener('change', on); window.removeEventListener('aw-narrow', on); };
	}, []);
	return phone;
}

// ---------------- state ----------------
interface Trip {
	type: TransferType;
	round: boolean;
	from: PlaceValue | null;
	to: PlaceValue | null;
	date: string | null;
	time: string | null;
	retDate: string | null;
	retTime: string | null;
	flight: string;
	retFlight: string;
	adults: number;
	children: number;
	bags: number;
	golfBags: number;
}
// A product (?p=…) has its own airport / golf course: only that one is offered.
const airportItems = (s: TransferSettings, prod: TransferProduct | null = null): ListItem[] => s.airports.filter((a) => !prod?.route.airportId || a.id === prod.route.airportId).map((a) => ({ id: a.id, label: a.name, sub: `${a.code} · ${T.airportSub}`, lat: a.lat, lng: a.lng, icon: 'Airplane' }));
const golfItems = (s: TransferSettings, prod: TransferProduct | null = null): ListItem[] => s.golfCourses.filter((g) => !prod?.route.golfCourseId || g.id === prod.route.golfCourseId).map((g) => ({ id: g.id, label: g.name, sub: T.golfSub, lat: g.lat, lng: g.lng, icon: 'Flag' }));
const asPlace = (x: ListItem, kind: 'airport' | 'golf'): PlaceValue => ({ kind, id: x.id, label: x.label, sub: x.sub, lat: x.lat, lng: x.lng, icon: x.icon });

/** The ends a type starts with: Airport = the first airport → an address; Golf = an address → the first course. */
function endsFor(type: TransferType, s: TransferSettings, prod: TransferProduct | null = null): Pick<Trip, 'from' | 'to'> {
	if (type === 'airport' && airportItems(s, prod)[0]) return { from: asPlace(airportItems(s, prod)[0], 'airport'), to: null };
	if (type === 'golf' && golfItems(s, prod)[0]) return { from: null, to: asPlace(golfItems(s, prod)[0], 'golf') };
	return { from: null, to: null };
}
const endOf = (p: PlaceValue): End =>
	p.kind === 'airport' ? { kind: 'airport', airportId: p.id! } : p.kind === 'golf' ? { kind: 'golf', golfCourseId: p.id! } : { kind: 'address', label: p.label, lat: p.lat!, lng: p.lng!, ...(p.placeId ? { placeId: p.placeId } : {}) };
const pinned = (p: PlaceValue | null) => !!p && p.lat != null && p.lng != null;

/** Words for the server's reason codes. */
function reasonText(field: string, code: string, s: TransferSettings | null): string {
	const n = s?.window.minNoticeHours ?? 6;
	const map: Record<string, string> = {
		outside_area: T.rOutsideArea,
		too_far_for_in_city: T.rTooFarInCity,
		airport_required: T.rAirportRequired,
		golf_required: T.rGolfRequired,
		too_soon: T.minNotice(n),
		too_far: T.rTooFar,
		outside_hours: T.rOutsideHours,
		before_arrival: T.rBeforeArrival,
		required: field === 'flight' || field === 'returnFlight' ? T.rFlightRequired : T.rRequired,
		invalid: T.rInvalid,
		too_small: T.rTooSmall,
		too_few_people: T.rTooFew, // owner, 31 Dec: the car is offered from more people
		not_offered: T.rNotOffered,
		off: field === 'tripType' ? T.rRoundOff : T.rTypeOff,
		// zones-contract draft 3 §7 (a transfer product in the link).
		product_mismatch: T.rProductMismatch,
		round_trip_only: T.rRoundOnly,
		golf_mismatch: T.rGolfMismatch,
		airport_mismatch: T.rAirportMismatch,
		not_available: T.rPayUnavailable,
		full_not_allowed: T.rFullNotAllowed,
	};
	return map[code] ?? T.rInvalid;
}

// ---------------- page parts ----------------
// Owner, 26 Dec (as the booking form, Art direction's option 1): numbered dots; the label only on the current step;
// done = a check on the accent (click = back), next = its number.
function Steps({ s, onGo }: { s: Step; onGo?: (n: 1 | 2 | 3) => void }) {
	return (
		<ol className="s1" aria-label={T.steps}>
			{[T.stepTrip, T.stepCar, T.stepDetails].map((t, i) => {
				const n = (i + 1) as 1 | 2 | 3, on = n === s, past = s === 'done' || (typeof s === 'number' && n < s);
				return (
					<li key={t} className={`s1-i${past ? ' is-done' : ''}${on ? ' is-on' : ''}`}>
						{i > 0 && <span className={`s1-ln${past || on ? ' is-done' : ''}`} aria-hidden />}
						<button type="button" className="s1-b" disabled={!past || s === 'done'} onClick={() => onGo?.(n)} aria-current={on ? 'step' : undefined} title={t}>
							<span className="s1-d" aria-hidden>{past ? <svg viewBox="0 0 16 16" width="12" height="12"><path d="M3.5 8.4l2.9 2.9 6.1-6.3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg> : n}</span>
							{on ? <b className="s1-l">{t}</b> : <span className="sr-only">{t}</span>}
						</button>
					</li>
				);
			})}
		</ol>
	);
}

/** Owner, 26 Dec: the globe (no box) + the language code; a small menu of the languages the form is written in. A pick
 *  switches the text at once (and the language we contact the client in). */
function LangButton({ value, options, onChange }: { value: string; options: UiLang[]; onChange: (code: string) => void }) {
	const [open, setOpen] = useState(false);
	const wrap = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		if (!open) return;
		const out = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
		const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
		document.addEventListener('mousedown', out);
		document.addEventListener('keydown', k);
		return () => { document.removeEventListener('mousedown', out); document.removeEventListener('keydown', k); };
	}, [open]);
	const name = (c: string) => LANGS.find(([k]) => k === c)?.[1] ?? c.toUpperCase();
	if (options.length < 2) return null; // one language on: no button (as the booking form)
	return (
		<span className="lang" ref={wrap}>
			<button type="button" className="lang-b" aria-haspopup="menu" aria-expanded={open} aria-label={T.language(name(value))} onClick={() => setOpen((o) => !o)}>
				<Ic n="Global" /><span className="lang-c">{value.toUpperCase()}</span>
			</button>
			{open && (
				<div className="lang-m" role="menu">
					{options.map((c) => [c, LANGS.find(([k]) => k === c)?.[1] ?? c.toUpperCase()] as const).map(([c, t]) => (
						<button type="button" key={c} role="menuitemradio" aria-checked={c === value} className={`lang-o${c === value ? ' on' : ''}`} onClick={() => { onChange(c); setOpen(false); }}>
							<span className="lang-l">{LANG_FLAG[c] && <Flag iso={LANG_FLAG[c]} />}<span className="lang-t">{t}</span></span>{c === value && <Ic n="TickCircle" size={14} v="Bold" />}
						</button>
					))}
				</div>
			)}
		</span>
	);
}

function Top({ step, phone, brand, onGo, provider = null, lang, waLink = null, brandId = null, logoUrl = null, onBack }: { step: Step | null; phone: boolean; brand: string; brandId?: string | null; logoUrl?: string | null; onBack?: () => void; onGo?: (n: 1 | 2 | 3) => void; provider?: Provider | null; lang?: { value: string; options: UiLang[]; onChange: (c: string) => void }; waLink?: string | null }) {
	return (
		<header className="top">
			<div className="top-in">
				{/* Owner, 30 Dec (the booking form's header): on the phone, steps 2–3 start with a back arrow. */}
				{phone && onBack && <button type="button" className="tb-ic" onClick={onBack} aria-label={T.back}><Ic n="ArrowLeft" v="Linear" size={18} /></button>}
				<Lockup brand={brand} provider={provider} brandId={brandId} logoUrl={logoUrl} />
				{/* Owner, 30 Dec (same header): as the booking form's .stp-wrap, the steps take all the space between the brand
				    and the right part and sit in its middle, at every width. */}
				{!phone && step && <div className="s1-wrap"><Steps s={step} onGo={onGo} /></div>}
				<span className="top-r">
					{lang && <LangButton value={lang.value} options={lang.options} onChange={lang.onChange} />}
					{waLink && <a className="help" href={waLink} target="_blank" rel="noreferrer" aria-label={T.helpAria}><Ic n="Whatsapp" size={15.5} />{!phone && T.help}</a>}
				</span>
			</div>
			{phone && step && step !== 'done' && <div className="top-steps"><Steps s={step} onGo={onGo} /></div>}
		</header>
	);
}

/** Owner, 25 Dec: the passengers and bags in the receipt, as the booking form's "Tickets" (name, then − N +);
 *  phone: the same block as a card in step 1, after the date and time. */
type CountRow = { k: string; t: string; s: string; n: number; min?: number; max?: number; set: (n: number) => void };
function Counters({ rows, card, label = T.passengers, aria }: { rows: CountRow[]; card?: boolean; label?: string | null; aria?: string }) {
	return (
		<div className={`tbx${card ? ' tbx-card' : ''}${label ? '' : ' no-h'}`} role="group" aria-label={aria ?? label ?? T.bags}>
			{label && <div className="lines-h"><b>{label}</b></div>}
			{rows.map((r) => (
				<div key={r.k} className="tln">
					<span className="tl">{r.t}{r.s && <> <small>{r.s}</small></>}</span>
					<span className="cnt sm">
						<button type="button" className="cb" disabled={r.n <= (r.min ?? 0)} aria-label={T.fewer(r.t)} onClick={() => r.set(r.n - 1)}><Ic n="Minus" v="Linear" size={12.5} /></button>
						<b className="num" aria-live="polite">{r.n}</b>
						<button type="button" className="cb plus" disabled={r.n >= (r.max ?? 60)} aria-label={T.more(r.t)} onClick={() => r.set(r.n + 1)}><Ic n="Add" v="Linear" size={12.5} /></button>
					</span>
				</div>
			))}
		</div>
	);
}

/** The pin is outside every zone of the product (the server's answer): a rose notice, no price. */
const ZoneOut = ({ side, waLink }: { side: 'from' | 'to'; waLink: string | null }) => (
	<p className="zone-out" role="alert">
		<Ic n="Location" size={14.5} />
		<span><b>{side === 'from' ? T.zoneNoPickup : T.zoneNoDrop}</b> {T.zoneArea}{waLink && <> {T.askOnPre} <a href={waLink} target="_blank" rel="noreferrer">WhatsApp</a>{T.askOnPost}</>}</span>
	</p>
);
/** Owner, 31 Dec (same identity): the booking form's date tile on the receipt: "SAT / 2 / JAN"; no date: "DATE / –". */
function DateTile({ date }: { date: string | null }) {
	if (!date) return <span className="dtile none"><small>{T.noDateTile}</small><b className="num">–</b><small>&nbsp;</small></span>;
	const [y, m, d] = date.split('-').map(Number);
	const dt = new Date(y, m - 1, d);
	const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(intlLocale(), o).format(dt).toUpperCase();
	return <span className="dtile"><small>{f({ weekday: 'short' })}</small><b className="num">{d}</b><small>{f({ month: 'short' })}</small></span>;
}
const Err = ({ children }: { children: ReactNode }) => <p className="err" role="alert"><Ic n="Danger" size={11.5} />{children}</p>; // the booking form's .ferr look

/** Car picture: the class's cover photo, else a drawing by size. */
function CarArt({ v }: { v: Pick<QuoteVehicle, 'capacity' | 'imageUrl' | 'name'> }) {
	// Owner, 30 Dec: a photo that fails (404, offline) falls back to the drawn car: never a broken image box.
	const [broken, setBroken] = useState(false);
	useEffect(() => setBroken(false), [v.imageUrl]);
	// Owner, 25 Dec (with F2): a plain car image over a panel we draw in the accent (3:2 box, as the back office).
	if (v.imageUrl && !broken) return <span className="car-pic"><img className="car-img" src={v.imageUrl} alt="" loading="lazy" onError={() => setBroken(true)} /></span>;
	const k = v.capacity <= 4 ? 'sedan' : v.capacity <= 8 ? 'van' : 'bus';
	const body = {
		sedan: 'M14 52 L26 38 Q31 32 40 32 L92 32 Q100 32 107 38 L120 48 Q134 50 136 56 L136 62 L14 62 Z',
		van: 'M10 62 L10 28 Q10 22 18 22 L104 22 Q112 22 118 30 L134 46 Q140 49 140 56 L140 62 Z',
		bus: 'M6 62 L6 24 Q6 18 14 18 L128 18 Q136 18 140 26 L146 44 Q148 48 148 54 L148 62 Z',
	}[k];
	const win = {
		sedan: 'M34 38 L42 36 L66 36 L66 47 L30 47 Z M70 36 L92 36 Q98 36 104 42 L108 47 L70 47 Z',
		van: 'M18 28 L50 28 L50 42 L18 42 Z M54 28 L86 28 L86 42 L54 42 Z M90 28 L106 28 Q110 28 114 33 L122 42 L90 42 Z',
		bus: 'M14 24 L40 24 L40 38 L14 38 Z M44 24 L70 24 L70 38 L44 38 Z M74 24 L100 24 L100 38 L74 38 Z M104 24 L128 24 Q132 24 135 30 L138 38 L104 38 Z',
	}[k];
	return (
		// Owner, 31 Dec: the built-in drawing sits on the same colour panel and in the same 3:2 box as a photo.
		<span className="car-pic drawn"><svg className="car-art" viewBox="0 0 156 76" aria-hidden>
			<ellipse cx="78" cy="68" rx="70" ry="4" fill="rgba(0,0,0,.08)" />
			<path d={body} fill="#2b2b30" /><path d={win} fill="#c9d6e2" opacity=".9" />
			<circle cx={k === 'bus' ? 32 : 38} cy="62" r="9" fill="#1d1d1f" stroke="#e9e9ec" strokeWidth="4" />
			<circle cx={k === 'bus' ? 124 : 112} cy="62" r="9" fill="#1d1d1f" stroke="#e9e9ec" strokeWidth="4" />
		</svg></span>
	);
}

// ---------------- the app ----------------
/** The server's limit for "Note for the driver" (POST /api/public/transfers: note > 500 → reasons.note too_long). */
const NOTE_MAX = 500;

export default function TransferApp() {
	const phone = useIsPhone();
	// Owner rule, 31 Dec: a main button (Next, Send, Pay) never takes 2 rows, in any language, size or width: one line,
	// and when the words are too long the font steps down a little until they fit (same height, the price never cut).
	useLayoutEffect(() => {
		const fit = () => {
			for (const el of document.querySelectorAll<HTMLElement>('.tf .btn-main')) {
				el.style.fontSize = '';
				// Too wide: the button itself overflows, or a text inside it is clipped (the phone bar cuts with "…").
				const over = () => el.scrollWidth > el.clientWidth + 1 || [...el.children].some((c) => c instanceof HTMLElement && c.scrollWidth > c.clientWidth + 1);
				if (!el.offsetParent || !over()) continue;
				let px = parseFloat(getComputedStyle(el).fontSize);
				while (over() && px > 10) { px -= 0.5; el.style.fontSize = `${px}px`; }
			}
			// The countdown (both forms, Forms' rule): ONE row. 1) the words step down 0.5 px, to 70 % at most (the clock
			// keeps its size); 2) then .tighter (no timer icon, narrower sides); 3) only then "…" (the full text in its title).
			for (const bar of document.querySelectorAll<HTMLElement>('.tf .hold:not(.hold-x)')) {
				const l = bar.querySelector<HTMLElement>('.hold-l');
				bar.classList.remove('tighter');
				if (!l || !bar.offsetParent) continue;
				l.style.fontSize = '';
				const over = () => l.scrollWidth > l.clientWidth + 1 || bar.scrollWidth > bar.clientWidth + 1;
				if (!over()) continue;
				const base = parseFloat(getComputedStyle(l).fontSize);
				let px = base;
				while (over() && px - 0.5 >= base * 0.7) { px -= 0.5; l.style.fontSize = `${px}px`; }
				if (over()) bar.classList.add('tighter');
			}
		};
		fit();
		void document.fonts?.ready.then(fit);
		window.addEventListener('resize', fit);
		return () => window.removeEventListener('resize', fit);
	});
	// Owner, 26 Dec: the provider under the brand ("by …"): the workspace's company name.
	const provider = useProvider();
	// The saved trip of a paid booking, kept in memory for the "Booked" page once it left sessionStorage.
	const paidSaved = useRef<Saved | null>(null);
	useEffect(() => {
		const show = (e: PageTransitionEvent) => {
			let finished = false;
			try { finished = sessionStorage.getItem(DONE_KEY) === '1'; } catch { /* ignore */ }
			if (e.persisted && finished) location.reload();
		};
		window.addEventListener('pageshow', show);
		return () => window.removeEventListener('pageshow', show);
	}, []);
	// Owner, 25 Dec: the receipt and the map under it stay in view together. Taller than the window: the column
	// scrolls with the page until its bottom shows, then stays (as the booking form's receipt), so the map never
	// slides under the receipt.
	const [sideTop, setSideTop] = useState<number | null>(null);
	const sideObs = useRef<ResizeObserver | null>(null);
	const sideRef = useCallback((el: HTMLDivElement | null) => {
		sideObs.current?.disconnect();
		if (!el) return;
		const check = () => {
			const kids = [...el.children] as HTMLElement[];
			const gap = parseFloat(getComputedStyle(el).rowGap) || 0;
			const h = kids.reduce((n, k) => n + k.offsetHeight, 0) + gap * Math.max(0, kids.length - 1);
			// The sticky top in px (CSS keeps it in scroll-margin-top, resolved; `top` may hold our own inline value).
			const base = parseFloat(getComputedStyle(el).scrollMarginTop) || 86;
			setSideTop(h > window.innerHeight - base - 16 ? Math.round(window.innerHeight - h - 16) : null);
		};
		const ro = new ResizeObserver(check);
		for (const k of el.children) ro.observe(k);
		window.addEventListener('resize', check);
		sideObs.current = { disconnect: () => { ro.disconnect(); window.removeEventListener('resize', check); } } as ResizeObserver;
		check();
	}, []);
	const arrival = useRef<Arrival>({ brand: null, channel: {} });
	const [load, setLoad] = useState<{ status: 'loading' } | Awaited<ReturnType<typeof getSettings>>>({ status: 'loading' });
	const holdLive = useRef(false); // the client's hold is active (set where the hold is read, below)
	// Owner, 30 Dec (design/form-off): the next call the client starts that is refused (410) shows the "off" page.
	useEffect(() => {
		// Owner, 30 Dec: while the client's hold is active, a refused side call (quote refresh, promo check) keeps the last
		// data: they can finish (the server still takes their request). A refused new hold or request switches the page;
		// so does any refused call once the hold has ended.
		onFormOff((off, from) => {
			if (from === 'side' && holdLive.current) return;
			if (off.appearance) applyLook({ ...parseLook(off.appearance), ...devLook() }, arrival.current.brand ?? null);
			setLoad({ status: 'off', off });
		});
		return () => onFormOff(null);
	}, []);
	const s = load.status === 'ok' ? load.settings : null;
	const waLink = waLinkOf(s?.helpWhatsapp);
	const [step, setStep] = useState<Step>(1);
	// Reload keeps the step: the step to check once the prices are back (restored or reached with the browser's
	// back / forward), the saved hold to resume, and whether the trip may be saved yet (after the first load).
	const restoreTo = useRef<1 | 2 | 3 | null>(null);
	const [holdResume, setHoldResume] = useState<HoldResume | null>(null);
	const draftOn = useRef(false);
	const draftHasHold = useRef(false);
	const lastHold = useRef<HoldResume | null>(null); // kept after the hold ended, so a reload shows "time is over" (no new hold)
	const [trip, setTrip] = useState<Trip>({ type: 'airport', round: false, from: null, to: null, date: null, time: null, retDate: null, retTime: null, flight: '', retFlight: '', adults: 2, children: 0, bags: 0, golfBags: 0 });
	const [pop, setPop] = useState<'' | 'pd' | 'pt' | 'rd' | 'rt'>('');
	// Owner, 30 Dec: a golf day is one day: the return is on the pickup date (only its time is chosen), also for an old
	// saved trip with another return date.
	const golfDay = trip.type === 'golf' && trip.round;
	const retDateOf = golfDay ? trip.date : trip.retDate;
	// Owner, 30 Dec (maps): Google's places are never shown on the OpenStreetMap map. On OpenStreetMap (no key, or Google
	// dropped in this visit), an address picked from Google keeps its name; its Google pin goes, the client drops it again.
	const mapsOn = useMapsMode(false);
	useEffect(() => {
		if (mapsOn !== false) return;
		const strip = (p: PlaceValue | null): PlaceValue | null => (p?.kind === 'address' && p.placeId ? { ...p, lat: undefined, lng: undefined, placeId: undefined, sub: T.address } : p);
		setTrip((t) => { const f = strip(t.from), to = strip(t.to); return f === t.from && to === t.to ? t : { ...t, from: f, to }; });
	}, [mapsOn, trip.from, trip.to]);
	const [pin, setPin] = useState<'from' | 'to' | null>(null);
	const [tried, setTried] = useState(false);
	const [quote, setQuote] = useState<{ q: Quote; key: string; trip: string } | null>(null);
	const [quoteBusy, setQuoteBusy] = useState(false);
	const [quoteFailed, setQuoteFailed] = useState(false);
	const [quoteNonce, setQuoteNonce] = useState(0);
	const [coverBroken, setCoverBroken] = useState(false); // the product's cover photo failed: no photo block // asks again for the same trip (the hold's price moved)
	const [reasons, setReasons] = useState<Reasons>({});
	// The server's flight reasons (hold / request), kept apart: shown on the field at step 1 until the client edits it.
	const [flightSrv, setFlightSrv] = useState<{ flight?: string; returnFlight?: string }>({});
	// The zone check of each address end: "type|lat|lng" → inside (the server's answer; missing = not known yet).
	const [zoneOk, setZoneOk] = useState<Record<string, boolean>>({});
	// The zone's name per checked pin (for the receipt's "Zone extra · Palmeraie" line).
	const [zoneName, setZoneName] = useState<Record<string, string | null>>({});
	// The transfer product of the link (?p=slug): its kind, its zones, and (golf) its one fixed price.
	const [product, setProduct] = useState<TransferProduct | null>(null);
	// Owner, 31 Dec: the product decides the trip type; a link without a (known) product shows a calm page, no form.
	const [noProd, setNoProd] = useState(false);
	const [carId, setCarId] = useState<string | null>(null);
	const [extras, setExtras] = useState<Record<string, number>>({});
	// Owner, 30 Dec: no Language field any more: the request sends the form's language. email2 = "Confirm email address"
	// (checked here only, never sent).
	const [who, setWho] = useState({ name: '', country: 'MA', number: '', email: '', email2: '', note: '', noteOn: false, website: '' });
	const [sending, setSending] = useState(false);
	const [sendErr, setSendErr] = useState<string | null>(null);
	const [sent, setSent] = useState<SendResult | null>(null);
	// Owner, 30 Dec: "select nothing": no deposit / full and no way to pay until the client picks (payTried = Pay pressed).
	const [choice, setChoice] = useState<PayChoice | null>(null);
	const [payTried, setPayTried] = useState(false);
	// Batch 17: the promo code (checked again when the trip, the car or the email changes; the server checks it on send).
	const [promo, setPromo] = useState<Promo | null>(null);
	const [promoErr, setPromoErr] = useState<PromoError | null>(null);
	// Back from Stripe: the "Booked" wait page, or "Payment cancelled" on step 3 (the trip kept).
	const [back, setBack] = useState<{ kind: 'paid'; ref: string; state: 'wait' | 'ok' | 'late' | 'failed' } | { kind: 'cancelled'; ref: string } | { kind: 'other'; ref: string; ok: boolean } | null>(null);
	const startedAt = useRef(new Date().toISOString());
	// Owner, 26 Dec (as the booking form): the phone's "View details" sheet with the whole receipt.
	const [sheet, setSheet] = useState(false);
	// Owner, 31 Dec (as the booking form's EditSheet): "Edit" on step 3 opens the trip or the car in a dialog ON THE SPOT.
	// It works on the live form, from a snapshot: Cancel / X / Esc put the snapshot back; Save checks, waits for the fresh
	// quote, goes on to the cars when the chosen one no longer fits, then closes. The hold and the saved draft stay as they
	// were while it is open (no new hold, nothing saved half-way).
	type EditSnap = { trip: Trip; carId: string | null; extras: Record<string, number>; tried: boolean; clean: Partial<Record<keyof Trip, true>>; carTried: boolean; flightSrv: { flight?: string; returnFlight?: string } };
	const [edit, setEdit] = useState<{ kind: 'trip' | 'car'; snap: EditSnap; saving: boolean; carGone: boolean } | null>(null);
	const editBack = useRef<HTMLElement | null>(null);
	const editBox = useRef<HTMLDivElement>(null);
	// The final page's Copy button, as the booking form's.
	const [copied, setCopied] = useState(false);
	useEffect(() => {
		if (!sheet) return;
		const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setSheet(false); };
		document.addEventListener('keydown', k);
		const html = document.documentElement, before = html.style.overflow;
		html.style.overflow = 'hidden';
		return () => { document.removeEventListener('keydown', k); html.style.overflow = before; };
	}, [sheet]);
	// Dev only: ?mock_loading=1 keeps the loading screen (to look at it).
	const [holdLoad, setHoldLoad] = useState(false);
	useEffect(() => { if (import.meta.env.DEV && new URLSearchParams(location.search).has('mock_loading')) setHoldLoad(true); }, []);
	// Dev only: open a state straight from the URL (?mock_ui=step2 | step3 | success | note), for checks and
	// screenshots, as on the booking form: a trip to a riad in 3 days at 14:30 is filled in first.
	const devPaidBack = useRef(typeof location !== 'undefined' && new URLSearchParams(location.search).has('paid'));
	useEffect(() => {
		if (!import.meta.env.DEV || load.status !== 'ok' || devPaidBack.current) return; // back from the payment: its own page
		const m = (new URLSearchParams(location.search).get('mock_ui') ?? '').split(',').filter(Boolean);
		if (!m.length) return;
		const day = new Date(Date.now() + 3 * 864e5).toLocaleDateString('en-CA', { timeZone: 'Africa/Casablanca' });
		setTrip((t) => ({ ...t, to: t.to ?? { kind: 'address', label: 'Riad Dar Sara', sub: 'Derb Sidi Bouloukat, Medina', lat: 31.6258, lng: -7.9891 }, from: t.from ?? { kind: 'address', label: 'Riad Dar Sara', sub: 'Derb Sidi Bouloukat, Medina', lat: 31.6258, lng: -7.9891 }, date: day, time: '14:30', flight: 'AT 811' }));
		if (m.includes('step2')) setStep(2);
		if (m.includes('step3')) { setStep(3); setCarId((c) => c ?? 'vc-sedan'); } // dev only: step 3 needs a car; no payment choice is made
		if (m.includes('note')) setWho((w) => ({ ...w, noteOn: true, note: 'We have a folding wheelchair and a surfboard. Please call us when you arrive.' }));
		if (m.includes('success')) { setSent({ reference: 'AW-7K3Q9', returnReference: null, payment: null }); setStep('done'); }
	}, [load.status]); // eslint-disable-line react-hooks/exhaustive-deps
	// Owner, 26 Dec: the interface language. English on the server; right after mount: ?lang=, else this visit's
	// choice, else the browser's language when we have it, else English.
	const [uiLang, setUiLangState] = useState<UiLang>('en');
	const changeLang = useCallback((l: UiLang) => {
		setUiLang(l);
		setUiLangState(l);
		try { sessionStorage.setItem(LANG_KEY, l); } catch { /* storage blocked: this page only */ }
		try { const u = new URL(location.href); if (l === 'en') u.searchParams.delete('lang'); else u.searchParams.set('lang', l); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } catch { /* ignore */ }
	}, []);
	useEffect(() => { const l = startLang(); if (l !== 'en') changeLang(l); }, [changeLang]);
	// Once the settings (or the form-off page) say which languages are on: a language that is off falls back (the
	// start order again, among those on). Missing or empty list = all four.
	const langOptions = useMemo(() => { const l = langsOn(load.status === 'ok' ? load.settings.languages : load.status === 'off' ? load.off.languages : null); return l.length ? l : [...UI_LANGS]; }, [load]);
	useEffect(() => { if (!langOptions.includes(uiLang)) changeLang(startLang(langOptions)); }, [langOptions, uiLang, changeLang]);
	useEffect(() => { const h = document.documentElement; h.lang = uiLang; h.dir = uiLang === 'ar' ? 'rtl' : 'ltr'; }, [uiLang]);

	// Load the settings (brand + channel from the link).
	useEffect(() => {
		arrival.current = captureArrival();
		setWho((w) => ({ ...w, country: detectCountry() }));
		const saved = readSaved();
		try { sessionStorage.removeItem(DONE_KEY); } catch { /* ignore */ }
		const ret = readBack(saved?.refs.reference ?? null);
		const slug = ((new URLSearchParams(location.search).get('p') ?? '').trim() || (import.meta.env.DEV && new URLSearchParams(location.search).has('mock_ui') ? 'marrakech-airport-hotel' : '')).slice(0, 120); // dev states: the airport product
		Promise.all([getSettings(arrival.current.brand), slug ? getProduct(arrival.current.brand, slug) : Promise.resolve(null)]).then(([r, found]) => {
			draftOn.current = true;
			if (found === 'error' && r.status === 'ok') { setLoad({ status: 'error' }); return; } // the product could not be loaded: Try again
			// A product whose kind the form has no type for (or that is off in the settings) is skipped: the form as today.
			const prod = found && found !== 'error' && KIND_TYPE[found.kind] ? found : null;
			setProduct(prod);
			setLoad(r);
			if (r.status === 'off' && r.off.appearance) applyLook({ ...parseLook(r.off.appearance), ...devLook() }, arrival.current.brand ?? null);
			if (r.status !== 'ok') return;
			// Batch 16c: the brand's look (accent, size, font) on the page, and kept for the next visit (no flash).
			const sx = r.settings as TransferSettings & { formSettings?: { appearance?: unknown } };
			applyLook({ ...parseLook(sx.appearance ?? sx.formSettings?.appearance), ...devLook() }, arrival.current.brand ?? null);
			if (!prod) { setNoProd(true); return; }
			// The product decides the type and whether a return exists (an old saved trip or ?type link never changes it).
			const fitTrip = (t: Trip): Trip => { const type = KIND_TYPE[prod.kind]; const base = t.type === type ? t : { ...t, type, ...endsFor(type, r.settings, prod), flight: '', retFlight: '' }; return prod.roundTripOnly || prod.kind === 'GOLF' ? { ...base, round: true } : prod.roundTripOn === false || !r.settings.roundTrip ? { ...base, round: false, retDate: null, retTime: null, retFlight: '' } : base; };
			// Coming back from Stripe with our saved trip: put it back (the quote is asked again for the summary).
			if (ret && saved && saved.refs.reference === ret.ref) {
				// Owner, 30 Dec: one count: a trip saved with children keeps the total as passengers.
				setTrip(fitTrip({ ...saved.trip, adults: (saved.trip.adults ?? 0) + (saved.trip.children ?? 0) || 2, children: 0 }));
				setCarId(saved.carId);
				preselected.current = true; // the saved choice is the client's: no preselect
				setExtras(saved.extras);
				{ const { lang: _old, ...sw } = saved.who; void _old; setWho((w) => ({ ...w, ...sw, email2: sw.email })); } // the email was confirmed when it was saved
				if (saved.promo) setPromo(saved.promo);
				setChoice(saved.choice);
			} else if (!ret && (() => {
				// Reload keeps the step: the trip saved in this tab for this brand + product (dev mock_ui: never).
				const d = import.meta.env.DEV && new URLSearchParams(location.search).has('mock_ui') ? null : readDraft(draftKey(arrival.current.brand, slug));
				if (!d) return false;
				setTrip(fitTrip({ ...d.trip, adults: (d.trip.adults ?? 0) + (d.trip.children ?? 0) || 2, children: 0 }));
				setCarId(d.carId);
				preselected.current = true; // the saved choice is the client's
				setExtras(d.extras ?? {});
				setWho((w) => ({ ...w, ...d.who }));
				setPromo(d.promo ?? null);
				setChoice(d.choice);
				setMethod(d.method ?? null);
				if (d.heldPay && d.heldPay.expiresAt > Date.now() + 15_000) heldPay.current = d.heldPay;
				setHoldResume(d.hold ?? null);
				lastHold.current = d.hold ?? null;
				const to = urlStep();
				if (to > 1) { restoreTo.current = to; setStep(to); }
				return true;
			})()) {
				/* restored */
			} else {
				// Golf (roundTripOnly): always a round trip; roundTripOn false: one way only; else one way at the start (the switch).
				const t = KIND_TYPE[prod.kind];
				setTrip((x) => fitTrip({ ...x, type: t, ...endsFor(t, r.settings, prod), round: false }));
			}
			if (!ret && restoreTo.current === null && urlStep() > 1) setUrlStep(null, false); // ?step= without a saved trip: step 1
			if (ret?.kind === 'other') {
				setBack(ret);
				setSent({ reference: ret.ref, returnReference: null, payment: null });
				setStep('done');
			} else if (ret?.kind === 'paid') {
				setBack({ kind: 'paid', ref: ret.ref, state: 'wait' });
				// The trip is on screen now: nothing of it stays saved (Back or a reload starts an empty form).
				paidSaved.current = saved && saved.refs.reference === ret.ref ? saved : null;
				try { sessionStorage.removeItem(PAY_KEY); sessionStorage.setItem(DONE_KEY, '1'); } catch { /* ignore */ }
				setSent(saved && saved.refs.reference === ret.ref ? { ...saved.refs, payment: null } : { reference: ret.ref, returnReference: null, payment: null });
				setStep('done');
			} else if (ret?.kind === 'cancelled') {
				// Free the held seats now; the client can pay again from step 3.
				void cancelPayment(ret.ref, ret.token);
				setBack({ kind: 'cancelled', ref: ret.ref });
				setStep(saved && saved.refs.reference === ret.ref ? 3 : 1);
				setUrlStep(saved && saved.refs.reference === ret.ref ? 3 : null, false);
				sessionStorage.removeItem(PAY_KEY);
			}
		});
	}, []);

	// "Booked": wait for Stripe's webhook to confirm (every 2 s, about 1 minute), then say so.
	const backRef = back?.kind === 'paid' && back.state === 'wait' ? back.ref : null;
	useEffect(() => {
		if (!backRef) return;
		let live = true, n = 0;
		const tick = () => {
			n += 1;
			getPaymentStatus(backRef).then(
				(r) => {
					if (!live) return;
					if (r.status === 'CONFIRMED') { setBack({ kind: 'paid', ref: backRef, state: 'ok' }); sessionStorage.removeItem(PAY_KEY); }
					else if (r.status === 'CANCELLED') setBack({ kind: 'paid', ref: backRef, state: 'failed' });
					else if (n >= 30) setBack({ kind: 'paid', ref: backRef, state: 'late' });
					else setTimeout(tick, 2000);
				},
				() => { if (live) { if (n >= 30) setBack({ kind: 'paid', ref: backRef, state: 'late' }); else setTimeout(tick, 2000); } }
			);
		};
		tick();
		return () => { live = false; };
	}, [backRef]);

	// Owner rule, 31 Dec (same on both forms): a change that empties other choices (a new date empties the return
	// date, an earlier pickup the return time, another trip type the places) shows no "choose …" for them until the next
	// click on Next, also after an earlier failed Next. A field the client empties alone keeps the normal rule.
	const [clean, setClean] = useState<Partial<Record<keyof Trip, true>>>({});
	const set = (c: Partial<Trip>) => {
		const keys = Object.keys(c) as (keyof Trip)[];
		const empty = (k: keyof Trip) => c[k] === null || c[k] === '';
		if (keys.some((k) => !empty(k))) setClean((x) => { const n = { ...x }; for (const k of keys) { if (empty(k)) n[k] = true; else delete n[k]; } return n; });
		setTrip((t) => ({ ...t, ...c }));
	};
	const today = s?.window.today ?? new Date().toISOString().slice(0, 10);
	const maxDay = s ? addDays(today, Math.round(s.window.maxMonthsAhead * 30.4)) : today;
	const hours = s?.window.serviceHours ?? { from: '00:00', to: '23:59' };
	const atAirport = trip.type === 'airport' && trip.from?.kind === 'airport'; // pickup AT the airport (arrival)
	// Owner, 30 Dec (flight on step 1): a leg whose pickup is an airport in Morocco gets a flight number field, whatever
	// the trip type: an airport of the settings, a Google result typed "airport", or a point within about 2 km of one.
	const airportPickup = (p: PlaceValue | null): boolean => {
		if (!p) return false;
		if (p.kind === 'airport' || p.airport) return true;
		if (p.kind !== 'address' || p.placeId || p.lat == null || p.lng == null || !s) return false; // Google results: by their type only
		return s.airports.some((a) => kmBetween(a, { lat: p.lat!, lng: p.lng! }) <= 2);
	};
	const outFlightOn = airportPickup(trip.from);
	const retFlightOn = trip.round && !(trip.type === 'golf') && airportPickup(trip.to); // golf: the return starts at the course

	// ---- zones: ask the server as soon as an address has its pin (before the date is chosen) ----
	// Only with a product that has zones (zones-contract §3b), on the ends its kind checks; else the quote decides.
	const zoneKey = (k: 'from' | 'to') => { const p = trip[k]; return product?.zones && zoneSides(product.kind).includes(k) && p?.kind === 'address' && pinned(p) ? `${product.slug}|${p.lat!.toFixed(6)}|${p.lng!.toFixed(6)}` : null; };
	const zk = { from: zoneKey('from'), to: zoneKey('to') };
	useEffect(() => {
		if (!s) return;
		let live = true;
		for (const k of ['from', 'to'] as const) {
			const key = zk[k], p = trip[k];
			if (!key || key in zoneOk || !p) continue;
			void checkZone(arrival.current.brand, product!.slug, { lat: p.lat!, lng: p.lng! }).then((r) => {
				if (live && r) { setZoneOk((m) => ({ ...m, [key]: r.served })); setZoneName((m) => ({ ...m, [key]: r.zone ? r.zone.name ?? (r.zone.radiusKm ? T.upToKm(r.zone.radiusKm) : null) : null })); }
			});
		}
		return () => { live = false; };
	}, [s, zk.from, zk.to]); // eslint-disable-line react-hooks/exhaustive-deps
	const outside = { from: (!!zk.from && zoneOk[zk.from] === false) || (trip.from?.kind === 'address' && reasons.from === 'outside_area'), to: (!!zk.to && zoneOk[zk.to] === false) || (trip.to?.kind === 'address' && reasons.to === 'outside_area') };
	const anyOutside = outside.from || outside.to;

	// ---- the quote body, when step 1 is complete (none while a place is outside the zones: no price) ----
	const body = useMemo<QuoteBody | null>(() => {
		if (!s || !pinned(trip.from) || !pinned(trip.to) || !trip.date || !trip.time) return null;
		if ((zk.from && zoneOk[zk.from] === false) || (zk.to && zoneOk[zk.to] === false)) return null;
		if (trip.round && (!retDateOf || !trip.retTime)) return null;
		return {
			type: trip.type,
			tripType: trip.round ? 'roundTrip' : 'oneWay',
			from: endOf(trip.from!),
			to: endOf(trip.to!),
			pickup: { date: trip.date, time: trip.time },
			...(trip.round ? { return: { date: retDateOf!, time: trip.retTime! } } : {}),
			adults: trip.adults,
			children: trip.children,
			// Owner, 26 Dec: bags are optional (step 2): nothing is sent until the visitor adds some.
			bags: trip.bags || null,
			golfBags: trip.type === 'golf' && trip.golfBags ? trip.golfBags : null,
			extras: Object.entries(extras).filter(([, q]) => q > 0).map(([id, quantity]) => ({ id, quantity })),
			...(product ? { productSlug: product.slug } : {}),
		};
	}, [s, trip, extras, zoneOk, product]); // eslint-disable-line react-hooks/exhaustive-deps
	const bodyKey = body ? JSON.stringify(body) : '';
	// The trip without the extras: changing an extra keeps the cars on screen while the new total loads.
	const tripKey = body ? JSON.stringify({ ...body, extras: [] }) : '';

	// Ask the server for prices (debounced). The answer is for the trip as it was when asked.
	useEffect(() => {
		if (!body || load.status !== 'ok') return;
		let live = true;
		setQuoteBusy(true);
		const t = setTimeout(() => {
			getQuote(arrival.current.brand, body)
				.then((r) => {
					if (!live) return;
					setQuoteFailed(false);
					if (r.ok) { setQuote({ q: r.quote, key: bodyKey, trip: tripKey }); setReasons({}); } else { setQuote(null); setReasons(r.reasons); }
				})
				.catch(() => live && setQuoteFailed(true))
				.finally(() => live && setQuoteBusy(false));
		}, 350);
		return () => { live = false; clearTimeout(t); };
	}, [bodyKey, quoteNonce]); // eslint-disable-line react-hooks/exhaustive-deps

	const q = quote && quote.trip === tripKey ? quote.q : null;
	// Owner, 31 Dec (min passengers: "the list follows the number of people at once"): while the quote for a new number
	// of passengers or bags loads, the last quote of the SAME trip stays on screen (car prices don't depend on the number
	// of people); which cars fit is worked out again from the new numbers.
	const looseKey = body ? JSON.stringify({ ...body, extras: [], adults: 0, children: 0, bags: 0, golfBags: 0 }) : '';
	const lastQ = useRef<{ key: string; q: Quote } | null>(null);
	if (q) lastQ.current = { key: looseKey, q };
	const qv = q ?? (lastQ.current && lastQ.current.key === looseKey ? lastQ.current.q : null);
	const qStale = !q && !!qv;
	// Owner, 31 Dec (real roads): the road between the two ends, asked as soon as both have a place (no date, time or car
	// needed). An older answer never replaces a newer one; swapping the ends asks again. No road (an estimate, an error,
	// slow or off): the map shows the two pins only, never a straight line. The quote's own road is used when the route
	// call gave none.
	const roadKey = pinned(trip.from) && pinned(trip.to) ? JSON.stringify({ type: trip.type, from: endOf(trip.from!), to: endOf(trip.to!) }) : null;
	const [road, setRoad] = useState<{ key: string; pts: [number, number][] | null; wait: boolean; minutes?: number; km?: number } | null>(null);
	const onStep1 = useRef(true);
	onStep1.current = step === 1;
	useEffect(() => {
		if (!roadKey) { setRoad(null); return; }
		let live = true;
		setRoad({ key: roadKey, pts: null, wait: true });
		let again: ReturnType<typeof setTimeout> | undefined;
		// Backend (e71a2e2): an answer without a road while the road service is busy: ask ONCE more after ~3 s, then pins only.
		// Pilot, 31 Dec: no road at the 2nd ask either = pins only, then ONE quiet last ask after ~15 s (OSRM's pause) while
		// the client is still on step 1. Every answer's km / minutes are kept (the newest wins), road or not.
		const ask = (n: 0 | 1 | 2) => void getRoad(arrival.current.brand, JSON.parse(roadKey)).then((r) => {
			if (!live) return;
			const pts0 = r?.geometry ? decodePolyline(r.geometry) : null, pts = pts0 && pts0.length > 1 ? pts0 : null;
			if (r && !pts && n === 0) { again = setTimeout(() => ask(1), 3000); return; }
			setRoad((cur) => (cur && cur.key === roadKey ? { key: roadKey, pts: pts ?? cur.pts, wait: false, minutes: r?.minutes || cur.minutes, km: r?.km || cur.km } : cur));
			if (r && !pts && n === 1) again = setTimeout(() => { if (onStep1.current) ask(2); }, 15000);
		});
		const t = setTimeout(() => ask(0), 250);
		return () => { live = false; clearTimeout(t); clearTimeout(again); };
	}, [roadKey]);
	const quoteRoad = useMemo(() => { const g = q?.route.outbound.geometry; const p = g ? decodePolyline(g) : null; return p && p.length > 1 ? p : null; }, [q]);
	const roadNow = road && road.key === roadKey ? road : null;
	const roadPts = roadNow ? (roadNow.pts ?? (roadNow.wait ? null : quoteRoad)) : null;
	const roadWait = !!roadNow?.wait && !quoteRoad;
	const qFresh = quote?.key === bodyKey; // false while a new total (extras) is loading
	// Owner, 31 Dec (min passengers): a car under its minimum is hidden, at once (the next quote leaves it out too).
	// The minimum comes from the quote, else the settings / the product's car; none sent = no rule.
	const minOf = (v: QuoteVehicle) => v.minCapacity ?? product?.cars?.find((c) => c.vehicleClassId === v.vehicleClassId)?.minCapacity ?? s?.vehicleClasses.find((c) => c.id === v.vehicleClassId)?.minCapacity ?? null;
	const peopleNow = trip.adults + trip.children;
	const bagsNow = trip.bags + (trip.type === 'golf' ? trip.golfBags : 0);
	const fitsNow = (v: QuoteVehicle) => (qStale ? peopleNow <= v.capacity && (v.maxBags == null || bagsNow <= v.maxBags) : v.fits);
	const fitting = qv?.vehicles.filter((v) => fitsNow(v) && !(minOf(v) != null && peopleNow < minOf(v)!)) ?? [];
	// No car left only because of a minimum: "This trip is for {n} people or more."
	const minNeeded = !qv || fitting.length ? null : (qv.minPeopleNeeded != null && peopleNow < qv.minPeopleNeeded ? qv.minPeopleNeeded : null) ?? (() => { const b = qv.vehicles.filter((v) => minOf(v) != null && peopleNow < minOf(v)! && peopleNow <= v.capacity); return b.length ? Math.min(...b.map((v) => minOf(v)!)) : null; })();
	// Owner, 30 Dec: "the client picks". A car too small for the passengers or the bags is hidden, and a chosen car
	// that no longer fits (or is gone from the list) is cleared: NO car is chosen, the form never picks another one by
	// itself. Only a new visitor's first list preselects the best car, once (never after a reload or a return from
	// the payment page, where the saved choice is put back).
	const carPick = qv?.vehicles.find((v) => v.vehicleClassId === carId) ?? null;
	const car = carPick && fitting.includes(carPick) ? carPick : null;
	const preselected = useRef(false);
	const [carTried, setCarTried] = useState(false); // Next on step 2 without a car: "Choose a car" at the cars
	useEffect(() => {
		if (!q) return;
		// No "Choose a car" until the client presses Next again (owner: no error before Next).
		if (carId && !car) { setCarId(null); setCarTried(false); return; }
		// Owner, 30 Dec ("select nothing"): no car is ever chosen for the client, also when only one fits.
		preselected.current = true;
	}, [q, carId, car]);
	// ---- batch 11: pay now (Stripe) when the rule allows it; else "Send request" as before ----
	const rule = s?.payment ?? null;
	const ruleDeposit = (t: number) => (!rule || rule.depositType === 'none' ? null : rule.depositType === 'fixed' ? Math.min(t, rule.depositValue ?? 0) : Math.round(t * (rule.depositValue ?? 0)) / 100);
	// Batch 17: with a promo, the deposit is worked out on the total after it.
	const payNow = car ? (promo ? { deposit: ruleDeposit(afterPromo(car.price.total, promo)), full: afterPromo(car.price.total, promo) } : car.price.payNow ?? { deposit: ruleDeposit(car.price.total), full: car.price.total }) : null;
	const pay = !!(rule?.available && rule.depositType !== 'none' && payNow && payNow.deposit != null);
	const fullOk = pay && !!rule?.allowFullPayment && payNow!.full > payNow!.deposit!;
	// Only one possible amount (no full price): that is information, not a choice. Two: the client's pick, or none.
	const payChoice: PayChoice | null = !pay ? null : fullOk ? choice : 'deposit';
	const amountNow = pay && payChoice ? (payChoice === 'full' ? payNow!.full : payNow!.deposit!) : null;
	// Owner, 26 Dec (design/transfer-hold-pay/contract.md): the booking form's hold on the last step, when the client
	// pays online: the car, the price, the trip and the promo are held; any change of them makes a new hold.
	const holdMinutes = rule?.holdMinutes ?? 15;
	const holdOnLive = step === 3 && pay && !!car && !!body;
	const frozenOn = useRef(holdOnLive);
	if (!edit) frozenOn.current = holdOnLive;
	const holdOn = edit ? frozenOn.current : holdOnLive; // edit dialog open: the hold stays as it was
	// Owner, 30 Dec (form off): the hold is for the trip and the car only, never the promo code. The server keeps the
	// price without the promo and checks the code again with the request, so a code applied while the hold runs needs
	// no new hold (a new hold is refused once the form is off; the client with an active hold must be able to finish).
	const holdBodyLive = useMemo(() => (holdOn && body && car ? { ...body, vehicleClassId: car.vehicleClassId } : null), [holdOn, body, car?.vehicleClassId]); // eslint-disable-line react-hooks/exhaustive-deps
	const frozenBody = useRef(holdBodyLive);
	if (!edit) frozenBody.current = holdBodyLive;
	const holdBody = edit ? frozenBody.current : holdBodyLive;
	const hold = useHold({ on: holdOn, brandId: arrival.current.brand ?? '', body: holdBody, minutes: holdMinutes, resume: holdResume, keepOnLeave: () => draftHasHold.current });
	// A flight reason from the server (hold or request): back to step 1, the error on the field (pilot, 31 Dec).
	const flightBack = (r: Record<string, string | undefined>) => {
		if (!r.flight && !r.returnFlight) return false;
		setFlightSrv({ ...(r.flight ? { flight: reasonText('flight', r.flight, s) } : {}), ...(r.returnFlight ? { returnFlight: reasonText('returnFlight', r.returnFlight, s) } : {}) });
		setTried(true); setClean({}); go(1);
		requestAnimationFrame(() => document.querySelector('.flight .bad, .flight .err')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
		return true;
	};
	useEffect(() => { if (hold.state.s === 'invalid') flightBack(hold.state.reasons); }, [hold.state]); // eslint-disable-line react-hooks/exhaustive-deps
	holdLive.current = hold.state.s === 'active';
	// The hold line: a rose box above the receipt (desktop and the "View details" sheet), above the Pay bar (phone).
	const holdLine = (up: boolean, className = '') => step === 3 && pay && <HoldBar state={hold.state} left={hold.left} minutes={holdMinutes} onAgain={hold.again} className={className} up={up} />;
	// Pay waits for an active hold ("Send request" has no hold).
	const payBlocked = pay && step === 3 && hold.state.s !== 'active';
	// Real-backend test, 26 Dec: a new hold (Hold again, a change) is priced now. When the back office changed the price
	// since the quote on screen, ask for the quote again, so the page shows what will be charged (once per hold).
	const priceChecked = useRef<string | null>(null);
	useEffect(() => {
		const st = hold.state;
		if (st.s !== 'active' || st.total == null || !car || !qFresh || priceChecked.current === st.token) return;
		priceChecked.current = st.token;
		if (Math.abs(st.total - car.price.total) > 0.005) setQuoteNonce((n) => n + 1);
	}, [hold.state, car, qFresh]);
	// Owner, 26 Dec (transfer-hold-pay contract §2): pay on this page, as the booking form (card fields, Apple Pay,
	// Google Pay), when the server gives a publishable key (or the dev mock). Else Stripe's page, as before.
	const onPage = pay && onPagePay(s);
	const [method, setMethod] = useState<PayMethod | null>(null);
	const [cardError, setCardError] = useState<string | null>(null);
	const cardRef = useRef<CardPay | null>(null), apayRef = useRef<CardPay | null>(null), gpayRef = useRef<CardPay | null>(null);
	// The card was refused for this same request: Pay again confirms the same PaymentIntent (no second booking).
	const heldPay = useRef<HeldPay | null>(null);
	// Reload keeps the step: the trip saved as the client goes (this tab, this brand + product); removed once sent.
	useEffect(() => {
		if (!draftOn.current || load.status !== 'ok' || edit) return; // the edit dialog saves nothing until Save
		const k = draftKey(arrival.current.brand, (new URLSearchParams(location.search).get('p') ?? '').trim().slice(0, 120));
		if (step === 'done') { draftHasHold.current = false; try { sessionStorage.removeItem(k); } catch { /* ignore */ } setUrlStep(null, false); return; }
		const pending = holdResume && (hold.state.s === 'off' || hold.state.s === 'holding') ? holdResume : null; // not resumed yet: keep it
		const h: HoldResume | null = hold.token && hold.key ? { token: hold.token, key: hold.key, ...(hold.converted && hold.state.s === 'active' ? { converted: true, until: hold.state.endsAt } : {}) } : hold.state.s === 'expired' ? lastHold.current : pending;
		if (hold.token) lastHold.current = h;
		const d: Draft = { v: 2, trip, carId, extras, who: { name: who.name, country: who.country, number: who.number, email: who.email, email2: who.email2, note: who.note, noteOn: who.noteOn }, choice, method, promo, step, hold: h, heldPay: heldPay.current };
		try { sessionStorage.setItem(k, JSON.stringify(d)); draftHasHold.current = !!h; } catch { draftHasHold.current = false; }
	}, [load.status, step, trip, carId, extras, who, choice, method, promo, hold.token, hold.state, cardError, holdResume, edit]); // eslint-disable-line react-hooks/exhaustive-deps
	const payInfo: PayInfo | null = onPage && payNow && pay
		? { deposit: payNow.deposit!, full: payNow.full, fullOk, choice: payChoice, now: amountNow ?? payNow.deposit!, minutes: hold.state.s === 'active' ? hold.state.minutes : holdMinutes, currency: 'EUR', before: promo && car ? car.price.total : null }
		: null;
	const walletFor = (ref: React.RefObject<CardPay | null>): Wallet => ({
		ref,
		canStart: () => { setTried3(true); setCardError(null); if (Object.keys(errs3).length) { showBad3(); return false; } if (!payPicked()) return false; return !payBlocked; },
		pay: () => send(true),
	});
	const fromPrice = fitting.length ? Math.min(...fitting.map((v) => v.price.total - v.price.extras)) : null;
	// Batch 17: check the code (Apply), and again (debounced) when the trip, the car or the email changes.
	// Final API: {code, kind, total (before the promo), email?}.
	const promoBody = (code: string): PromoCheck => ({ code, kind: 'transfer', total: car ? car.price.total : fromPrice ?? 0, ...(step === 3 && EMAIL.test(who.email.trim()) ? { email: who.email.trim() } : {}), ...(hold.token ? { holdToken: hold.token } : {}) });
	const applyPromo = async (code: string): Promise<PromoError | null> => {
		const r = await checkPromo(arrival.current.brand, promoBody(code));
		if (r.ok) { setPromo(r.promo); setPromoErr(null); return null; }
		setPromoErr(r.error);
		return r.error;
	};
	const removePromo = () => { setPromo(null); setPromoErr(null); };
	const promoKey = promo ? JSON.stringify([promo.code, car?.price.total ?? fromPrice, step === 3 && EMAIL.test(who.email.trim()) ? who.email.trim().toLowerCase() : '']) : '';
	useEffect(() => {
		if (!promoKey || !promo) return;
		const code = promo.code;
		const t = setTimeout(() => {
			void checkPromo(arrival.current.brand, promoBody(code)).then((r) => {
				if (r.ok) { setPromo((p) => (p?.code === code ? r.promo : p)); return; }
				if (r.error.reason === 'failed') return; // no answer: keep it (the server checks it again on send)
				setPromo((p) => (p?.code === code ? null : p));
				setPromoErr(r.error);
			});
		}, 500);
		return () => clearTimeout(t);
	}, [promoKey]); // eslint-disable-line react-hooks/exhaustive-deps

	// ---- step 1 checks ----
	const flightOk = (f: string) => FLIGHT.test(f.trim());
	const errs1: Partial<Record<'from' | 'to' | 'date' | 'time' | 'retDate' | 'retTime' | 'flight' | 'retFlight', string>> = {};
	/** A step-1 error as shown: after a click on Next, never for a field another change has just emptied. */
	const shown1 = (k: keyof typeof errs1) => (tried && !clean[k] ? errs1[k] : undefined);
	if (!trip.from) errs1.from = T.eFrom;
	else if (!pinned(trip.from)) errs1.from = T.ePin;
	if (!trip.to) errs1.to = T.eTo;
	else if (!pinned(trip.to)) errs1.to = T.ePin;
	if (!trip.date) errs1.date = T.eDate;
	if (!trip.time) errs1.time = T.eTime;
	if (trip.round && !retDateOf) errs1.retDate = T.eRetDate;
	if (trip.round && !trip.retTime) errs1.retTime = T.eRetTime;
	else if (golfDay && trip.time && trip.retTime && trip.retTime <= trip.time) errs1.retTime = T.eRetAfter;
	// Owner, 30 Dec: a golf pickup so late that no return time is left that day: said at once, and it can't go on.
	const lastSlot = (() => { const [h, m] = hours.to.split(':').map(Number); const t = h * 60 + Math.floor(m / 15) * 15; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; })(); // the last 15-minute time
	const noReturnLeft = golfDay && !!trip.time && trip.time >= lastSlot;
	if (noReturnLeft) errs1.retTime = T.noReturnLeft;
	// Owner, 31 Dec (replaces 26 Dec): when the flight field shows, the number is REQUIRED; only empty is an error (shown
	// after Next, as every step 1 error); an unusual format stays a soft hint. A hidden field is never required.
	if (outFlightOn && !trip.flight.trim()) errs1.flight = T.eFlight;
	else if (outFlightOn && flightSrv.flight) errs1.flight = flightSrv.flight;
	if (retFlightOn && !trip.retFlight.trim()) errs1.retFlight = T.eFlight;
	else if (retFlightOn && flightSrv.returnFlight) errs1.retFlight = flightSrv.returnFlight;
	const serverErr = (k: string) => (reasons[k] ? reasonText(k, reasons[k]!, s) : null);
	const step1Ok = Object.keys(errs1).length === 0 && !anyOutside && !!q && qFresh && !Object.keys(reasons).length;

	// ---- step 3 checks ----
	const e164 = who.number.trim() ? toE164(who.country, who.number) : null;
	const errs3: Partial<Record<'name' | 'phone' | 'email' | 'email2' | 'note', string>> = {};
	if (who.name.trim().length < 2) errs3.name = T.eName;
	if (!who.number.trim()) errs3.phone = T.ePhone;
	else if (!e164) errs3.phone = T.ePhoneBad;
	if (!EMAIL.test(who.email.trim())) errs3.email = T.eEmail;
	// As the booking form: the two emails compared trimmed, ignoring case; an empty confirm also counts when the email is bad.
	if (!errs3.email && who.email2.trim().toLowerCase() !== who.email.trim().toLowerCase()) errs3.email2 = T.eEmail2;
	else if (errs3.email && !who.email2.trim()) errs3.email2 = T.eEmail2;
	const emailsMatch = !errs3.email && !errs3.email2 && who.email2.trim() !== '';
	if (who.noteOn && who.note.length > NOTE_MAX) errs3.note = T.eNoteMax(NOTE_MAX);
	const [tried3, setTried3] = useState(false);
	// The first wrong field of step 3: in view and focused (the booking form does the same).
	const showBad3 = () => requestAnimationFrame(() => { const f = document.querySelector<HTMLElement>('.det .bad, .det .err'); if (!f) return; f.scrollIntoView({ block: 'center', behavior: 'smooth' }); f.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true }); });
	// "Please type it again" after a blocked paste into the confirm field (booking form).
	const [typeAgain, setTypeAgain] = useState(false);
	const typeAgainT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const blockedPaste = (e: { preventDefault: () => void }) => { e.preventDefault(); setTypeAgain(true); clearTimeout(typeAgainT.current); typeAgainT.current = setTimeout(() => setTypeAgain(false), 3200); };
	useEffect(() => () => clearTimeout(typeAgainT.current), []);

	const go = useCallback((n: 1 | 2 | 3, push = true) => { setStep(n); setUrlStep(n, push); setPop(''); setPin(null); window.scrollTo({ top: 0 }); }, []);
	// The browser's back / forward: the step of the address (checked like a reload once the prices are back).
	useEffect(() => {
		const onPop = () => { const n = urlStep(); setStep((cur) => { if (cur === 'done') return cur; if (n > 1) restoreTo.current = n; return n; }); setPop(''); setPin(null); window.scrollTo({ top: 0 }); };
		window.addEventListener('popstate', onPop);
		return () => window.removeEventListener('popstate', onPop);
	}, []);
	// A restored step that no longer works goes back to the step where the problem is, and says it there.
	useEffect(() => {
		const to = restoreTo.current;
		if (!to || typeof step !== 'number') return;
		if (quoteFailed || Object.keys(reasons).length) { restoreTo.current = null; setTried(true); setClean({}); go(1, false); return; }
		if (!q || !qFresh) return;
		if (!step1Ok) { restoreTo.current = null; setTried(true); setClean({}); go(1, false); return; }
		if (to === 3 && !car) { restoreTo.current = null; setCarTried(true); go(2, false); return; }
		restoreTo.current = null;
	}, [q, qFresh, reasons, quoteFailed, step1Ok, car, step, go]);
	// Owner, 30 Dec: a Next press while the new price is still loading is remembered (the button shows it is busy) and
	// goes on once the price is there, or shows the error; a second press does not add a step.
	const [nextWait, setNextWait] = useState(false);
	const priceLoading = !qFresh && !quoteFailed && !Object.keys(reasons).length && (quoteBusy || !!bodyKey);
	useEffect(() => {
		if (!nextWait) return;
		if (quoteFailed || Object.keys(reasons).length) { setNextWait(false); setTried(true); setClean({}); document.querySelector('.bad, .err')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
		if (!qFresh) return;
		setNextWait(false);
		if (step === 1) { setTried(true); setClean({}); if (step1Ok) go(2); else document.querySelector('.bad, .err')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
		else if (step === 2 && car) go(3);
	}, [nextWait, qFresh, quoteFailed, reasons, step1Ok, car, step]); // eslint-disable-line react-hooks/exhaustive-deps
	const next = () => {
		if (nextWait) return; // already waiting for the price: one step only
		if ((step === 1 && !Object.keys(errs1).length && !anyOutside && priceLoading) || (step === 2 && car && !qFresh)) { setNextWait(true); return; }
		if (step === 1) { setTried(true); setClean({}); if (step1Ok) go(2); else document.querySelector('.bad, .err')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
		else if (step === 2) {
			// No car chosen: "Choose a car" at the cars; no car fits at all: the "no car fits" message (never a dead button).
			if (!car) { setCarTried(true); (document.querySelector(fitting.length ? '#s-car' : '.no-car') as HTMLElement | null)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
			else if (qFresh) go(3);
		}
		else if (step === 3) void send();
	};

	// Owner, 30 Dec: Pay without the client's own picks: say what is missing where it is (amount, then the way to pay).
	function payPicked(): boolean {
		if (!pay) return true;
		const miss = !payChoice ? 'amount' : onPage && !method ? 'way' : null;
		if (!miss) return true;
		setPayTried(true);
		requestAnimationFrame(() => (document.querySelector(miss === 'amount' ? '.ptg, .payopts, .pay-miss' : '#s-pay .pm') as HTMLElement | null)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
		return false;
	}
	async function send(fromWallet = false): Promise<boolean> {
		setTried3(true);
		setSendErr(null);
		setCardError(null);
		if (!qFresh) return false; // the new total is still loading
		// Never a hold or a payment without a car the client picked: back to the cars with "Choose a car".
		if (!car) { go(2); setCarTried(true); return false; }
		if (Object.keys(errs3).length || !body || !car) { showBad3(); return false; }
		if (!payPicked()) return false;
		// Apple Pay / Google Pay chosen: only a tap on its own button pays (as the booking form).
		const payRef = method === 'gpay' ? gpayRef : method === 'apay' ? apayRef : cardRef;
		if (onPage && method !== 'card' && !fromWallet) { setCardError(method === 'apay' ? T.payApayUse : T.payGpayUse); document.getElementById('s-pay')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return false; }
		if (onPage) {
			const msg = payRef.current ? await payRef.current.check() : T.cardNotReady;
			if (msg) { setCardError(msg); document.getElementById('s-pay')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return false; }
		}
		const req: RequestBody = {
			...body,
			vehicleClassId: car.vehicleClassId,
			// Pilot, 26 Dec: what the visitor typed always goes to the driver (trimmed, upper case), even an odd format.
			// Any trip type (Backend, 30 Dec); a hidden field's text is never sent.
			...(outFlightOn && trip.flight.trim() ? { flight: trip.flight.trim().toUpperCase() } : {}),
			...(retFlightOn && trip.retFlight.trim() ? { returnFlight: trip.retFlight.trim().toUpperCase() } : {}),
			fullName: who.name.trim(),
			phone: { country: who.country, e164: e164! },
			email: who.email.trim(),
			messaging: null,
			language: uiLang, // the form's language (the server accepts en, fr, es and ar)
			// Owner, 30 Dec (as the booking form): an unticked note box sends no note, even if text was typed before.
			note: who.noteOn ? who.note.trim() : '',
			website: who.website,
			startedAt: startedAt.current,
			channel: arrival.current.channel,
			payment: pay ? payChoice : null,
			...(promo ? { promoCode: promo.code } : {}),
			...(onPage && hold.token ? { holdToken: hold.token } : {}),
		};
		setSending(true);
		const keepTrip = (r: SendResult) => {
			const keep: Saved = { trip, carId, extras, who: { name: who.name, country: who.country, number: who.number, email: who.email, note: who.note, noteOn: who.noteOn }, choice: payChoice ?? 'deposit', refs: { reference: r.reference, returnReference: r.returnReference }, amount: r.payment?.amount ?? amountNow, promo };
			try { sessionStorage.setItem(PAY_KEY, JSON.stringify(keep)); } catch { /* storage blocked: the pages still work, without the summary */ }
		};
		try {
			const sig = JSON.stringify({ ...req, startedAt: undefined }); // the same request after a reload too (startedAt is new then)
			const h = heldPay.current;
			const r: SendResult = h && h.sig === sig && h.expiresAt > Date.now() + 15_000
				? { reference: h.reference, returnReference: h.returnReference, payment: { clientSecret: h.clientSecret, amount: h.amount, currency: 'EUR', choice: payChoice ?? 'deposit', expiresAt: '' } }
				: await (() => {
					// The last guard (owner, 30 Dec): online payment on and no amount picked by the client = never sent (the server
					// would book it without online payment, silently).
					if (pay && req.payment !== 'deposit' && req.payment !== 'full') throw { kind: 'noPick' };
					return sendRequest(arrival.current.brand, req);
				})();
			heldPay.current = null;
			if (req.holdToken) hold.done(); // the booking has the held price now (never released on leaving)
			if (onPage && r.payment?.clientSecret && payRef.current) {
				// Pay here. The way back (3-D Secure at the bank, or after paying) is this page with ?paid=REF.
				keepTrip(r);
				const backUrl = new URL(window.location.href);
				backUrl.searchParams.set('paid', r.reference);
				const billing = { name: who.name.trim(), email: who.email.trim(), phone: e164 ?? '', country: who.country };
				const msg = await payRef.current.confirm(r.payment.clientSecret, backUrl.toString(), billing, minor(r.payment.amount || amountNow || 0, 'EUR'));
				if (msg) {
					const exp = Date.parse(r.payment.expiresAt);
					heldPay.current = { sig, reference: r.reference, returnReference: r.returnReference, clientSecret: r.payment.clientSecret, amount: r.payment.amount, expiresAt: Number.isFinite(exp) ? exp : Date.now() + holdMinutes * 60_000 };
					setCardError(msg + T.cardHeld);
					document.getElementById('s-pay')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
					setSending(false);
					return false;
				}
				window.location.assign(backUrl.toString());
				return true;
			}
			if (r.payment?.checkoutUrl) {
				// Keep the trip for the way back, then go to Stripe's payment page.
				keepTrip(r);
				window.location.assign(r.payment.checkoutUrl);
				return false; // stays "sending" while the browser leaves
			}
			setSent(r);
			setBack(null);
			setStep('done');
			window.scrollTo({ top: 0 });
			setSending(false);
			return true;
		} catch (e) {
			if ((e as { kind?: string })?.kind === 'noPick') { payPicked(); setSending(false); return false; } // the last guard stopped it
			if (!isSendError(e)) setSendErr(T.sendFail);
			else if (e.kind === 'validation' && flightBack(e.reasons)) { /* back on step 1, on the field */ }
			else if (e.kind === 'validation') {
				const k = Object.keys(e.reasons)[0];
				setReasons(e.reasons);
				setSendErr(k ? `${reasonText(k, e.reasons[k]!, s)}` : T.sendCheckTrip);
			} else if (e.kind === 'rateLimited') setSendErr(T.sendTooMany(e.retryAfterSeconds ? Math.ceil(e.retryAfterSeconds / 60) : null));
			else if (e.kind === 'off') { /* the "off" page is already shown (onFormOff) */ }
			else if (e.kind === 'paymentUnavailable') setSendErr(T.sendPayUnavailable);
			else if (e.kind === 'promo') { setPromo(null); setPromoErr(e.error); setSendErr(T.sendPromoGone); }
			else if (e.kind === 'holdExpired') { hold.expire(); document.querySelector('.hold')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
			else if (e.kind === 'holdMismatch') { hold.again(); setSendErr(`${T.holdMismatchT}. ${T.holdMismatchP}`); }
			else setSendErr(T.sendFailNet);
		}
		setSending(false);
		return false;
	}

	// Owner, 30 Dec: the page footer, as the booking form's: © year · provider, then every published legal page (each
	// opens in the modal over the form). On every screen, also the final page and the "form is off" page.
	// An element, not a component made in the render: a new component type on every render (typing, the countdown)
	// unmounted the footer, so its legal links went back to empty for a moment and a legal window opened from it closed.
	const foot = <footer className="tf-foot muted">{T.footer(new Date().getFullYear(), provider?.name ?? (s?.brand.name ?? 'Atlas Wings'))}<FooterLegal brandId={arrival.current.brand} /></footer>;
	// Save waits for the fresh quote: then the cars (the chosen one no longer fits) or close.
	useEffect(() => {
		if (!edit?.saving) return;
		if (quoteFailed || Object.keys(reasons).length) { setEdit({ ...edit, saving: false }); return; }
		if (!qFresh) return;
		if (!car) { setEdit({ ...edit, kind: 'car', saving: false, carGone: edit.kind === 'trip' }); setCarTried(false); return; }
		closeEdit(false);
	}, [edit, qFresh, car, quoteFailed, reasons]); // eslint-disable-line react-hooks/exhaustive-deps
	// Esc, the focus kept inside, no page scroll behind.
	useEffect(() => {
		if (!edit) return;
		const box = editBox.current;
		box?.focus({ preventScroll: true });
		const k = (e: KeyboardEvent) => {
			if (e.key === 'Escape' && !pop) { e.preventDefault(); closeEdit(true); return; }
			if (e.key !== 'Tab' || !box) return;
			const f = [...box.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent && !x.closest('[inert]'));
			if (!f.length) return;
			const first = f[0], last = f[f.length - 1];
			if (e.shiftKey && (document.activeElement === first || document.activeElement === box)) { e.preventDefault(); last.focus(); }
			else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
		};
		document.addEventListener('keydown', k);
		const html = document.documentElement, gap = window.innerWidth - html.clientWidth;
		const old = { o: html.style.overflow, p: html.style.paddingRight };
		html.style.overflow = 'hidden'; if (gap > 0) html.style.paddingRight = `${gap}px`;
		return () => { document.removeEventListener('keydown', k); html.style.overflow = old.o; html.style.paddingRight = old.p; };
	}, [!!edit, pop]); // eslint-disable-line react-hooks/exhaustive-deps
	// ---------------- screens ----------------
	const brand = s?.brand.name ?? 'Atlas Wings';
	// Owner, 26 Dec: while the form loads, only a small spinner in the accent, in the middle of the page (no header or
	// steps), as the booking form. The no-flash script has already put the brand's accent on the page.
	if (load.status === 'loading' || holdLoad) return <div className="page-load" role="status" aria-live="polite"><span className="page-spin" aria-hidden /><span className="sr-only">{T.loading}</span></div>;
	if (load.status === 'ok' && noProd) {
		// Owner, 31 Dec: no trip type choice any more; a link without a product: the brand, one calm line, the website
		// (when known) and WhatsApp (when there is a number). No form.
		const site = load.settings.brand.websiteUrl;
		return (
			<div className="tf tf-msg">
				<Top brandId={arrival.current.brand} step={null} phone={phone} brand={brand} waLink={waLink} provider={provider} lang={{ value: uiLang, options: langOptions, onChange: (c) => { if (isUiLang(c)) changeLang(c); } }} />
				<main className="msg-page no-prod">
					<span className="done-ic"><Ic n="Car" size={39.5} /></span>
					<h1>{T.noProdT}</h1>
					<p>{T.noProdP}</p>
					<div className="msg-acts">
						{site && <a className="btn-main" href={site}>{T.noProdSite}</a>}
						{waLink && <a className={site ? 'btn-wa ghost' : 'btn-wa'} href={waLink} target="_blank" rel="noreferrer"><Ic n="Whatsapp" size={17} />{T.offWaBtn}</a>}
					</div>
				</main>
				{foot}
			</div>
		);
	}
	if (load.status !== 'ok') {
		const off = load.status === 'off' ? load.off : null;
		// Owner, 30 Dec (design/form-off): turned off = the brand's header, a title, a line and the green WhatsApp button
		// (a ready first message, with the product's name when the link has a known one). No steps, receipt or retry.
		const offWa = off?.helpWhatsapp ? `https://wa.me/${off.helpWhatsapp}?text=${encodeURIComponent(T.offWaMsg(product?.name ?? null))}` : null;
		// Owner, 30 Dec (message pages): every page that shows only a message is a full-screen column: the header on top, the
		// message in the middle of the free space, the footer at the bottom of the screen (.tf-msg).
		return (
			<div className="tf tf-msg">
				<Top brandId={off?.brand?.id ?? arrival.current.brand} logoUrl={off?.brand?.logoUrl ?? null} step={null} phone={phone} brand={off?.brand?.name ?? brand} waLink={off ? offWa : waLink} provider={provider} lang={{ value: uiLang, options: langOptions, onChange: (c) => { if (isUiLang(c)) changeLang(c); } }} />
				{off ? (
					<main className="form-off msg-page">
						<h1>{T.offT}</h1>
						<p>{offWa ? T.offP : T.offPNoWa}</p>
						{offWa && <a className="btn-wa" href={offWa} target="_blank" rel="noreferrer"><Ic n="Whatsapp" size={17} />{T.offWaBtn}</a>}
					</main>
				) : (
					<main className="msg-page msg-err">
						<span className="done-ic off"><Ic n="Danger" size={39.5} /></span>
						<h1>{load.status === 'inactive' ? T.notAvailable : T.loadFail}</h1>
						<p>{load.status === 'inactive' ? T.notAvailableText : T.loadFailText}</p>
						{load.status === 'error' ? <button type="button" className="btn-main" onClick={() => location.reload()}>{T.tryAgain}</button> : waLink && <a className="btn-main" href={waLink} target="_blank" rel="noreferrer"><Ic n="Whatsapp" size={16} />{T.writeWa}</a>}
					</main>
				)}
				{foot}
			</div>
		);
	}
	const S = s!;
	const typeMeta = TYPES.find((t) => t[0] === trip.type)!;
	// Golf product (zones-contract draft 2): ONE fixed price for the whole trip there and back; no km in the price words.
	const golfPrice = product?.kind === 'GOLF' && product.fixedPrice ? product.fixedPrice : null;
	const rtSwitch = !!product && S.roundTrip && product.kind !== 'GOLF' && !product.roundTripOnly && product.roundTripOn !== false;
	const legKm = qv?.route.outbound.km ?? null;
	const people = trip.adults + trip.children; // children is 0 now (one count); an old saved trip is folded on restore
	const bagsAll = trip.bags + (trip.type === 'golf' ? trip.golfBags : 0);
	// Owner, 26 Dec: the bags are not on the receipt.
	const peopleText = T.group(people, 0);
	const total0 = car && qFresh ? car.price.total : null;
	// Batch 17: the total after the promo (what is paid); total0 = before it (shown struck).
	const total = total0 != null ? afterPromo(total0, promo) : null;
	const fromShown = fromPrice != null ? afterPromo(fromPrice, promo) : null;
	const promoProps = { promo, err: promoErr, onApply: applyPromo, onRemove: removePromo, money: eur, disabled: sending };
	const freeUntil = q?.freeCancellationUntil ? new Date(q.freeCancellationUntil) : null;
	const freeText = freeUntil ? T.freeUntil(freeUntil.toLocaleDateString(intlLocale(), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Casablanca' }), freeUntil.toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Casablanca' })) : null;
	const near = S.serviceArea[0] ? { lat: S.serviceArea[0].lat, lng: S.serviceArea[0].lng, radiusKm: S.serviceArea[0].radiusKm } : null;
	const pt = (p: PlaceValue | null) => (pinned(p) ? { lat: p!.lat!, lng: p!.lng! } : null);

	// A plain function (called, not mounted as a component), for the same reason as `foot`.
	const route = (big?: boolean) => (
		<div className="sum-route">
			{(['from', 'to'] as const).map((k, i) => {
				const p = trip[k];
				return (
					<span key={k} className="sr">
						{i === 1 && <span className="sr-line" />}
						<i className={k === 'from' ? 'a' : 'b'} />
						<span className="two"><b className={big ? '' : 'ell'} title={p?.label}>{p?.label ?? (k === 'from' ? T.pickup : T.dropoff)}</b><small className={big ? '' : 'ell'}>{p?.sub ?? '—'}</small></span>
					</span>
				);
			})}
		</div>
	);
	const whenText = trip.date ? `${dayText(trip.date)}${trip.time ? ' · ' : ''}` : '';

	// ---- step 1: trip ----
	const placeErr = (k: 'from' | 'to') => {
		if (outside[k]) return <ZoneOut side={k} waLink={waLink} />;
		const t = shown1(k) || serverErr(k);
		return t ? <Err>{t}{reasons[k] === 'outside_area' && waLink && <> <a href={waLink} target="_blank" rel="noreferrer">WhatsApp</a></>}</Err> : null;
	};
	const placeField = (k: 'from' | 'to') => {
		const v = trip[k];
		const listKind = trip.type === 'airport' && (v?.kind === 'airport' || (v === null && trip[k === 'from' ? 'to' : 'from']?.kind !== 'airport')) ? 'airport' : trip.type === 'golf' && (v?.kind === 'golf' || (v === null && trip[k === 'from' ? 'to' : 'from']?.kind !== 'golf')) ? 'golf' : null;
		return (
			<PlaceField
				side={k}
				value={v}
				list={listKind === 'airport' ? airportItems(S, product) : listKind === 'golf' ? golfItems(S, product) : null}
				listLabel={listKind ?? undefined}
				near={near}
				invalid={!!(shown1(k) || reasons[k] || outside[k])}
				error={placeErr(k)}
				onChange={(nv) => { set({ [k]: nv } as Partial<Trip>); setReasons({}); }}
				onDropPin={() => setPin(k)}
				dropping={pin === k}
			/>
		);
	};
	// Owner, 31 Dec (map labels V1): each end's label: caption, name, icon, time. Pickup = the chosen time; drop-off =
	// pickup + the road's minutes, shown "~14:42"; no time or no minutes = the icon only.
	const roadMin = (roadNow?.minutes ?? q?.route.outbound.minutes) || null;
	const markIcon = (p: PlaceValue | null): MarkLabel['icon'] => !p ? 'pin' : p.kind === 'airport' || p.airport ? 'plane' : p.kind === 'golf' ? 'flag' : /\b(riad|h[oô]tel|dar|kasbah|resort|lodge|villa)\b/i.test(`${p.label} ${p.sub}`) ? 'bed' : trip.type === 'cityToCity' ? 'city' : 'pin';
	const plusMin = (t: string, m: number) => { const [h, mm] = t.split(':').map(Number), x = (h * 60 + mm + m) % 1440; return `~${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
	const mapLabels = {
		a: trip.from ? { caption: T.pickup, name: trip.from.label, icon: markIcon(trip.from), time: trip.time } : null,
		b: trip.to ? { caption: T.dropoff, name: trip.to.label, icon: markIcon(trip.to), time: trip.time && roadMin && trip.from ? plusMin(trip.time, roadMin) : null } : null,
	};
	const map = (small?: boolean) => (
		<RouteMap
			a={pt(trip.from)}
			b={pt(trip.to)}
			info={roadPts && roadNow?.km && roadNow.minutes ? { km: roadNow.km, minutes: roadNow.minutes } : q ? q.route.outbound : null} /* the chip never contradicts the road drawn */
			road={roadPts}
			labels={mapLabels}
			roadWait={roadWait}
			pick={pin}
			small={small}
			center={near ?? undefined}
			zones={zonesFor(S, product)}
			showArea={anyOutside || product?.kind === 'GOLF'}
			areaLabel={product?.kind === 'GOLF' ? T.pickupArea : undefined}
			onPick={(side, lat, lng) => {
				const cur = trip[side];
				set({ [side]: { kind: 'address', label: cur?.kind === 'address' ? cur.label : T.pinnedPlace, sub: `${T.pin} · ${lat.toFixed(4)}, ${lng.toFixed(4)}`, lat, lng, icon: 'Location' } } as Partial<Trip>);
				setPin(null);
				setReasons({});
			}}
		/>
	);
	const dateTime = (ret: boolean) => {
		const d = ret ? trip.retDate : trip.date, t = ret ? trip.retTime : trip.time;
		const pd = ret ? 'rd' : 'pd', ptk = ret ? 'rt' : 'pt';
		const timeLabel = !ret && atAirport ? T.landingTime : T.pickupTime;
		const dErr = shown1(ret ? 'retDate' : 'date') || serverErr(ret ? 'return' : 'pickup');
		const tErr = shown1(ret ? 'retTime' : 'time');
		return (
			<div className="dt">
				<div className="dt-h">{ret ? <><Ic n="ArrowSwapHorizontal" size={14.5} />{T.ret}</> : <><Ic n="Calendar" size={14.5} />{trip.round ? T.outbound : T.pickup}</>}</div>
				<div className="dt-row">
					<button type="button" className={`fld${pop === pd ? ' focus' : ''}${dErr ? ' bad' : ''}`} onClick={() => setPop(pop === pd ? '' : pd)} aria-expanded={pop === pd}>
						<small>{T.date}</small><b>{d ? dayText(d, !trip.round && !ret) : <span className="ph">{T.choose}</span>}</b><Ic n="Calendar" size={15.5} />
					</button>
					<button type="button" className={`fld${pop === ptk ? ' focus' : ''}${tErr ? ' bad' : ''}`} onClick={() => setPop(pop === ptk ? '' : ptk)} aria-expanded={pop === ptk}>
						<small>{timeLabel}</small><b className="num">{t ?? <span className="ph">--:--</span>}</b><Ic n="Clock" size={15.5} />
					</button>
				</div>
				{pop === pd && (
					<div className="pop-anchor" onMouseDown={(e) => e.stopPropagation()}>
						<DatePop value={d} min={ret ? trip.date ?? today : today} max={maxDay} note={T.minNotice(S.window.minNoticeHours)} onPick={(iso) => { set(ret ? { retDate: iso } : { date: iso, ...(trip.retDate && trip.retDate < iso ? { retDate: null } : {}) }); setPop(t ? '' : ptk); }} />
					</div>
				)}
				{pop === ptk && (
					<div className="pop-anchor r">
						<TimePop value={t} from={hours.from} to={hours.to} note={!ret && atAirport ? T.timeNoteLanding : T.timeNotePickup} onDone={(hhmm) => { set(ret ? { retTime: hhmm } : { time: hhmm }); setPop(''); }} />
					</div>
				)}
				{(dErr || tErr) && <Err>{dErr || tErr}</Err>}
				{flightBox(ret)}
			</div>
		);
	};
	// Golf: Date, Pickup time, Return time in one row (the return is that same day, after the pickup).
	const golfWhen = () => {
		const dErr = shown1('date') || serverErr('pickup') || serverErr('return');
		const tErr = shown1('time');
		const rErr = (noReturnLeft ? T.noReturnLeft : null) || shown1('retTime');
		return (
			<div className="dt golf-day">
				<div className="dt-h"><Ic n="Calendar" size={14.5} />{T.golfDay}</div>
				<div className="dt-row three">
					<button type="button" className={`fld gd-d${pop === 'pd' ? ' focus' : ''}${dErr ? ' bad' : ''}`} onClick={() => setPop(pop === 'pd' ? '' : 'pd')} aria-expanded={pop === 'pd'}>
						<small>{T.date}</small><b>{trip.date ? dayText(trip.date) : <span className="ph">{T.choose}</span>}</b><Ic n="Calendar" size={15.5} />
					</button>
					<button type="button" className={`fld${pop === 'pt' ? ' focus' : ''}${tErr ? ' bad' : ''}`} onClick={() => setPop(pop === 'pt' ? '' : 'pt')} aria-expanded={pop === 'pt'}>
						<small>{T.pickupTime}</small><b className="num">{trip.time ?? <span className="ph">--:--</span>}</b><Ic n="Clock" size={15.5} />
					</button>
					<button type="button" className={`fld${pop === 'rt' ? ' focus' : ''}${rErr ? ' bad' : ''}`} onClick={() => setPop(pop === 'rt' ? '' : 'rt')} aria-expanded={pop === 'rt'}>
						<small>{T.returnTime}</small><b className="num">{trip.retTime ?? <span className="ph">--:--</span>}</b><Ic n="Clock" size={15.5} />
					</button>
				</div>
				{pop === 'pd' && (
					<div className="pop-anchor" onMouseDown={(e) => e.stopPropagation()}>
						<DatePop value={trip.date} min={today} max={maxDay} note={T.minNotice(S.window.minNoticeHours)} onPick={(iso) => { set({ date: iso, retDate: null }); setPop(trip.time ? '' : 'pt'); }} />
					</div>
				)}
				{pop === 'pt' && (
					<div className="pop-anchor r">
						<TimePop value={trip.time} from={hours.from} to={hours.to} note={T.timeNotePickup} onDone={(hhmm) => {
							const cut = !!trip.retTime && trip.retTime <= hhmm;
							set({ time: hhmm, ...(cut ? { retTime: null } : {}) }); setPop(trip.retTime && !cut ? '' : 'rt');
						}} />
					</div>
				)}
				{pop === 'rt' && (
					<div className="pop-anchor r">
						<TimePop value={trip.retTime} from={hours.from} to={hours.to} after={trip.time} note={T.timeNotePickup} onDone={(hhmm) => { set({ retTime: hhmm }); setPop(''); }} />
					</div>
				)}
				{(dErr || tErr || rErr) && <Err>{dErr || tErr || rErr}</Err>}
				{flightBox(false)}
			</div>
		);
	};
	const flightBox = (ret: boolean) => {
		const on = ret ? retFlightOn : outFlightOn;
		const v = ret ? trip.retFlight : trip.flight;
		const ok = v.trim() && flightOk(v);
		const odd = !!v.trim() && !ok && v.trim().length >= 3; // a soft hint, never blocks
		const fErr = on ? shown1(ret ? 'retFlight' : 'flight') : undefined;
		// Opens with a short slide (its own height only); hidden = not in the tab order, its text kept for a swap back.
		return (
			<div className={`fl-slot${on ? ' on' : ''}`} aria-hidden={!on || undefined} inert={!on || undefined}>
				<div className="flight">
					<label className={`fld wide in-fld${ok ? ' ok' : ''}${fErr ? ' bad' : ''}`}>
						<small>{ret ? T.retFlight : T.flightNumber}</small>
						<input value={v} onChange={(e) => { set(ret ? { retFlight: cleanFlight(e.target.value) } : { flight: cleanFlight(e.target.value) }); setFlightSrv((x) => ({ ...x, [ret ? 'returnFlight' : 'flight']: undefined })); }} placeholder={T.flightPh} maxLength={8} autoComplete="off" spellCheck={false} />
						{ok ? <Ic n="TickCircle" v="Bold" size={16} /> : <Ic n="Airplane" size={16} />}
					</label>
					{fErr ? <Err>{fErr}</Err> : <p className={`hint${ok ? ' ok' : odd ? ' soft' : ''}`}><Ic n={ok ? 'TickCircle' : odd ? 'InfoCircle' : 'Airplane'} size={12.5} />{ok ? T.flightOk : odd ? T.flightCheck : T.flightHint}</p>}
				</div>
			</div>
		);
	};
	const countRows: CountRow[] = [
		// Owner, 30 Dec: one count, passengers (no adults/children, no ages); sent as adults, children 0.
		{ k: 'adults', t: T.passengers, s: '', n: trip.adults, min: 1, set: (n) => set({ adults: n, children: 0 }) },
	];
	// Owner, 26 Dec: the bags are optional, on step 2 (golf bags for golf only).
	const bagRows: CountRow[] = [
		{ k: 'bags', t: T.bags, s: T.bagsSub, n: trip.bags, set: (n) => set({ bags: n }) },
		...(trip.type === 'golf' ? [{ k: 'golf', t: T.golfBags, s: T.golfBagsSub, n: trip.golfBags, set: (n: number) => set({ golfBags: n }) }] : []),
	];
	// The row says "Passengers": no block title above it (the word once); the group keeps the name for screen readers.
	const counters = (card?: boolean) => <Counters rows={countRows} card={card} label={null} aria={T.passengers} />;
	// Owner, 31 Dec (as the booking form): after Next / Send, "Please check N fields. We kept everything you typed." on top
	// of the step; the count follows the fields as they are fixed, gone at 0.
	const alertN = step === 1 ? (tried ? new Set([...(Object.keys(errs1) as (keyof typeof errs1)[]).filter((k) => shown1(k)), ...Object.keys(reasons)]).size : 0)
		: step === 2 ? (carTried && !car && fitting.length > 0 ? 1 : 0)
		: tried3 ? Object.keys(errs3).length + (payTried && pay && (!payChoice || (onPage && !method)) ? 1 : 0) : 0;
	const alertBar = alertN > 0 ? <p className="alert" role="alert"><Ic n="Danger" size={16} /><span><b>{T.checkN(alertN)}</b> {T.keptAll}</span></p> : null;
	const tripStep = (
		<>
			{/* Owner, 26 Dec: a product link starts with the trip card (its name stays as the page's h1 for screen readers);
			    a link without a product keeps the title and the intro. */}
			{/* Owner, 27 Dec: the product's name as the page title, as the booking form (name only, no type word). */}
			{product ? <div className="ph1"><h1 title={product.name}>{product.name}</h1></div> : (
				<div className="hero">
					<h1>{T.heroTitle}</h1>
					<p>{T.heroText}</p>{/* owner, 30 Dec: never the hub's old intro text */}
				</div>
			)}
			{/* Owner, 26 Dec: the info line is the product's own (none without a product), shown as written. */}
			{product?.infoBox?.trim() && <p className="info-box"><Ic n="InfoCircle" size={14.5} /><span>{product.infoBox.trim()}</span></p>}
			{alertBar /* as the booking form: under the page title, on top of the form */}
			<section className="card trip">
				<h2 className="sec-h">{T.yourTrip}</h2>
				<div className="route">
					<div className="places">
						{/* Owner, 31 Dec: From / To as before; the swap stays between them (its own box). */}
						<div className="pl-pair">
							{placeField('from')}
							<span className="pl-line" />
							{placeField('to')}
							{golfPrice == null && <button type="button" className="swap" aria-label={T.swap} onClick={() => { set({ from: trip.to, to: trip.from }); setReasons({}); }}><Ic n="ArrowSwapVertical" v="Linear" size={16} /></button>}
						</div>
						{/* Owner, 31 Dec: one "Round trip" switch at the bottom of the box (off at the start = one way). None for
						    golf, a round-trip-only product or a product with round trip off. Off again = the return is gone. */}
						{rtSwitch && (
							<>
								<span className="pl-line" />
								<label className={`rt-row${trip.round ? ' on' : ''}`}>
									<span className="rt-i" aria-hidden><Ic n="ArrowSwapHorizontal" v="Linear" size={15.5} /></span>
									<span className="rt-t">{T.roundTrip}</span>
									<input type="checkbox" role="switch" className="sr-only" checked={trip.round} onChange={(e) => set(e.target.checked ? { round: true } : { round: false, retDate: null, retTime: null, retFlight: '' })} />
									<span className={`sw${trip.round ? ' on' : ''}`} aria-hidden><span /></span>
								</label>
							</>
						)}
					</div>
				</div>
				{golfDay ? <div className="when">{golfWhen()}</div> : (
					<div className="when">
						{dateTime(false)}
						{/* The return opens under the pickup (height animated, nothing above moves). */}
						{(rtSwitch || trip.round) && <div className={`ret-open${trip.round ? ' on' : ''}`} inert={!trip.round}><div>{trip.round && dateTime(true)}</div></div>}
					</div>
				)}
				{quoteFailed && <Err>{T.quoteFail}</Err>}
				{reasons.tickets && <Err>{reasonText('tickets', reasons.tickets, S)}</Err>}
				{reasons.type && <Err>{reasonText('type', reasons.type, S)}</Err>}
				{reasons.tripType && <Err>{reasonText('tripType', reasons.tripType, S)}</Err>}
			</section>
			{/* Owner, 26 Dec: the map is its own block right after the trip section (desktop and phone); the receipt
			    column holds only the receipt. Phone: then the passengers and bags. */}
			<div className="trip-map">{map()}</div>
			{phone && counters(true)}
			{/* Owner, 30 Dec: the booking form's buttons at the end of each step (desktop). */}
			<div className="stepnav desk-only">
				<span />
				<button type="button" className="btn-main" onClick={next} aria-busy={nextWait || undefined}>{T.nextCar}{nextWait ? <span className="spin sm" aria-hidden /> : <Ic n="ArrowRight2" size={14.5} />}</button>
			</div>
		</>
	);

	// Owner, 30 Dec (the booking form's look): Back is the outline button at the end of the step (desktop) and the
	// arrow in the header (phone), no longer a chevron on the title.
	const backBar = (to: 1 | 2, main: ReactNode) => (
		<div className="stepnav desk-only">
			<button type="button" className="btn-ghost2" onClick={() => go(to)} disabled={sending}><Ic n="ArrowLeft" v="Linear" size={14.5} />{T.back}</button>
			{main}
		</div>
	);

	// ---- step 2: car ----
	const carStep = qv && (
		<>
			<div className="sec-b first"><h2>{T.chooseCar}</h2><p className="sub">{T.forGroup(people, bagsAll)}{golfPrice != null ? ` · ${T.oneFixedPrice}` : ` · ${T.km(legKm ?? 0)}`}</p></div>
			<div className="cars" id="s-car" role="radiogroup" aria-label={T.carAria} aria-describedby={carTried && !car && fitting.length ? 'tf-car-err' : undefined}>
				{fitting.map((v) => {
					const on = v.vehicleClassId === carId;
					const vc = S.vehicleClasses.find((c) => c.id === v.vehicleClassId);
					return (
						<label key={v.vehicleClassId} className={`carc${on ? ' on' : ''}`}>
							<input type="radio" name="car" className="sr-only" checked={on} onChange={() => setCarId(v.vehicleClassId)} />
							<span className="car-ph"><CarArt v={v} /></span>
							<span className="car-b">
								<span className="car-t"><b>{v.name}</b>{vc?.description && <small className="muted">{vc.description}</small>}</span>
								<span className="car-cap"><span><Ic n="Profile2User" size={13.5} />{minOf(v) != null ? T.capRange(minOf(v)!, v.capacity) : T.upTo(v.capacity)}</span>{v.maxBags != null && <span><Ic n="Bag2" size={13.5} />{T.bagsN(v.maxBags)}</span>}</span>
								<span className="car-p"><b className="num">{promo && <s>{eur(v.price.total - v.price.extras)}</s>}{eur(afterPromo(v.price.total - v.price.extras, promo))}</b><small className="muted">{golfPrice != null ? T.fixedThereBack2 : trip.round ? T.bothWays : T.wholeCar}</small></span>
							</span>
							<span className={`radio${on ? ' on' : ''}`} />
						</label>
					);
				})}
			</div>
			{carTried && !car && fitting.length > 0 && <span className="ferr car-err" id="tf-car-err" role="alert"><Ic n="Danger" size={11.5} />{T.chooseCarErr}</span>}
			{/* Owner, 31 Dec (min passengers): no car only because of a minimum: say from how many people the trip is, with
			    the passenger count right here (the list follows it at once) and WhatsApp when there is a number. */}
			{/* Pilot, 31 Dec: an old quote never says "no car" (going up 7 → 8, its list lacks the car the new one brings):
			    while the fresh quote loads and nothing fits, the cars show as loading. */}
			{qStale && !fitting.length && minNeeded == null && <div className="cars-sk" role="status" aria-label={T.loading}><span /><span /></div>}
			{!fitting.length && minNeeded != null && (
				<div className="zone-out no-car min-people" role="status">
					<Ic n="Profile2User" size={16} />
					<div className="mp-b">
						<b>{T.minPeopleT(minNeeded)}</b>
						<div className="mp-row"><Counters rows={countRows} label={null} aria={T.minPeopleP} /></div>
						{waLink && <span className="mp-wa">{T.askOnPre} <a href={waLink} target="_blank" rel="noreferrer">WhatsApp</a>{T.askOnPost}</span>}
					</div>
				</div>
			)}
			{!fitting.length && minNeeded == null && !qStale && (
				<p className="zone-out no-car" role="status">
					<Ic n="Danger" size={14.5} />
					<span><b>{T.noCarT(T.group(people, bagsAll))}</b> {T.noCarP}{waLink && <> {T.askOnPre} <a href={waLink} target="_blank" rel="noreferrer">WhatsApp</a>{T.askOnPost}</>}</span>
				</p>
			)}
			{/* Owner, 26 Dec: the optional trip details: bags (golf bags for golf). Owner, 30 Dec: the flight is on step 1. */}
			{/* Pilot, 26 Dec: rows and title exactly as the Extras below (dashed lines, stepper at the right edge). */}
			<section className="sec-b" id="s-trip-opt" aria-labelledby="tf-opt-h">
				<h2 id="tf-opt-h">{T.tripDetails}</h2>
				<p className="sub">{T.tripDetailsSub}</p>
				<div className="adds safe" role="group" aria-label={T.tripDetails}>
					{bagRows.map((r) => (
						<div key={r.k} className={`add sfy${r.n ? ' on' : ''}`}>
							<span className="add-i" aria-hidden><Ic n="Bag2" size={16} /></span>
							<span className="two grow"><b className="ell" title={r.t}>{r.t}</b><small>{r.s}</small></span>
							<span className="cnt sm">
								<button type="button" className="cb" disabled={r.n <= 0} aria-label={T.fewer(r.t)} onClick={() => r.set(r.n - 1)}><Ic n="Minus" v="Linear" size={12.5} /></button>
								<b className="num" aria-live="polite">{r.n}</b>
								<button type="button" className="cb plus" disabled={r.n >= (r.max ?? 60)} aria-label={T.more(r.t)} onClick={() => r.set(r.n + 1)}><Ic n="Add" v="Linear" size={12.5} /></button>
							</span>
						</div>
					))}
				</div>
			</section>
			{S.extras.length > 0 && (
				<section className="sec-b" id="s-extras">
					<h2>{T.extras}</h2>
					<p className="sub">{T.extrasSub}</p>
					<div className="adds" role="group" aria-label={T.extras}>
						{S.extras.map((x) => {
							const n = extras[x.id] ?? 0;
							const line = `${x.price ? `${eur(x.price)} ${T.each}` : T.free}${x.maxQuantity > 1 ? ` · ${T.upTo(x.maxQuantity)}` : ''}`;
							// A one-off extra is a switch row (the booking form's add-on); a counted one is − N + (its safety row).
							return x.maxQuantity === 1 ? (
								<label key={x.id} className={`add${n ? ' on' : ''}`}>
									<span className="add-i" aria-hidden><Ic n="AddSquare" size={16} /></span>
									<span className="two grow"><b className="ell" title={x.name}>{x.name}</b><small>{line}</small></span>
									<span className="num add-p">{x.price ? eur(x.price) : T.free}</span>
									<input type="checkbox" role="switch" className="sr-only" checked={n > 0} onChange={(e) => setExtras({ ...extras, [x.id]: e.target.checked ? 1 : 0 })} />
									<span className={`sw${n ? ' on' : ''}`} aria-hidden><span /></span>
								</label>
							) : (
								<div key={x.id} className={`add sfy${n ? ' on' : ''}`}>
									<span className="add-i" aria-hidden><Ic n="AddSquare" size={16} /></span>
									<span className="two grow"><b className="ell" title={x.name}>{x.name}</b><small>{line}</small></span>
									<span className="cnt sm">
										<button type="button" className="cb" disabled={!n} aria-label={T.fewer(x.name)} onClick={() => setExtras({ ...extras, [x.id]: n - 1 })}><Ic n="Minus" v="Linear" size={12.5} /></button>
										<b className="num" aria-live="polite">{n}</b>
										<button type="button" className="cb plus" disabled={n >= x.maxQuantity} aria-label={T.more(x.name)} onClick={() => setExtras({ ...extras, [x.id]: n + 1 })}><Ic n="Add" v="Linear" size={12.5} /></button>
									</span>
									<span className="num add-p">{n ? (x.price ? eur(Math.round(x.price * n * 100) / 100) : T.free) : x.price ? eur(x.price) : T.free}</span>
								</div>
							);
						})}
					</div>
				</section>
			)}
			{backBar(1, <button type="button" className="btn-main" onClick={next} aria-busy={nextWait || undefined}>{T.nextDetails}{nextWait ? <span className="spin sm" aria-hidden /> : <Ic n="ArrowRight2" size={14.5} />}</button>)}
		</>
	);

	// The send / pay button: the end of step 3 and the receipt (the booking form shows it in both places).
	const sendBtn = () => (
		<button type="button" className="btn-main" onClick={() => void send()} disabled={sending || payBlocked}>
			{sending ? <span className="spin sm" /> : <Ic n={pay ? 'Lock1' : 'Send2'} size={16} />}
			{sending ? (pay ? T.openingPay : T.sending) : pay ? (amountNow != null ? T.pay(amountNow >= payNow!.full, eur(amountNow)) : T.payPlain) : `${T.sendRequest} · ${total != null ? eur(total) : ''}`}
		</button>
	);

	// ---- step 3: details ----
	const bad3 = (k: keyof typeof errs3) => (tried3 ? errs3[k] : undefined);
	const detailsStep = (
		<>
			{back?.kind === 'cancelled' && (
				<div className="pay-back" role="status">
					<span className="pl-ic2"><Ic n="InfoCircle" size={20} /></span>
					<span className="two"><b>{T.payCancelledTitle}</b><small className="muted">{T.payCancelledText}</small></span>
				</div>
			)}
			{/* Owner, 30 Dec (step-3-same): the booking form's step 3: its labels, help lines, placeholders and sizes. */}
			<div className="sec-b first"><h2>{T.yourDetails}</h2><p className="sub">{T.yourDetailsSub}</p></div>
			<section className="card det">
				<div className="grid">
					<div className={`f${bad3('name') ? ' bad' : ''}`}>
						<label htmlFor="tf-name">{T.fullName}<small title={T.fullNameSub}>{T.fullNameSub}</small></label>
						<input id="tf-name" className="in" placeholder={T.fullNamePh} title={who.name || undefined} value={who.name} onChange={(e) => setWho({ ...who, name: e.target.value })} autoComplete="name" maxLength={120} aria-invalid={!!bad3('name')} />
						{bad3('name') && <Err>{bad3('name')}</Err>}
					</div>
					<div className={`f${bad3('phone') ? ' bad' : ''}`}>
						<label htmlFor="tf-phone">{T.phone}<small title={T.phoneSub}><Ic n="Whatsapp" size={12} className="wa-i" />{T.phoneSub}</small></label>
						<div className="in pre">
							<CountrySelect value={who.country} onChange={(c) => setWho({ ...who, country: c })} />
							<input id="tf-phone" placeholder={T.phonePh} value={who.number} onChange={(e) => setWho({ ...who, number: e.target.value.replace(/[^\d ()-]/g, '').slice(0, 20) })} inputMode="tel" autoComplete="tel-national" aria-invalid={!!bad3('phone')} />
						</div>
						{bad3('phone') && <Err>{bad3('phone')}</Err>}
					</div>
					<div className={`f${bad3('email') ? ' bad' : ''}`}>
						<label htmlFor="tf-email">{T.email}<small title={T.emailSub}>{T.emailSub}</small></label>
						<input id="tf-email" className="in" type="email" placeholder={T.emailPh} title={who.email || undefined} value={who.email} onChange={(e) => setWho({ ...who, email: e.target.value })} autoComplete="email" maxLength={200} aria-invalid={!!bad3('email')} onCopy={(e) => e.preventDefault()} onCut={(e) => e.preventDefault()} />
						{bad3('email') && <Err>{bad3('email')}</Err>}
					</div>
					<div className={`f${bad3('email2') ? ' bad' : ''}`}>
						<label htmlFor="tf-email2">{T.email2}<small title={T.email2Sub}>{T.email2Sub}</small></label>
						<span className="in em2">
							<input id="tf-email2" type="email" inputMode="email" placeholder={T.email2Ph} title={who.email2 || undefined} value={who.email2} autoComplete="off" maxLength={200} aria-invalid={!!bad3('email2')}
								onChange={(e) => { setWho({ ...who, email2: e.target.value }); setTypeAgain(false); }} onPaste={blockedPaste} onDrop={blockedPaste} />
							{emailsMatch && <span className="ok" title={T.emailsMatch}><Ic n="TickCircle" v="Bold" size={16} /><span className="sr-only">{T.emailsMatch}</span></span>}
						</span>
						{bad3('email2') ? <Err>{bad3('email2')}</Err> : typeAgain && <span className="type-again" role="status"><Ic n="Edit2" size={11.5} />{T.email2Again}</span>}
					</div>
				</div>
				{/* Owner, 30 Dec: the booking form's note: hidden until "Add a note" is ticked (same texts, same look). */}
				<div className={`note-f${who.noteOn ? ' on' : ''}${bad3('note') ? ' err' : ''}`} data-field="note">
					<label className="note-c">
						<input type="checkbox" className="sr-only" checked={who.noteOn} disabled={sending} onChange={(e) => setWho({ ...who, noteOn: e.target.checked })} aria-controls="tf-note-w" />
						<span className={`ncb${who.noteOn ? ' on' : ''}`} aria-hidden><svg viewBox="0 0 12 12" width="11" height="11" className="ic" style={{ '--ic': 11 } as CSSProperties}><path d="M2.5 6.2 5 8.6l4.6-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
						<b>{T.noteAdd}</b>
						<small className="note-d" title={T.noteHint}>· {T.noteHint}</small>
					</label>
					{who.noteOn && (
						<div className="note-w" id="tf-note-w">
							<label htmlFor="tf-note" className="note-l">{T.noteLabel}</label>
							<textarea id="tf-note" rows={3} value={who.note} maxLength={NOTE_MAX} placeholder={T.notePh} disabled={sending}
								onChange={(e) => setWho({ ...who, note: e.target.value.slice(0, NOTE_MAX) })} aria-invalid={!!bad3('note') || undefined} aria-describedby="tf-note-n" />
							{bad3('note') && <Err>{bad3('note')}</Err>}
							<small id="tf-note-n" className={`note-n${who.note.length >= NOTE_MAX ? ' max' : ''}`} aria-live="polite">{who.note.length}/{NOTE_MAX}</small>
						</div>
					)}
				</div>
				{/* Anti-spam: a field people never see (bots fill it). */}
				<input className="hp" tabIndex={-1} autoComplete="off" aria-hidden value={who.website} onChange={(e) => setWho({ ...who, website: e.target.value })} name="website" />
			</section>
			{/* Batch 17: phone has no summary panel: the promo code is a card here, above the pay choice. */}
			{payInfo ? (
				<PayOnPage pay={payInfo} onChoice={setChoice} amountErr={payTried && !payChoice ? T.chooseAmount : null} wayErr={payTried && !method ? T.chooseWay : null} cancelled={false} cardError={cardError} onCardError={setCardError} cardRef={cardRef} disabled={sending}
					holdNote stripeKey={rule?.publishableKey ?? null} testMode={rule?.mode === 'test' || USE_MOCK} method={method} onMethod={(m) => { setMethod(m); setCardError(null); }}
					wallets={{ apay: walletFor(apayRef), gpay: walletFor(gpayRef) }} />
			) : pay && payNow ? (
				<section className="card pay-now" aria-labelledby="tf-pay-h">
					<div className="h3r"><h3 id="tf-pay-h">{T.howPay}</h3></div>
					{/* Batch 12, like Headout's "Select your payment method": the ways to pay (all on Stripe's page). */}
					<div className="paym">
						<span className="paym-l"><Ic n="Lock1" size={12.5} />{T.stripe}</span>
						<span className="paym-c" aria-label={T.payWith}>{['Visa', 'Mastercard', 'Amex', 'Apple Pay'].map((m) => <i key={m}>{m}</i>)}<img className="pay-logo gpay" src="/pay/gpay.svg" width={41} height={17} alt="Google Pay" /></span>
					</div>
					{fullOk ? (
						<div className="payopts" role="radiogroup" aria-label={T.howMuch}>
							{(['deposit', 'full'] as const).map((k) => {
								const on = payChoice === k, amt = k === 'full' ? payNow.full : payNow.deposit!;
								const rest = Math.round((payNow.full - amt) * 100) / 100;
								return (
									<label key={k} className={`payopt${on ? ' on' : ''}`}>
										<input type="radio" name="pay" className="sr-only" checked={on} onChange={() => setChoice(k)} />
										<span className={`radio${on ? ' on' : ''}`} />
										<span className="two grow"><b>{k === 'full' ? T.fullPrice : T.deposit}</b><small className="muted">{rest > 0 ? T.restToDriver(eur(rest)) : T.nothingOnDay}</small></span>
										<b className="num payopt-a">{eur(amt)}</b>
									</label>
								);
							})}
						</div>
					) : (
						<p className="pay-one">
							<span className="pl-ic2"><Ic n="Wallet2" size={20} /></span>
							<span className="two">
								<b>{T.payNowDeposit(eur(payNow.deposit!), payNow.full - payNow.deposit! > 0 ? eur(Math.round((payNow.full - payNow.deposit!) * 100) / 100) : null)}</b>
								<small className="muted">{T.restCashCard}</small>
							</span>
						</p>
					)}
					{fullOk && payTried && !payChoice && <p className="ferr pay-miss" role="alert" data-miss="amount"><Ic n="Danger" size={11.5} />{T.chooseAmount}</p>}
					{/* Pilot, 26 Dec: no "held for N minutes" line: the hold box above says it, with its countdown. */}
				</section>
			) : (
				<section className="card pay-later">
					<span className="pl-ic2"><Ic n="Wallet2" size={20} /></span>
					<span className="two"><b>{T.nothingNow}</b><small className="muted">{T.nothingNowText}</small></span>
				</section>
			)}
			{/* As the booking form: the legal line ends step 3 on a phone too (the buttons are in the phone bar there). */}
			<section className="sec-b end" id="s-send">
				<LegalLine brandName={brand} brandId={arrival.current.brand} request={!pay} />
				{sendErr && <Err>{sendErr}</Err>}
			</section>
			{!phone && backBar(2, sendBtn())}
		</>
	);

	// ---- summary (receipt shape) ----
	const extraLines = S.extras.filter((x) => (extras[x.id] ?? 0) > 0);
	// The legs before the round-trip discount: the server takes the discount off EACH leg (as built), so the leg
	// totals are already net; the summary shows them gross and the discount on its own line.
	// zones-contract §7: the zone extra of each leg (LegPrice.zone), on its own line; the car line is the rest.
	const zoneSum = car ? (car.price.outbound.zone ?? 0) + (car.price.return?.zone ?? 0) : 0;
	const zoneLegs = car ? [car.price.outbound, car.price.return].filter((l) => (l?.zone ?? 0) > 0).length : 0;
	const zoneLabel = (zk.from && zoneName[zk.from]) || (zk.to && zoneName[zk.to]) || null;
	// Owner, 27 Dec: in the city the extra is the higher of the pickup and drop-off zones: the line names the zone the
	// server priced (never "Pickup" for a drop-off zone); without a name, "Zone extra".
	const legZoneName = car ? (car.price.outbound.zoneName || car.price.return?.zoneName || null) : null;
	const zoneLine = trip.type === 'inCity' ? (legZoneName ? T.zoneNamed(legZoneName) : T.zoneExtra) : `${T.pickupZone}${legZoneName || zoneLabel ? ` · ${legZoneName || zoneLabel}` : ''}`;
	const legsTotal = car ? car.price.outbound.total + (car.price.return?.total ?? 0) + car.price.discount - zoneSum : 0;
	const summary = (
		<div className="rshape">
			<aside className="sum" aria-label={T.yourTrip}>
				{/* Owner, 27 Dec: a product link with a cover photo shows it with the name on it, as the booking form's receipt.
				    Owner, 30 Dec: no photo, or a photo that fails = no block at all: the receipt starts with the type and the
				    route, as without a product link. The block has its own height, so nothing moves while the photo loads. */}
				{product?.imageUrl && !coverBroken && <div className="sum-img photo">
					<img className="p-img" src={product.imageUrl} alt="" referrerPolicy="no-referrer" decoding="async" onError={() => setCoverBroken(true)} />
					<b className="sum-n" title={product.name}>{product.name}</b>
				</div>}
				{/* Owner, 31 Dec (same identity, choice A): the booking form's receipt top: the date tile and grey icon lines on
				    white; the transfer's type and its route (From, To) are lines of that list. */}
				<div className="sum-b">
					<div className="sum-when">
					<DateTile date={trip.date} />
					<ul className="ilines">
						<li><Ic n={typeMeta[2]} size={14.5} /><span className="ell">{typeMeta[1]()} · {trip.round ? T.roundTrip : T.oneWay}</span></li>
						<li><i className="rdot a" aria-hidden /><span className="ell" title={trip.from?.label}>{trip.from?.label ?? <span className="muted">{T.pickup}</span>}</span></li>
						<li><i className="rdot b" aria-hidden /><span className="ell" title={trip.to?.label}>{trip.to?.label ?? <span className="muted">{T.dropoff}</span>}</span></li>
						<li><Ic n="Clock" size={14.5} /><span>{trip.date && trip.time ? <><b className="num">{trip.time}</b>{outFlightOn && trip.flight.trim() ? ` · ${trip.flight.trim()}` : ''}</> : <span className="muted">{T.dateNotChosen}</span>}</span></li>
						{trip.round && (golfDay
							? <li><Ic n="ArrowSwapHorizontal" size={14.5} /><span>{trip.retTime ? <>{T.ret} <b className="num">{trip.retTime}</b></> : <span className="muted">{T.retNotChosen}</span>}</span></li>
							: <li><Ic n="ArrowSwapHorizontal" size={14.5} /><span>{trip.retDate ? <>{T.ret} {dayText(trip.retDate)}{trip.retTime && <> · <b className="num">{trip.retTime}</b></>}{retFlightOn && trip.retFlight.trim() ? ` · ${trip.retFlight.trim()}` : ''}</> : <span className="muted">{T.retNotChosen}</span>}</span></li>)}
						{step === 3 && <li><Ic n="Profile2User" size={14.5} /><span>{peopleText}</span></li>}
						<li><Ic n="Car" size={14.5} /><span>{step !== 1 && car ? <><bdi>{car.name}</bdi>{T.carLine('', car.capacity)}</> : <span className="muted">{step === 1 ? T.carNext : T.carNotChosen}</span>}</span></li>
					</ul>
					{/* Owner, 31 Dec (same identity): "Edit" on step 3, as the booking form's receipt: the trip → step 1. The hold
					    stays if nothing changes, and is renewed with the new choices if something does (as the booking form). */}
					{step === 3 && <button type="button" className="sum-edit" onClick={(e) => { setSheet(false); openEdit('trip', e.currentTarget); }} aria-label={T.editTrip}><Ic n="Edit2" size={12.5} />{T.edit}</button>}
					</div>
					{step !== 3 && counters()}
					{step !== 1 && car ? (
						<>
							<div className="lines">
								{step === 3 && <div className="lines-h"><b>{T.stepCar}</b><button type="button" className="sum-edit" onClick={(e) => { setSheet(false); openEdit('car', e.currentTarget); }} aria-label={T.editCar}><Ic n="Edit2" size={12.5} />{T.edit}</button></div>}
								<div className="ln">{golfPrice != null ? <span>{T.golfTrip}</span> : <span><bdi>{car.name}</bdi> · {T.km(legKm ?? 0)}{trip.round && <small> × 2</small>}</span>}<span className="num">{eur(legsTotal)}</span></div>
								{zoneSum > 0 && <div className="ln"><span>{zoneLine}{zoneLegs > 1 && <small> × {zoneLegs}</small>}</span><span className="num">{eur(zoneSum)}</span></div>}
								{extraLines.map((x) => <div key={x.id} className="ln"><span><bdi>{x.name}</bdi>{(extras[x.id] ?? 0) > 1 || x.maxQuantity > 1 ? <small> × {extras[x.id]}</small> : null}</span><span className={`num${x.price ? '' : ' good'}`}>{x.price ? eur(x.price * (extras[x.id] ?? 0)) : T.free}</span></div>)}
							</div>
							<PromoBox {...promoProps} total={total0} off={promo && total0 != null ? promoOff(total0, promo) : null} />
							<div className="tot"><span>{T.total}</span><b className="num">{promo && total0 != null && total !== total0 && <s>{eur(total0)}</s>}{total != null ? eur(total) : '…'}</b></div>
							{/* Owner, 30 Dec: online payment, amount not picked yet: no line (nothing is chosen for the client). */}
							{!(pay && amountNow == null) && <small className="tot-n">{pay && amountNow != null && total != null ? T.totNotePay(eur(amountNow), total - amountNow > 0 ? eur(Math.round((total - amountNow) * 100) / 100) : null) : T.totNoteNone}</small>}
						</>
					) : (
						<>
							{/* Owner, 31 Dec (same identity): the booking form's order and look: the promo, the total row (label left,
							    price right), then its note. */}
							<PromoBox {...promoProps} total={fromPrice} off={null} note={promo ? T.promoNext : undefined} />
							{golfPrice != null ? (
								<><div className="tot from"><span>{T.fixedPrice}</span><b className="num">{promo && <s>{eur(golfPrice)}</s>}{eur(afterPromo(golfPrice, promo))}</b></div><small className="tot-n">{T.thereBack}</small></>
							) : <><div className="tot from"><span>{T.fromPrice}</span><b className="num">{promo && fromPrice != null && fromShown !== fromPrice && <s>{eur(fromPrice)}</s>}{fromShown != null ? eur(fromShown) : quoteBusy ? '…' : '—'}</b></div>{legKm != null && <small className="tot-n">{T.forKm(legKm)}</small>}</>}
						</>
					)}
					{!phone && step !== 3 && (
						<button type="button" className="btn-main" onClick={next} aria-busy={nextWait || undefined}>
							<span>{step === 1 ? T.nextCar : T.nextDetails}</span>{nextWait ? <span className="spin sm" aria-hidden /> : <Ic n="ArrowRight2" size={14.5} />}
						</button>
					)}
					{!phone && step === 3 && sendBtn()}
					{/* Owner, 30 Dec (the booking form's receipt): free cancellation under the button, then the terms line. */}
					{freeText && <span className="free"><Ic n="ShieldTick" v="Bold" size={14.5} />{T.freeCancel} <span>{freeText}</span></span>}
					<LegalLine brandName={brand} brandId={arrival.current.brand} />
				</div>
			</aside>
		</div>
	);

	// ---- done ----
	if (step === 'done' && sent && back?.kind === 'other') {
		return (
			<div className="tf">
				<Top brandId={arrival.current.brand} step={null} phone={phone} brand={brand} waLink={waLink} provider={provider} />
				<main className="done">
					{back.ok ? <span className="d-ic"><Ic n="TickCircle" v="Bold" size={50.5} /></span> : <span className="d-ic off"><Ic n="InfoCircle" size={50.5} /></span>}
					<h1>{back.ok ? T.thankYou : T.payCancelled}</h1>
					<p>{back.ok ? T.paidOther : T.cancelledOther}</p>
					<div className="ref"><small>{T.yourRef}</small><b className="mono">{back.ref}</b></div>
					<button type="button" className="btn-ghost2" onClick={() => { setSent(null); setBack(null); setStep(1); window.scrollTo({ top: 0 }); }}><Ic n="Add" v="Linear" size={14.5} />{T.bookTransfer}</button>
				</main>
				{foot}
			</div>
		);
	}
	if (step === 'done' && sent) {
		const first = who.name.trim().split(/\s+/)[0];
		const copyRef = async () => {
			try { await navigator.clipboard.writeText(sent.reference); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* ignore */ }
		};
		const paid = back?.kind === 'paid' ? back.state : null;
		const savedPay = paid ? paidSaved.current : null;
		if (paid === 'wait' || paid === 'failed') {
			return (
				<div className="tf">
					<Top brandId={arrival.current.brand} step={null} phone={phone} brand={brand} waLink={waLink} provider={provider} />
					<main className="done">
						{paid === 'wait' ? <span className="spin big" aria-hidden /> : <span className="d-ic off"><Ic n="CloseCircle" size={50.5} /></span>}
						<h1>{paid === 'wait' ? T.confirming : T.notCompleted}</h1>
						<p>{paid === 'wait' ? T.confirmingText : T.notCompletedText}</p>
						<div className="ref"><small>{T.yourRef}</small><b className="mono">{sent.reference}</b></div>
						{paid === 'failed' && <button type="button" className="btn-main" onClick={() => { setBack(null); setSent(null); setStep(savedPay ? 3 : 1); try { sessionStorage.removeItem(PAY_KEY); sessionStorage.removeItem(DONE_KEY); } catch { /* ignore */ } }}><Ic n="ArrowLeft" v="Linear" size={16} />{T.tryAgain}</button>}
					</main>
					{foot}
				</div>
			);
		}
		const booked = paid === 'ok' || paid === 'late';
		const paidAmount = savedPay?.amount ?? amountNow;
		return (
			<div className="tf">
				<Top brandId={arrival.current.brand} step={null} phone={phone} brand={brand} waLink={waLink} provider={provider} />
				<main className="done">
					<span className="d-ic"><Ic n="TickCircle" v="Bold" size={50.5} /></span>
					{/* Owner, 23 Dec: never "Booked" or "confirmed": the team confirms the request. */}
					<h1>{T.received}</h1>
					<p>
						{booked
							? T.thanksPaid(first ?? '', paidAmount != null ? eur(paidAmount) : null)
							: T.thanksReq(first ?? '')}
					</p>
					<div className="ref">
						<small>{T.yourRef}</small><b className="mono">{sent.reference}</b>{sent.returnReference && <><small>{T.ret}</small><b className="mono">{sent.returnReference}</b></>}
						<button type="button" className="copy" onClick={copyRef} aria-live="polite"><Ic n="Copy" size={14.5} />{copied ? T.copied : T.copy}</button>
					</div>
					{/* Owner, 30 Dec: the booking form's final page: the summary card with the total, then "What's next" in a grey box. */}
					<div className="d-card">
						{route(true)}
						<ul className="ilines">
							<li><Ic n="Calendar" size={14.5} />{trip.date && dayText(trip.date)} · {trip.time}{outFlightOn && trip.flight.trim() ? ` · ${trip.flight.trim()}` : ''}</li>
							{trip.round && retDateOf && <li><Ic n="ArrowSwapHorizontal" size={14.5} />{golfDay ? <>{T.ret} {trip.retTime}</> : <>{T.ret} {dayText(retDateOf)} · {trip.retTime}{retFlightOn && trip.retFlight.trim() ? ` · ${trip.retFlight.trim()}` : ''}</>}</li>}
							<li><Ic n="Car" size={14.5} /><span>{car && <><bdi>{car.name}</bdi> · </>}{peopleText}</span></li>
						</ul>
						{total != null && <div className="tot"><span>{T.total}</span><b className="num">{eur(total)}</b></div>}
						{booked && paidAmount != null ? <small className="tot-n paid"><Ic n="TickCircle" v="Bold" size={12.5} />{T.paid(eur(paidAmount))}</small> : null}
						<small className="tot-n">{booked && paidAmount != null ? (total != null && total - paidAmount > 0 ? T.onDay(eur(Math.round((total - paidAmount) * 100) / 100)) : '') : T.nothingPaid}</small>
					</div>
					<div className="d-next"><b>{T.whatNext}</b><ol><li>{T.next1}</li><li>{T.next2}</li><li>{T.next3(atAirport)}</li></ol></div>
					<button type="button" className="btn-ghost2" onClick={() => { setSent(null); setBack(null); setStep(1); setCarId(null); setCarTried(false); preselected.current = false; setExtras({}); setTried(false); setTried3(false); window.scrollTo({ top: 0 }); }}><Ic n="Add" v="Linear" size={14.5} />{T.bookAnother}</button>
				</main>
				{foot}
			</div>
		);
	}

	const stepBody = step === 1 ? tripStep : step === 2 ? carStep : detailsStep;
	// ---- the edit dialog (step 3) ----
	function openEdit(kind: 'trip' | 'car', from?: HTMLElement) {
		editBack.current = from ?? (document.activeElement as HTMLElement | null);
		setEdit({ kind, snap: { trip, carId, extras, tried, clean, carTried, flightSrv }, saving: false, carGone: false });
		setTried(false); setClean({}); setCarTried(false);
	}
	function closeEdit(restore: boolean) {
		if (!edit) return;
		if (restore) { const x = edit.snap; setTrip(x.trip); setCarId(x.carId); setExtras(x.extras); setTried(x.tried); setClean(x.clean); setCarTried(x.carTried); setFlightSrv(x.flightSrv); }
		else { setTried(false); setClean({}); setCarTried(false); }
		setEdit(null);
		// Focus back on the Edit button; from the phone's receipt sheet (closed by now): on its "View details".
		requestAnimationFrame(() => { const el = editBack.current; (el?.isConnected ? el : document.querySelector<HTMLElement>('.pbar .vd, .sum .sum-edit'))?.focus?.({ preventScroll: true }); });
	}
	function saveEdit() {
		if (!edit) return;
		if (edit.kind === 'trip') { setTried(true); setClean({}); if (Object.keys(errs1).length || anyOutside || Object.keys(reasons).length) { requestAnimationFrame(() => editBox.current?.querySelector('.bad, .err')?.scrollIntoView({ block: 'center', behavior: 'smooth' })); return; } }
		else if (!car) { setCarTried(true); return; }
		setEdit({ ...edit, saving: true });
	}
	const editDialog = edit && (
		<>
			<div className="ed-scrim" onClick={() => closeEdit(true)} />
			<div className="ed-box" role="dialog" aria-modal="true" aria-label={edit.kind === 'trip' ? T.editTrip : T.editCar} ref={editBox} tabIndex={-1}>
				<span className="grab" aria-hidden />
				<div className="ed-h"><h3>{edit.kind === 'trip' ? T.editTrip : T.editCar}</h3><button type="button" className="x" onClick={() => closeEdit(true)} aria-label={T.close}><Ic n="CloseCircle" size={20} /></button></div>
				<div className={`ed-b ${edit.kind}`}>
					{edit.carGone && <p className="alert" role="status"><Ic n="InfoCircle" size={16} /><span>{T.editCarGone}</span></p>}
					{edit.kind === 'trip' ? <>{tripStep}{!phone && <div className="ed-people">{counters(true)}</div>}</> : carStep}
				</div>
				<div className="ed-f">
					<span className="two"><small>{T.total}</small><b className="num">{total != null ? eur(total) : '—'}</b></span>
					<button type="button" className="btn-ghost2" onClick={() => closeEdit(true)}>{T.cancel}</button>
					<button type="button" className="btn-main" onClick={saveEdit} aria-busy={edit.saving || undefined}>{T.save}{edit.saving && <span className="spin sm" aria-hidden />}</button>
				</div>
			</div>
		</>
	);
	return (
		<div className="tf">
			<Top brandId={arrival.current.brand} step={step} phone={phone} brand={brand} waLink={waLink} onGo={go} onBack={step === 2 || step === 3 ? () => go(step === 3 ? 2 : 1) : undefined} provider={provider} lang={{ value: uiLang, options: langOptions, onChange: (c) => { if (isUiLang(c)) changeLang(c); } }} />
			{/* Owner, 31 Dec (same identity, choice G): the booking form's phone hero on every step: a photo band (the
			    product's photo, else the accent tint) and a white card with the title, the date tile, short lines and free
			    cancellation. Phone only (CSS). */}
			{phone && (
				<div className="ph-hero">
					<span className="ph-tint" aria-hidden>{product?.imageUrl && !coverBroken && <img className="p-img" src={product.imageUrl} alt="" referrerPolicy="no-referrer" decoding="async" onError={() => setCoverBroken(true)} />}</span>
					<div className="ph-sumcard">
						<b className="ell2" title={product?.name ?? T.heroTitle}>{product?.name ?? T.heroTitle}</b>
						<div className="sum-when">
							<DateTile date={trip.date} />
							<ul className="ilines">
								<li><Ic n={typeMeta[2]} size={14.5} /><span className="ell">{typeMeta[1]()} · {trip.round ? T.roundTrip : T.oneWay}</span></li>
								<li><i className="rdot a" aria-hidden /><span className="ell" title={trip.from?.label}>{trip.from?.label ?? <span className="muted">{T.pickup}</span>}</span></li>
								<li><i className="rdot b" aria-hidden /><span className="ell" title={trip.to?.label}>{trip.to?.label ?? <span className="muted">{T.dropoff}</span>}</span></li>
								<li><Ic n="Clock" size={14.5} /><span>{trip.date && trip.time ? <b className="num">{trip.time}</b> : <span className="muted">{T.dateNotChosen}</span>}</span></li>
							</ul>
						</div>
						{freeText && <span className="free"><Ic n="ShieldTick" v="Bold" size={14.5} />{T.freeCancel} <span>{freeText}</span></span>}
					</div>
				</div>
			)}
			<div className="wrap">
				<div className="col">
					{step !== 1 && alertBar}
					{stepBody}
				</div>
				{!phone && (
					<div ref={sideRef} className="side" style={sideTop != null ? { top: sideTop } : undefined}>
						{holdLine(false)}
						{summary}
					</div>
				)}
			</div>
			{phone && (
				<div className="pbar">
					{holdLine(true)}
					<span className="two"><small>{step === 1 || !car ? (golfPrice != null ? T.fixedPrice : T.fromPrice) : T.total}</small><b className="num">{(step === 1 || !car) && golfPrice != null ? eur(afterPromo(golfPrice, promo)) : step === 1 || !car ? (fromShown != null ? <>{promo && fromShown !== fromPrice && <s>{eur(fromPrice!)}</s>}{eur(fromShown)}</> : '—') : total != null ? <>{promo && total0 != null && total !== total0 && <s>{eur(total0)}</s>}{eur(total)}</> : '—'}</b><button type="button" className="vd" onClick={() => setSheet(true)} aria-haspopup="dialog">{T.viewDetails}<Ic n="ArrowUp2" size={11.5} v="Linear" /></button></span>
					<button type="button" className="btn-main" onClick={next} disabled={sending || (step === 3 && payBlocked)} aria-busy={nextWait || undefined}>
						{step === 1 || step === 2 ? T.next : sending ? (pay ? T.opening : T.sending) : pay ? (amountNow != null ? T.pay(amountNow >= payNow!.full, eur(amountNow)) : T.payPlain) : T.sendRequest}
						{step === 3 ? <Ic n={pay ? 'Lock1' : 'Send2'} size={16} /> : nextWait ? <span className="spin sm" aria-hidden /> : <Ic n="ArrowRight2" size={14.5} />}
					</button>
				</div>
			)}
			{phone && sheet && (
				<>
					<div className="scrim" onClick={() => setSheet(false)} />
					<div className="sheet" role="dialog" aria-modal="true" aria-label={T.yourTrip}>
						<span className="grab" aria-hidden />
						<div className="sheet-h"><h3>{T.yourTrip}</h3><button type="button" className="x" onClick={() => setSheet(false)} aria-label={T.close} autoFocus><Ic n="CloseCircle" size={20} /></button></div>
						{holdLine(false)}
						{summary}
					</div>
				</>
			)}
			{pop && <div className="pop-bd" onClick={() => setPop('')} />}
			{editDialog}
			{foot}
		</div>
	);
}
