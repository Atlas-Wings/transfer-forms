// Atlas Wings public TRANSFER form (transfer.atlaswings.ma). Ported from the approved design
// (design/transfer-form/public, owner 14 Dec 2026). 3 steps: Trip · Car · Details → "Pay €X" (Stripe, batch 11) or "Send request".
// Prices in EUR, by distance, always from the server's quote (design/transfer-form/api-contract.md).
import { applyLook, devLook, parseLook } from '../../lib/appearance';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cancelPayment, checkPromo, checkZone, getPaymentStatus, getProduct, getQuote, getSettings, isSendError, sendRequest } from '../../lib/api';
import { KIND_TYPE, zonesFor, zoneSides } from '../../lib/zones';
import { captureArrival, type Arrival } from '../../lib/arrival';
import { detectCountry, toE164 } from '../../lib/phone';
import type { End, PayChoice, Promo, PromoCheck, PromoError, Quote, QuoteBody, QuoteVehicle, Reasons, RequestBody, SendResult, TransferProduct, TransferSettings, TransferType } from '../../lib/types';
import { afterPromo, promoOff, PromoBox } from './Promo';
import { Ic, type IconName } from './Icon';
import { CountrySelect, DatePop, PlaceField, TimePop, addDays, dayText, type ListItem, type PlaceValue } from './pickers';
import { RouteMap } from './RouteMap';
import { LegalLine } from './Legal';
import { useProviderName } from '../../lib/provider';

type Step = 1 | 2 | 3 | 'done';
const TYPES: [TransferType, string, IconName][] = [['airport', 'Airport', 'Airplane'], ['cityToCity', 'City to city', 'Routing2'], ['inCity', 'In the city', 'Building'], ['golf', 'Golf', 'Flag']];
const LANGS: [string, string][] = [['en', 'English'], ['fr', 'Français'], ['es', 'Español'], ['de', 'Deutsch'], ['it', 'Italiano'], ['ar', 'العربية']];
const WHATSAPP = (import.meta.env.PUBLIC_WHATSAPP_NUMBER ?? '').replace(/\D/g, '');
const waLink = WHATSAPP ? `https://wa.me/${WHATSAPP}` : null;
const eur = (n: number) => `€${Number.isInteger(n) ? n : n.toFixed(2)}`;
/** "AT 805": 2 letters/digits + 1..4 digits (contract §d). */
const FLIGHT = /^[A-Z0-9]{2}\s?\d{1,4}$/;
const cleanFlight = (s: string) => s.toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/^([A-Z0-9]{2})\s*(\d)/, '$1 $2').slice(0, 8);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** Batch 11: the trip is kept in this tab while the client is on Stripe's page, so "cancel" can retry and "paid" can
 *  show the summary. Session storage only (this tab), removed once the booking is confirmed. */
const PAY_KEY = 'aw_transfer_pay';
type Saved = { trip: Trip; carId: string | null; extras: Record<string, number>; who: { name: string; country: string; number: string; email: string; lang: string; note: string }; choice: PayChoice; refs: { reference: string; returnReference: string | null }; amount: number | null; promo?: Promo | null };
/** Owner, 25 Dec: set when a paid booking comes back. A page the browser brings back from its back/forward cache
 *  with that trip still filled in sees it and loads again, empty. */
const DONE_KEY = 'aw_transfer_done';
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
		const m = window.matchMedia('(max-width: 767px)');
		const on = () => setPhone(m.matches);
		on();
		m.addEventListener('change', on);
		return () => m.removeEventListener('change', on);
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
const airportItems = (s: TransferSettings, prod: TransferProduct | null = null): ListItem[] => s.airports.filter((a) => !prod?.route.airportId || a.id === prod.route.airportId).map((a) => ({ id: a.id, label: a.name, sub: `${a.code} · Airport`, lat: a.lat, lng: a.lng, icon: 'Airplane' }));
const golfItems = (s: TransferSettings, prod: TransferProduct | null = null): ListItem[] => s.golfCourses.filter((g) => !prod?.route.golfCourseId || g.id === prod.route.golfCourseId).map((g) => ({ id: g.id, label: g.name, sub: 'Golf course', lat: g.lat, lng: g.lng, icon: 'Flag' }));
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
		outside_area: "We don't serve this place online yet. Ask us on WhatsApp.",
		too_far_for_in_city: 'Too far for "In the city". Choose City to city.',
		airport_required: 'One end must be an airport.',
		golf_required: 'One end must be a golf course.',
		too_soon: `Book at least ${n} hours before pickup.`,
		too_far: 'This date is too far ahead.',
		outside_hours: 'This time is outside our service hours.',
		before_arrival: 'The return must start after you arrive.',
		required: field === 'flight' || field === 'returnFlight' ? 'Enter the flight number.' : 'This is required.',
		invalid: 'Check this.',
		too_small: 'This car is too small for your group.',
		not_offered: 'This car is not offered for this trip.',
		off: field === 'tripType' ? 'Round trip is not offered for this trip. Choose One way.' : 'This type of transfer is not available.',
		// zones-contract draft 3 §7 (a transfer product in the link).
		product_mismatch: 'This link is for another type of transfer.',
		round_trip_only: 'This trip is a round trip only.',
		golf_mismatch: 'This trip goes to its own golf course only.',
		airport_mismatch: 'This trip starts or ends at its own airport only.',
		not_available: 'Online payment is not available right now. Try again in a moment.',
		full_not_allowed: 'Paying in full is not possible for this trip. Pay the deposit.',
	};
	return map[code] ?? 'Check this.';
}

// ---------------- page parts ----------------
// Owner, 26 Dec (as the booking form, Art direction's option 1): numbered dots; the label only on the current step;
// done = a check on the accent (click = back), next = its number.
function Steps({ s, onGo }: { s: Step; onGo?: (n: 1 | 2 | 3) => void }) {
	return (
		<ol className="s1" aria-label="Steps">
			{(['Trip', 'Car', 'Details'] as const).map((t, i) => {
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

/** Owner, 26 Dec: the globe (no box) + the language code; a small menu of the languages we contact clients in. The form
 *  text is English only for now, so a pick sets the contact language (the menu says so). */
function LangButton({ value, onChange }: { value: string; onChange: (code: string) => void }) {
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
	return (
		<span className="lang" ref={wrap}>
			<button type="button" className="lang-b" aria-haspopup="menu" aria-expanded={open} aria-label={`Language: ${name(value)}`} onClick={() => setOpen((o) => !o)}>
				<Ic n="Global" size={18} v="Linear" /><span className="lang-c">{value.toUpperCase()}</span>
			</button>
			{open && (
				<div className="lang-m" role="menu">
					{LANGS.map(([c, t]) => (
						<button type="button" key={c} role="menuitemradio" aria-checked={c === value} className={`lang-o${c === value ? ' on' : ''}`} onClick={() => { onChange(c); setOpen(false); }}>
							<span>{t}</span>{c === value && <Ic n="TickCircle" size={14} v="Bold" />}
						</button>
					))}
					<small className="lang-n">The form is in English for now. We contact you in the language you pick.</small>
				</div>
			)}
		</span>
	);
}

function Top({ step, phone, brand, onGo, provider = null, lang }: { step: Step | null; phone: boolean; brand: string; onGo?: (n: 1 | 2 | 3) => void; provider?: string | null; lang?: { value: string; onChange: (c: string) => void } }) {
	// Owner, 26 Dec (lockup A): the brand with "by {provider}" under it (none for the provider itself or when unknown).
	const by = provider && provider.trim().toLowerCase() !== brand.trim().toLowerCase() ? provider : null;
	return (
		<header className="top">
			<div className="top-in">
				<span className="brand"><span className="logo">{brand.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'AW'}</span><span className="two"><b className="lk-n" title={brand}>{brand}</b>{by && <small className="lk-by">by <b>{by}</b></small>}</span></span>
				{!phone && step && <Steps s={step} onGo={onGo} />}
				<span className="top-r">
					{lang && <LangButton value={lang.value} onChange={lang.onChange} />}
					{waLink && <a className="help" href={waLink} target="_blank" rel="noreferrer" aria-label="Help on WhatsApp"><Ic n="Whatsapp" size={15.5} />{!phone && 'Help'}</a>}
				</span>
			</div>
			{phone && step && step !== 'done' && <div className="top-steps"><Steps s={step} onGo={onGo} /></div>}
		</header>
	);
}

/** Owner, 25 Dec: the passengers and bags in the receipt, as the booking form's "Tickets" (name, then − N +);
 *  phone: the same block as a card in step 1, after the date and time. */
type CountRow = { k: string; t: string; s: string; n: number; min?: number; max?: number; set: (n: number) => void };
function Counters({ rows, card }: { rows: CountRow[]; card?: boolean }) {
	return (
		<div className={`tbx${card ? ' tbx-card' : ''}`} role="group" aria-label="Passengers and bags">
			<div className="lines-h"><b>Passengers and bags</b></div>
			{rows.map((r) => (
				<div key={r.k} className="tln">
					<span className="tl">{r.t} <small>{r.s}</small></span>
					<span className="cnt sm">
						<button type="button" className="cb" disabled={r.n <= (r.min ?? 0)} aria-label={`Fewer ${r.t.toLowerCase()}`} onClick={() => r.set(r.n - 1)}><Ic n="Minus" v="Linear" size={12.5} /></button>
						<b className="num" aria-live="polite">{r.n}</b>
						<button type="button" className="cb plus" disabled={r.n >= (r.max ?? 60)} aria-label={`More ${r.t.toLowerCase()}`} onClick={() => r.set(r.n + 1)}><Ic n="Add" v="Linear" size={12.5} /></button>
					</span>
				</div>
			))}
		</div>
	);
}

/** The pin is outside every zone of the product (the server's answer): a rose notice, no price. */
const ZoneOut = ({ side }: { side: 'from' | 'to' }) => (
	<p className="zone-out" role="alert">
		<Ic n="Location" size={14.5} />
		<span><b>{side === 'from' ? "We don't pick up here yet." : "We don't drop off here yet."}</b> We drive in the shaded area on the map.{waLink && <> Ask us on <a href={waLink} target="_blank" rel="noreferrer">WhatsApp</a>.</>}</span>
	</p>
);
const Err = ({ children }: { children: ReactNode }) => <p className="err" role="alert"><Ic n="Danger" size={12.5} />{children}</p>;

/** Car picture: the class's cover photo, else a drawing by size. */
function CarArt({ v }: { v: Pick<QuoteVehicle, 'capacity' | 'imageUrl' | 'name'> }) {
	// Owner, 25 Dec (with F2): a plain car image over a panel we draw in the accent (3:2 box, as the back office).
	if (v.imageUrl) return <span className="car-pic"><img className="car-img" src={v.imageUrl} alt="" loading="lazy" /></span>;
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
		<svg className="car-art" viewBox="0 0 156 76" aria-hidden>
			<ellipse cx="78" cy="68" rx="70" ry="4" fill="rgba(0,0,0,.08)" />
			<path d={body} fill="#2b2b30" /><path d={win} fill="#c9d6e2" opacity=".9" />
			<circle cx={k === 'bus' ? 32 : 38} cy="62" r="9" fill="#1d1d1f" stroke="#e9e9ec" strokeWidth="4" />
			<circle cx={k === 'bus' ? 124 : 112} cy="62" r="9" fill="#1d1d1f" stroke="#e9e9ec" strokeWidth="4" />
		</svg>
	);
}

// ---------------- the app ----------------
/** The server's limit for "Note for the driver" (POST /api/public/transfers: note > 500 → reasons.note too_long). */
const NOTE_MAX = 500;

export default function TransferApp() {
	const phone = useIsPhone();
	// Owner, 26 Dec: the provider under the brand ("by …"): the workspace's company name.
	const provider = useProviderName();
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
	const s = load.status === 'ok' ? load.settings : null;
	const [step, setStep] = useState<Step>(1);
	const [trip, setTrip] = useState<Trip>({ type: 'airport', round: false, from: null, to: null, date: null, time: null, retDate: null, retTime: null, flight: '', retFlight: '', adults: 2, children: 0, bags: 2, golfBags: 0 });
	const [pop, setPop] = useState<'' | 'pd' | 'pt' | 'rd' | 'rt'>('');
	const [pin, setPin] = useState<'from' | 'to' | null>(null);
	const [tried, setTried] = useState(false);
	const [quote, setQuote] = useState<{ q: Quote; key: string; trip: string } | null>(null);
	const [quoteBusy, setQuoteBusy] = useState(false);
	const [quoteFailed, setQuoteFailed] = useState(false);
	const [reasons, setReasons] = useState<Reasons>({});
	// The zone check of each address end: "type|lat|lng" → inside (the server's answer; missing = not known yet).
	const [zoneOk, setZoneOk] = useState<Record<string, boolean>>({});
	// The zone's name per checked pin (for the receipt's "Zone extra · Palmeraie" line).
	const [zoneName, setZoneName] = useState<Record<string, string | null>>({});
	// The transfer product of the link (?p=slug): its kind, its zones, and (golf) its one fixed price.
	const [product, setProduct] = useState<TransferProduct | null>(null);
	const [carId, setCarId] = useState<string | null>(null);
	const [extras, setExtras] = useState<Record<string, number>>({});
	const [who, setWho] = useState({ name: '', country: 'MA', number: '', email: '', lang: 'en', note: '', website: '' });
	const [sending, setSending] = useState(false);
	const [sendErr, setSendErr] = useState<string | null>(null);
	const [sent, setSent] = useState<SendResult | null>(null);
	const [choice, setChoice] = useState<PayChoice>('deposit');
	// Batch 17: the promo code (checked again when the trip, the car or the email changes; the server checks it on send).
	const [promo, setPromo] = useState<Promo | null>(null);
	const [promoErr, setPromoErr] = useState<PromoError | null>(null);
	// Back from Stripe: the "Booked" wait page, or "Payment cancelled" on step 3 (the trip kept).
	const [back, setBack] = useState<{ kind: 'paid'; ref: string; state: 'wait' | 'ok' | 'late' | 'failed' } | { kind: 'cancelled'; ref: string } | { kind: 'other'; ref: string; ok: boolean } | null>(null);
	const startedAt = useRef(new Date().toISOString());

	// Load the settings (brand + channel from the link).
	useEffect(() => {
		arrival.current = captureArrival();
		setWho((w) => ({ ...w, country: detectCountry(), lang: (navigator.language ?? 'en').slice(0, 2) in Object.fromEntries(LANGS) ? navigator.language.slice(0, 2) : 'en' }));
		const saved = readSaved();
		try { sessionStorage.removeItem(DONE_KEY); } catch { /* ignore */ }
		const ret = readBack(saved?.refs.reference ?? null);
		const slug = (new URLSearchParams(location.search).get('p') ?? '').trim().slice(0, 120);
		Promise.all([getSettings(arrival.current.brand), slug ? getProduct(arrival.current.brand, slug) : Promise.resolve(null)]).then(([r, found]) => {
			// A product whose kind the form has no type for (or that is off in the settings) is skipped: the form as today.
			const prod = found && r.status === 'ok' && r.settings.types.includes(KIND_TYPE[found.kind]) ? found : null;
			setProduct(prod);
			setLoad(r);
			if (r.status !== 'ok') return;
			// Batch 16c: the brand's look (accent, size, font) on the page, and kept for the next visit (no flash).
			const sx = r.settings as TransferSettings & { formSettings?: { appearance?: unknown } };
			applyLook({ ...parseLook(sx.appearance ?? sx.formSettings?.appearance), ...devLook() }, arrival.current.brand ?? null);
			// Coming back from Stripe with our saved trip: put it back (the quote is asked again for the summary).
			if (ret && saved && saved.refs.reference === ret.ref) {
				setTrip(saved.trip);
				setCarId(saved.carId);
				setExtras(saved.extras);
				setWho((w) => ({ ...w, ...saved.who }));
				if (saved.promo) setPromo(saved.promo);
				setChoice(saved.choice);
			} else {
				const t = prod ? KIND_TYPE[prod.kind] : r.settings.types[0] ?? 'airport';
				// Golf product: the price covers the trip there and back, so it is always a round trip.
				// Golf (roundTripOnly): always a round trip; roundTripOn false: one way only.
				setTrip((x) => ({ ...x, type: t, ...endsFor(t, r.settings, prod), ...(prod && (prod.roundTripOnly || prod.kind === 'GOLF') ? { round: true } : prod?.roundTripOn === false ? { round: false } : {}) }));
			}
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

	const set = (c: Partial<Trip>) => setTrip((t) => ({ ...t, ...c }));
	const today = s?.window.today ?? new Date().toISOString().slice(0, 10);
	const maxDay = s ? addDays(today, Math.round(s.window.maxMonthsAhead * 30.4)) : today;
	const hours = s?.window.serviceHours ?? { from: '00:00', to: '23:59' };
	const atAirport = trip.type === 'airport' && trip.from?.kind === 'airport'; // pickup AT the airport (arrival)
	const retAtAirport = trip.type === 'airport' && trip.round && trip.to?.kind === 'airport';
	// A product's own rule wins (zones-contract §6 rules.flightRequired).
	const flightNeeded = product?.rules?.flightRequired ?? !!s?.rules.flightRequiredForAirportPickup;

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
				if (live && r) { setZoneOk((m) => ({ ...m, [key]: r.served })); setZoneName((m) => ({ ...m, [key]: r.zone ? r.zone.name ?? (r.zone.radiusKm ? `up to ${r.zone.radiusKm} km` : null) : null })); }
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
		if (trip.round && (!trip.retDate || !trip.retTime)) return null;
		return {
			type: trip.type,
			tripType: trip.round ? 'roundTrip' : 'oneWay',
			from: endOf(trip.from!),
			to: endOf(trip.to!),
			pickup: { date: trip.date, time: trip.time },
			...(trip.round ? { return: { date: trip.retDate!, time: trip.retTime! } } : {}),
			adults: trip.adults,
			children: trip.children,
			bags: trip.bags,
			golfBags: trip.type === 'golf' ? trip.golfBags : 0,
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
	}, [bodyKey]); // eslint-disable-line react-hooks/exhaustive-deps

	const q = quote && quote.trip === tripKey ? quote.q : null;
	const qFresh = quote?.key === bodyKey; // false while a new total (extras) is loading
	const fitting = q?.vehicles.filter((v) => v.fits) ?? [];
	// "Best for you" = the smallest car that fits (then the cheapest).
	const best = [...fitting].sort((a, b) => a.capacity - b.capacity || a.price.total - b.price.total)[0] ?? null;
	const car = q?.vehicles.find((v) => v.vehicleClassId === carId && v.fits) ?? null;
	useEffect(() => { if (q && !car && best) setCarId(best.vehicleClassId); }, [q, car, best]);
	// ---- batch 11: pay now (Stripe) when the rule allows it; else "Send request" as before ----
	const rule = s?.payment ?? null;
	const ruleDeposit = (t: number) => (!rule || rule.depositType === 'none' ? null : rule.depositType === 'fixed' ? Math.min(t, rule.depositValue ?? 0) : Math.round(t * (rule.depositValue ?? 0)) / 100);
	// Batch 17: with a promo, the deposit is worked out on the total after it.
	const payNow = car ? (promo ? { deposit: ruleDeposit(afterPromo(car.price.total, promo)), full: afterPromo(car.price.total, promo) } : car.price.payNow ?? { deposit: ruleDeposit(car.price.total), full: car.price.total }) : null;
	const pay = !!(rule?.available && rule.depositType !== 'none' && payNow && payNow.deposit != null);
	const fullOk = pay && !!rule?.allowFullPayment && payNow!.full > payNow!.deposit!;
	const payChoice: PayChoice = fullOk && choice === 'full' ? 'full' : 'deposit';
	const amountNow = pay ? (payChoice === 'full' ? payNow!.full : payNow!.deposit!) : null;
	const fromPrice = fitting.length ? Math.min(...fitting.map((v) => v.price.total - v.price.extras)) : null;
	// Batch 17: check the code (Apply), and again (debounced) when the trip, the car or the email changes.
	// Final API: {code, kind, total (before the promo), email?}.
	const promoBody = (code: string): PromoCheck => ({ code, kind: 'transfer', total: car ? car.price.total : fromPrice ?? 0, ...(step === 3 && EMAIL.test(who.email.trim()) ? { email: who.email.trim() } : {}) });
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
	if (!trip.from) errs1.from = 'Choose where you start.';
	else if (!pinned(trip.from)) errs1.from = 'Drop a pin on the map for this address.';
	if (!trip.to) errs1.to = 'Choose where you go.';
	else if (!pinned(trip.to)) errs1.to = 'Drop a pin on the map for this address.';
	if (!trip.date) errs1.date = 'Choose a date.';
	if (!trip.time) errs1.time = 'Choose a time.';
	if (trip.round && !trip.retDate) errs1.retDate = 'Choose the return date.';
	if (trip.round && !trip.retTime) errs1.retTime = 'Choose the return time.';
	if (atAirport && (trip.flight.trim() ? !flightOk(trip.flight) : flightNeeded)) errs1.flight = trip.flight.trim() ? 'Use the format AT 805.' : 'Enter your flight number.';
	if (!atAirport && trip.flight.trim() && !flightOk(trip.flight)) errs1.flight = 'Use the format AT 805.';
	if (retAtAirport && trip.retFlight.trim() && !flightOk(trip.retFlight)) errs1.retFlight = 'Use the format AT 806.';
	const serverErr = (k: string) => (reasons[k] ? reasonText(k, reasons[k]!, s) : null);
	const step1Ok = Object.keys(errs1).length === 0 && !anyOutside && !!q && qFresh && !Object.keys(reasons).length;

	// ---- step 3 checks ----
	const e164 = who.number.trim() ? toE164(who.country, who.number) : null;
	const errs3: Partial<Record<'name' | 'phone' | 'email' | 'note', string>> = {};
	if (who.name.trim().length < 2) errs3.name = 'Enter your full name.';
	if (!who.number.trim()) errs3.phone = 'Enter your phone number.';
	else if (!e164) errs3.phone = 'This number does not look right for this country.';
	if (!EMAIL.test(who.email.trim())) errs3.email = 'Enter a valid email.';
	if (who.note.length > NOTE_MAX) errs3.note = `${NOTE_MAX} characters at most.`;
	const [tried3, setTried3] = useState(false);

	const go = useCallback((n: 1 | 2 | 3) => { setStep(n); setPop(''); setPin(null); window.scrollTo({ top: 0 }); }, []);
	const next = () => {
		if (step === 1) { setTried(true); if (step1Ok) go(2); else document.querySelector('.bad, .err')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
		else if (step === 2) { if (car && qFresh) go(3); }
		else if (step === 3) void send();
	};

	async function send() {
		setTried3(true);
		setSendErr(null);
		if (!qFresh) return; // the new total is still loading
		if (Object.keys(errs3).length || !body || !car) { document.querySelector('.det .bad, .det .err')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
		const req: RequestBody = {
			...body,
			vehicleClassId: car.vehicleClassId,
			...(trip.type === 'airport' && trip.flight.trim() ? { flight: trip.flight.trim() } : {}),
			...(retAtAirport && trip.retFlight.trim() ? { returnFlight: trip.retFlight.trim() } : {}),
			fullName: who.name.trim(),
			phone: { country: who.country, e164: e164! },
			email: who.email.trim(),
			messaging: null,
			language: who.lang,
			note: who.note.trim(),
			website: who.website,
			startedAt: startedAt.current,
			channel: arrival.current.channel,
			payment: pay ? payChoice : null,
			...(promo ? { promoCode: promo.code } : {}),
		};
		setSending(true);
		try {
			const r = await sendRequest(arrival.current.brand, req);
			if (r.payment?.checkoutUrl) {
				// Keep the trip for the way back, then go to Stripe's payment page.
				const keep: Saved = { trip, carId, extras, who: { name: who.name, country: who.country, number: who.number, email: who.email, lang: who.lang, note: who.note }, choice: payChoice, refs: { reference: r.reference, returnReference: r.returnReference }, amount: r.payment.amount, promo };
				try { sessionStorage.setItem(PAY_KEY, JSON.stringify(keep)); } catch { /* storage blocked: the pages still work, without the summary */ }
				window.location.assign(r.payment.checkoutUrl);
				return; // stays "sending" while the browser leaves
			}
			setSent(r);
			setBack(null);
			setStep('done');
			window.scrollTo({ top: 0 });
		} catch (e) {
			if (!isSendError(e)) setSendErr('We could not send your request. Try again.');
			else if (e.kind === 'validation') {
				const k = Object.keys(e.reasons)[0];
				setReasons(e.reasons);
				setSendErr(k ? `${reasonText(k, e.reasons[k]!, s)}` : 'Check your trip and try again.');
			} else if (e.kind === 'rateLimited') setSendErr(`Too many tries. Wait ${e.retryAfterSeconds ? `${Math.ceil(e.retryAfterSeconds / 60)} min` : 'a moment'} and try again.`);
			else if (e.kind === 'off') setLoad({ status: 'off', message: e.message });
			else if (e.kind === 'paymentUnavailable') setSendErr('Online payment is not available right now. Try again in a moment, or write to us on WhatsApp.');
			else if (e.kind === 'promo') { setPromo(null); setPromoErr(e.error); setSendErr('Your promo code no longer works. We took it off the total: check the new price, then send again.'); }
			else setSendErr('We could not send your request. Check your connection and try again.');
		}
		setSending(false);
	}

	// ---------------- screens ----------------
	const brand = s?.brand.name ?? 'Atlas Wings';
	if (load.status === 'loading') return <div className="tf"><Top step={null} phone={phone} brand={brand} provider={provider} /><main className="done"><span className="spin" aria-label="Loading" /></main></div>;
	if (load.status !== 'ok') {
		const off = load.status === 'off';
		return (
			<div className="tf">
				<Top step={null} phone={phone} brand={brand} provider={provider} />
				<main className="done">
					<span className="done-ic off"><Ic n={off ? 'PauseCircle' : 'Danger'} size={39.5} /></span>
					<h1>{off ? 'Transfers are paused' : load.status === 'inactive' ? 'This page is not available' : 'We could not load the form'}</h1>
					<p>{off ? load.message || 'We are not taking new transfer requests online right now. Write to us on WhatsApp and we will help you.' : load.status === 'inactive' ? 'Check the link, or write to us on WhatsApp.' : 'Check your connection and try again.'}</p>
					{load.status === 'error' ? <button type="button" className="btn-main" onClick={() => location.reload()}>Try again</button> : waLink && <a className="btn-main" href={waLink} target="_blank" rel="noreferrer"><Ic n="Whatsapp" size={16} />Write on WhatsApp</a>}
				</main>
			</div>
		);
	}
	const S = s!;
	const typeMeta = TYPES.find((t) => t[0] === trip.type)!;
	// Golf product (zones-contract draft 2): ONE fixed price for the whole trip there and back; no km in the price words.
	const golfPrice = product?.kind === 'GOLF' && product.fixedPrice ? product.fixedPrice : null;
	const legKm = q?.route.outbound.km ?? null;
	const people = trip.adults + trip.children;
	const bagsAll = trip.bags + (trip.type === 'golf' ? trip.golfBags : 0);
	const peopleText = `${trip.adults} ${trip.adults === 1 ? 'adult' : 'adults'}${trip.children ? `, ${trip.children} ${trip.children === 1 ? 'child' : 'children'}` : ''} · ${bagsAll} ${bagsAll === 1 ? 'bag' : 'bags'}`;
	const total0 = car && qFresh ? car.price.total : null;
	// Batch 17: the total after the promo (what is paid); total0 = before it (shown struck).
	const total = total0 != null ? afterPromo(total0, promo) : null;
	const fromShown = fromPrice != null ? afterPromo(fromPrice, promo) : null;
	const promoProps = { promo, err: promoErr, onApply: applyPromo, onRemove: removePromo, money: eur, disabled: sending };
	const freeUntil = q?.freeCancellationUntil ? new Date(q.freeCancellationUntil) : null;
	const freeText = freeUntil ? `until ${freeUntil.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Casablanca' })}, ${freeUntil.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Casablanca' })}` : null;
	const near = S.serviceArea[0] ? { lat: S.serviceArea[0].lat, lng: S.serviceArea[0].lng, radiusKm: S.serviceArea[0].radiusKm } : null;
	const pt = (p: PlaceValue | null) => (pinned(p) ? { lat: p!.lat!, lng: p!.lng! } : null);

	const Route = ({ big }: { big?: boolean }) => (
		<div className="sum-route">
			{(['from', 'to'] as const).map((k, i) => {
				const p = trip[k];
				return (
					<span key={k} className="sr">
						{i === 1 && <span className="sr-line" />}
						<i className={k === 'from' ? 'a' : 'b'} />
						<span className="two"><b className={big ? '' : 'ell'} title={p?.label}>{p?.label ?? (k === 'from' ? 'Pickup' : 'Drop-off')}</b><small className={big ? '' : 'ell'}>{p?.sub ?? '—'}</small></span>
					</span>
				);
			})}
		</div>
	);
	const whenText = trip.date ? `${dayText(trip.date)}${trip.time ? ' · ' : ''}` : '';

	// ---- step 1: trip ----
	const placeErr = (k: 'from' | 'to') => {
		if (outside[k]) return <ZoneOut side={k} />;
		const t = (tried && errs1[k]) || serverErr(k);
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
				invalid={!!((tried && errs1[k]) || reasons[k] || outside[k])}
				error={placeErr(k)}
				onChange={(nv) => { set({ [k]: nv } as Partial<Trip>); setReasons({}); }}
				onDropPin={() => setPin(k)}
				dropping={pin === k}
			/>
		);
	};
	const map = (small?: boolean) => (
		<RouteMap
			a={pt(trip.from)}
			b={pt(trip.to)}
			info={q ? q.route.outbound : null}
			pick={pin}
			small={small}
			center={near ?? undefined}
			zones={zonesFor(S, product)}
			showArea={anyOutside || product?.kind === 'GOLF'}
			areaLabel={product?.kind === 'GOLF' ? 'Pickup area' : undefined}
			onPick={(side, lat, lng) => {
				const cur = trip[side];
				set({ [side]: { kind: 'address', label: cur?.kind === 'address' ? cur.label : 'Pinned place', sub: `Pin · ${lat.toFixed(4)}, ${lng.toFixed(4)}`, lat, lng, icon: 'Location' } } as Partial<Trip>);
				setPin(null);
				setReasons({});
			}}
		/>
	);
	const dateTime = (ret: boolean) => {
		const d = ret ? trip.retDate : trip.date, t = ret ? trip.retTime : trip.time;
		const pd = ret ? 'rd' : 'pd', ptk = ret ? 'rt' : 'pt';
		const timeLabel = !ret && atAirport ? 'Landing time' : 'Pickup time';
		const dErr = (tried && (ret ? errs1.retDate : errs1.date)) || serverErr(ret ? 'return' : 'pickup');
		const tErr = tried && (ret ? errs1.retTime : errs1.time);
		return (
			<div className="dt">
				<div className="dt-h">{ret ? <><Ic n="ArrowSwapHorizontal" size={14.5} />Return</> : <><Ic n="Calendar" size={14.5} />{trip.round ? 'Outbound' : 'Pickup'}</>}</div>
				<div className="dt-row">
					<button type="button" className={`fld${pop === pd ? ' focus' : ''}${dErr ? ' bad' : ''}`} onClick={() => setPop(pop === pd ? '' : pd)} aria-expanded={pop === pd}>
						<small>Date</small><b>{d ? dayText(d, !trip.round && !ret) : <span className="ph">Choose</span>}</b><Ic n="Calendar" size={15.5} />
					</button>
					<button type="button" className={`fld${pop === ptk ? ' focus' : ''}${tErr ? ' bad' : ''}`} onClick={() => setPop(pop === ptk ? '' : ptk)} aria-expanded={pop === ptk}>
						<small>{timeLabel}</small><b className="num">{t ?? <span className="ph">--:--</span>}</b><Ic n="Clock" size={15.5} />
					</button>
				</div>
				{pop === pd && (
					<div className="pop-anchor" onMouseDown={(e) => e.stopPropagation()}>
						<DatePop value={d} min={ret ? trip.date ?? today : today} max={maxDay} note={`Book at least ${S.window.minNoticeHours} hours before pickup.`} onPick={(iso) => { set(ret ? { retDate: iso } : { date: iso, ...(trip.retDate && trip.retDate < iso ? { retDate: null } : {}) }); setPop(t ? '' : ptk); }} />
					</div>
				)}
				{pop === ptk && (
					<div className="pop-anchor r">
						<TimePop value={t} from={hours.from} to={hours.to} note={!ret && atAirport ? 'Pick the time your flight lands. Your driver is there when you come out.' : 'The time your driver picks you up.'} onDone={(hhmm) => { set(ret ? { retTime: hhmm } : { time: hhmm }); setPop(''); }} />
					</div>
				)}
				{(dErr || tErr) && <Err>{dErr || tErr}</Err>}
			</div>
		);
	};
	const flightBox = (ret: boolean) => {
		const v = ret ? trip.retFlight : trip.flight;
		const err = tried && (ret ? errs1.retFlight : errs1.flight);
		const ok = v.trim() && flightOk(v);
		const optional = ret || !atAirport || !flightNeeded;
		return (
			<div className="flight">
				<label className={`fld wide in-fld${ok ? ' ok' : ''}${err ? ' bad' : ''}`}>
					<small>{ret ? 'Return flight' : 'Flight number'}{optional && <em> · optional</em>}</small>
					<input value={v} onChange={(e) => set(ret ? { retFlight: cleanFlight(e.target.value) } : { flight: cleanFlight(e.target.value) })} placeholder="e.g. AT 805" maxLength={8} autoComplete="off" spellCheck={false} aria-invalid={!!err} />
					{ok ? <Ic n="TickCircle" v="Bold" size={16} /> : <Ic n="Airplane" size={16} />}
				</label>
				{err ? <Err>{err}</Err> : <p className="hint"><Ic n={ok ? 'TickCircle' : 'Airplane'} size={12.5} />{ok ? 'Format looks right. It helps your driver know when you land.' : ret ? 'Your flight home, so we plan the pickup.' : 'It helps your driver know when you land.'}</p>}
			</div>
		);
	};
	const countRows: CountRow[] = [
		{ k: 'adults', t: 'Adults', s: 'Age 12+', n: trip.adults, min: 1, set: (n) => set({ adults: n }) },
		{ k: 'children', t: 'Children', s: 'Age 0–11', n: trip.children, set: (n) => set({ children: n }) },
		{ k: 'bags', t: 'Bags', s: 'Suitcases', n: trip.bags, set: (n) => set({ bags: n }) },
		...(trip.type === 'golf' ? [{ k: 'golf', t: 'Golf bags', s: 'Full size', n: trip.golfBags, set: (n: number) => set({ golfBags: n }) }] : []),
	];
	const counters = (card?: boolean) => <Counters rows={countRows} card={card} />;
	const tripStep = (
		<>
			<div className="hero">
				<h1>{product ? product.name : 'Book a private transfer'}</h1>
				<p>{product?.shortDescription || S.texts.intro || 'A fixed price for your trip, not a meter. Your driver meets you and helps with your bags.'}</p>
			</div>
			{S.texts.infoBox && <p className="info-box"><Ic n="InfoCircle" size={14.5} />{S.texts.infoBox}</p>}
			<section className="card trip">
				{product ? (
					<div className="prod-k"><span className="type on"><Ic n={typeMeta[2]} size={16} v="Bold" />{typeMeta[1]}</span>{golfPrice != null && <span className="prod-fp"><b className="num">{eur(golfPrice)}</b><small>fixed price · there and back</small></span>}</div>
				) : <div className="types" role="radiogroup" aria-label="Type of transfer">
					{TYPES.filter(([k]) => S.types.includes(k)).map(([k, t, ic]) => (
						<button type="button" key={k} role="radio" aria-checked={k === trip.type} className={`type${k === trip.type ? ' on' : ''}`} onClick={() => { if (k !== trip.type) { set({ type: k, ...endsFor(k, S), flight: '', retFlight: '' }); setReasons({}); setPin(null); } }}>
							<Ic n={ic} size={16} v={k === trip.type ? 'Bold' : 'Bulk'} />{t}
						</button>
					))}
				</div>}
				{S.roundTrip && golfPrice == null && !product?.roundTripOnly && product?.roundTripOn !== false && (
					<div className="seg" role="radiogroup" aria-label="One way or round trip">
						<button type="button" role="radio" aria-checked={!trip.round} className={!trip.round ? 'on' : ''} onClick={() => set({ round: false })}><Ic n="ArrowRight" v="Linear" size={13.5} />One way</button>
						<button type="button" role="radio" aria-checked={trip.round} className={trip.round ? 'on' : ''} onClick={() => set({ round: true })}><Ic n="ArrowSwapHorizontal" v="Linear" size={13.5} />Round trip{S.roundTripDiscountPercent > 0 && <em>−{S.roundTripDiscountPercent}%</em>}</button>
					</div>
				)}
				<div className="route">
					<div className="places">
						{placeField('from')}
						<span className="pl-line" />
						{placeField('to')}
						{golfPrice == null && <button type="button" className="swap" aria-label="Swap from and to" onClick={() => { set({ from: trip.to, to: trip.from }); setReasons({}); }}><Ic n="ArrowSwapVertical" v="Linear" size={16} /></button>}
					</div>
				</div>
				{/* Owner, 25 Dec: the map is under the receipt (desktop); on phone right after From / To. */}
				{phone && map(true)}
				<div className={`when${trip.round ? ' two-legs' : ''}`}>{dateTime(false)}{trip.round && dateTime(true)}</div>
				{trip.type === 'airport' && <div className={trip.round && retAtAirport ? 'when two-legs' : ''}>{flightBox(false)}{retAtAirport && flightBox(true)}</div>}
				{phone && counters(true)}
				{quoteFailed && <Err>We could not get the price. Check your connection; it tries again when you change the trip.</Err>}
				{reasons.tickets && <Err>{reasonText('tickets', reasons.tickets, S)}</Err>}
				{reasons.type && <Err>{reasonText('type', reasons.type, S)}</Err>}
				{reasons.tripType && <Err>{reasonText('tripType', reasons.tripType, S)}</Err>}
			</section>
		</>
	);

	// ---- step 2: car ----
	const carStep = q && (
		<>
			<div className="h2r"><h2>Choose your car</h2><span className="muted">For {people} {people === 1 ? 'person' : 'people'} and {bagsAll} {bagsAll === 1 ? 'bag' : 'bags'}{golfPrice != null ? ' · one fixed golf price' : ` · ${legKm} km`}</span></div>
			<div className="cars" role="radiogroup" aria-label="Car">
				{[...q.vehicles].sort((x, y) => Number(!x.fits) - Number(!y.fits)).map((v) => {
					const on = v.vehicleClassId === car?.vehicleClassId, small = !v.fits;
					const vc = S.vehicleClasses.find((c) => c.id === v.vehicleClassId);
					const why = v.tooSmall === 'bags' ? `${bagsAll} bags` : `${people} people`;
					return (
						<label key={v.vehicleClassId} className={`carc${on ? ' on' : ''}${small ? ' dis' : ''}`}>
							<input type="radio" name="car" className="sr-only" checked={on} disabled={small} onChange={() => setCarId(v.vehicleClassId)} />
							<span className="car-ph"><CarArt v={v} />{best?.vehicleClassId === v.vehicleClassId && <span className="car-tag good">Best for you</span>}</span>
							<span className="car-b">
								<span className="car-t"><b>{v.name}</b>{vc?.description && <small className="muted">{vc.description}</small>}</span>
								<span className="car-cap"><span><Ic n="Profile2User" size={13.5} />Up to {v.capacity}</span>{v.maxBags != null && <span><Ic n="Bag2" size={13.5} />{v.maxBags} bags</span>}</span>
								{small ? <span className="car-no"><Ic n="InfoCircle" size={12.5} />Too small for {why}</span>
									: <span className="car-p"><b className="num">{promo && <s>{eur(v.price.total - v.price.extras)}</s>}{eur(afterPromo(v.price.total - v.price.extras, promo))}</b><small className="muted">{golfPrice != null ? 'fixed price, there and back' : trip.round ? 'both ways' : 'whole car, fixed price'}</small></span>}
							</span>
							<span className={`radio${on ? ' on' : ''}`} />
						</label>
					);
				})}
			</div>
			{S.extras.length > 0 && (
				<section className="card extras">
					<div className="h3r"><h3>Extras</h3><small className="muted">Optional</small></div>
					{S.extras.map((x) => {
						const n = extras[x.id] ?? 0;
						const toggle = x.maxQuantity === 1;
						return (
							<div key={x.id} className="ex">
								<span className="two grow"><b>{x.name}</b></span>
								<span className="ex-p num">{x.price ? eur(x.price) : 'Free'}{x.price && !toggle ? <small> each</small> : null}</span>
								{toggle ? (
									<button type="button" role="switch" aria-checked={n > 0} aria-label={x.name} className={`sw${n ? ' on' : ''}`} onClick={() => setExtras({ ...extras, [x.id]: n ? 0 : 1 })}><i /></button>
								) : (
									<span className="mini-stp">
										<button type="button" className="rb sm" disabled={!n} aria-label={`Less ${x.name}`} onClick={() => setExtras({ ...extras, [x.id]: n - 1 })}><Ic n="Minus" v="Linear" size={12.5} /></button>
										<b className="num">{n}</b>
										<button type="button" className="rb sm on" disabled={n >= x.maxQuantity} aria-label={`More ${x.name}`} onClick={() => setExtras({ ...extras, [x.id]: n + 1 })}><Ic n="Add" v="Linear" size={12.5} /></button>
									</span>
								)}
							</div>
						);
					})}
				</section>
			)}
		</>
	);

	// ---- step 3: details ----
	const bad3 = (k: keyof typeof errs3) => (tried3 ? errs3[k] : undefined);
	const detailsStep = (
		<>
			{back?.kind === 'cancelled' && (
				<div className="pay-back" role="status">
					<span className="pl-ic2"><Ic n="InfoCircle" size={20} /></span>
					<span className="two"><b>Payment cancelled — try again</b><small className="muted">Nothing was charged. Your trip is kept: check it and pay again when you are ready.</small></span>
				</div>
			)}
			<div className="h2r"><h2>Your details</h2><span className="muted">We send the booking to this email.</span></div>
			<section className="card det">
				<div className="grid">
					<div className={`f${bad3('name') ? ' bad' : ''}`}>
						<label htmlFor="tf-name">Full name<small>As on your passport</small></label>
						<input id="tf-name" className="in" value={who.name} onChange={(e) => setWho({ ...who, name: e.target.value })} autoComplete="name" maxLength={120} aria-invalid={!!bad3('name')} />
						{bad3('name') && <Err>{bad3('name')}</Err>}
					</div>
					<div className={`f${bad3('phone') ? ' bad' : ''}`}>
						<label htmlFor="tf-phone">Phone<small>For your driver, on the day</small></label>
						<div className="in pre">
							<CountrySelect value={who.country} onChange={(c) => setWho({ ...who, country: c })} />
							<input id="tf-phone" value={who.number} onChange={(e) => setWho({ ...who, number: e.target.value.replace(/[^\d ()-]/g, '').slice(0, 20) })} inputMode="tel" autoComplete="tel-national" aria-invalid={!!bad3('phone')} />
						</div>
						{bad3('phone') && <Err>{bad3('phone')}</Err>}
					</div>
					<div className={`f${bad3('email') ? ' bad' : ''}`}>
						<label htmlFor="tf-email">Email<small>We send the confirmation here</small></label>
						<input id="tf-email" className="in" type="email" value={who.email} onChange={(e) => setWho({ ...who, email: e.target.value })} autoComplete="email" maxLength={200} aria-invalid={!!bad3('email')} />
						{bad3('email') && <Err>{bad3('email')}</Err>}
					</div>
					<div className="f">
						<label htmlFor="tf-lang">Language<small>To talk with you</small></label>
						<span className="in sel">
							<select id="tf-lang" value={who.lang} onChange={(e) => setWho({ ...who, lang: e.target.value })}>{LANGS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
							<Ic n="ArrowDown2" size={12.5} />
						</span>
					</div>
				</div>
				<div className={`f${bad3('note') ? ' bad' : ''}`}>
					<label htmlFor="tf-note">Note for the driver<small>Optional · e.g. a child seat for a 2-year-old, a wheelchair</small></label>
					<textarea id="tf-note" className="in area" value={who.note} onChange={(e) => setWho({ ...who, note: e.target.value.slice(0, NOTE_MAX) })} placeholder="Anything your driver should know" maxLength={NOTE_MAX} aria-describedby="tf-note-n" />
					{/* Owner, 22 Dec: a counter under every textarea ("0/500"), amber near the limit, red at it. */}
					<small id="tf-note-n" className={`cnt${who.note.length >= NOTE_MAX ? ' max' : who.note.length >= NOTE_MAX * 0.9 ? ' near' : ''}`} aria-live="polite">{who.note.length}/{NOTE_MAX}</small>
					{bad3('note') && <Err>{bad3('note')}</Err>}
				</div>
				{/* Anti-spam: a field people never see (bots fill it). */}
				<input className="hp" tabIndex={-1} autoComplete="off" aria-hidden value={who.website} onChange={(e) => setWho({ ...who, website: e.target.value })} name="website" />
			</section>
			{/* Batch 17: phone has no summary panel: the promo code is a card here, above the pay choice. */}
			{phone && <section className="card pc-card"><PromoBox {...promoProps} total={total0} off={promo && total0 != null ? promoOff(total0, promo) : null} /></section>}
			{pay && payNow ? (
				<section className="card pay-now" aria-labelledby="tf-pay-h">
					<div className="h3r"><h3 id="tf-pay-h">How do you want to pay?</h3></div>
					{/* Batch 12, like Headout's "Select your payment method": the ways to pay (all on Stripe's page). */}
					<div className="paym">
						<span className="paym-l"><Ic n="Lock1" size={12.5} />Secure payment by Stripe</span>
						<span className="paym-c" aria-label="Pay with">{['Visa', 'Mastercard', 'Amex', 'Apple Pay', 'Google Pay'].map((m) => <i key={m}>{m}</i>)}</span>
					</div>
					{fullOk ? (
						<div className="payopts" role="radiogroup" aria-label="How much to pay now">
							{(['deposit', 'full'] as const).map((k) => {
								const on = payChoice === k, amt = k === 'full' ? payNow.full : payNow.deposit!;
								const rest = Math.round((payNow.full - amt) * 100) / 100;
								return (
									<label key={k} className={`payopt${on ? ' on' : ''}`}>
										<input type="radio" name="pay" className="sr-only" checked={on} onChange={() => setChoice(k)} />
										<span className={`radio${on ? ' on' : ''}`} />
										<span className="two grow"><b>{k === 'full' ? 'Full price' : 'Deposit'}</b><small className="muted">{rest > 0 ? `${eur(rest)} on the day, to your driver` : 'Nothing to pay on the day'}</small></span>
										<b className="num payopt-a">{eur(amt)}</b>
									</label>
								);
							})}
						</div>
					) : (
						<p className="pay-one">
							<span className="pl-ic2"><Ic n="Wallet2" size={20} /></span>
							<span className="two">
								<b>Pay now {eur(payNow.deposit!)} (deposit){payNow.full - payNow.deposit! > 0 ? `, ${eur(Math.round((payNow.full - payNow.deposit!) * 100) / 100)} on the day` : ''}</b>
								<small className="muted">The rest goes to your driver on the day, in cash or by card.</small>
							</span>
						</p>
					)}
					<small className="pay-note"><Ic n="Clock" size={12.5} />Your car is held for {rule?.timeToPayMinutes ?? 30} minutes while you pay.</small>
				</section>
			) : (
				<section className="card pay-later">
					<span className="pl-ic2"><Ic n="Wallet2" size={20} /></span>
					<span className="two"><b>Nothing to pay now</b><small className="muted">Send your request. We confirm by email or WhatsApp, usually within 1 hour, and tell you how to pay.</small></span>
				</section>
			)}
			{sendErr && <Err>{sendErr}</Err>}
			{!phone && (
				<>
					<button type="button" className="btn-main w big" onClick={() => void send()} disabled={sending}>
						{sending ? <span className="spin sm" /> : <Ic n={pay ? 'Lock1' : 'Send2'} size={16} />}
						{sending ? (pay ? 'Opening the payment…' : 'Sending…') : pay && amountNow != null ? `Pay ${eur(amountNow)}` : `Send request · ${total != null ? eur(total) : ''}`}
					</button>
					<LegalLine brandName={brand} brandId={arrival.current.brand} paying={pay} />
				</>
			)}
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
	const legsTotal = car ? car.price.outbound.total + (car.price.return?.total ?? 0) + car.price.discount - zoneSum : 0;
	const summary = (
		<div className="rshape">
			<aside className="sum" aria-label="Your trip">
				<div className="sum-top">
					<span className="sum-k"><Ic n={typeMeta[2]} size={12.5} />{typeMeta[1]} · {trip.round ? 'Round trip' : 'One way'}</span>
					<Route />
				</div>
				<div className="sum-b">
					<ul className="ilines">
						<li><Ic n="Calendar" size={14.5} /><span>{trip.date ? <>{whenText}<b className="num">{trip.time}</b>{trip.type === 'airport' && trip.flight.trim() ? ` · ${trip.flight.trim()}` : ''}</> : <span className="muted">Date and time: not chosen</span>}</span></li>
						{trip.round && <li><Ic n="ArrowSwapHorizontal" size={14.5} /><span>{trip.retDate ? <>Return {dayText(trip.retDate)}{trip.retTime && <> · <b className="num">{trip.retTime}</b></>}</> : <span className="muted">Return: not chosen</span>}</span></li>}
						{step === 3 && <li><Ic n="Profile2User" size={14.5} /><span>{peopleText}</span></li>}
						<li><Ic n="Car" size={14.5} /><span>{step !== 1 && car ? `${car.name} · up to ${car.capacity}` : <span className="muted">Car: next step</span>}</span></li>
					</ul>
					{step !== 3 && counters()}
					{freeText && <span className="free"><Ic n="ShieldTick" v="Bold" size={14.5} />Free cancellation <span>{freeText}</span></span>}
					{step !== 1 && car ? (
						<>
							<div className="lines">
								<div className="ln">{golfPrice != null ? <span>Golf trip · there and back</span> : <span>{car.name} · {legKm} km{trip.round && <small> × 2</small>}</span>}<span className="num">{eur(legsTotal)}</span></div>
								{zoneSum > 0 && <div className="ln"><span>Pickup zone{zoneLabel ? ` · ${zoneLabel}` : ''}{zoneLegs > 1 && <small> × {zoneLegs}</small>}</span><span className="num">{eur(zoneSum)}</span></div>}
								{extraLines.map((x) => <div key={x.id} className="ln"><span>{x.name}{(extras[x.id] ?? 0) > 1 || x.maxQuantity > 1 ? <small> × {extras[x.id]}</small> : null}</span><span className={`num${x.price ? '' : ' good'}`}>{x.price ? eur(x.price * (extras[x.id] ?? 0)) : 'Free'}</span></div>)}
								{car.price.discount > 0 && <div className="ln"><span>Round trip −{S.roundTripDiscountPercent}%</span><span className="num good">−{eur(car.price.discount)}</span></div>}
							</div>
							<PromoBox {...promoProps} total={total0} off={promo && total0 != null ? promoOff(total0, promo) : null} />
							<div className="tot"><span>Total</span><b className="num">{promo && total0 != null && total !== total0 && <s>{eur(total0)}</s>}{total != null ? eur(total) : '…'}</b></div>
							<small className="tot-n">{pay && amountNow != null && total != null ? `Fixed price for the whole car. Pay ${eur(amountNow)} now${total - amountNow > 0 ? `, ${eur(Math.round((total - amountNow) * 100) / 100)} on the day` : ''}.` : 'Fixed price for the whole car. Nothing to pay now.'}</small>
						</>
					) : (
						<>
							{golfPrice != null ? (
								<div className="tot from"><span>Fixed price</span><b className="num">{promo && <s>{eur(golfPrice)}</s>}{eur(afterPromo(golfPrice, promo))}</b><small className="muted">there and back</small></div>
							) : <div className="tot from"><span>From</span><b className="num">{promo && fromPrice != null && fromShown !== fromPrice && <s>{eur(fromPrice)}</s>}{fromShown != null ? eur(fromShown) : quoteBusy ? '…' : '—'}</b>{legKm != null && <small className="muted">for {legKm} km</small>}</div>}
							<PromoBox {...promoProps} total={fromPrice} off={null} note={promo ? 'Taken off every car in the next step. Transfers are included in this code.' : undefined} />
						</>
					)}
					{!phone && step !== 3 && (
						<button type="button" className="btn-main" onClick={next} disabled={step === 1 ? quoteBusy && !q : !car}>
							<span>{step === 1 ? 'Next: choose your car' : 'Next: your details'}</span><Ic n="ArrowRight" v="Linear" size={16} />
						</button>
					)}
				</div>
			</aside>
		</div>
	);

	// ---- done ----
	if (step === 'done' && sent && back?.kind === 'other') {
		return (
			<div className="tf">
				<Top step={null} phone={phone} brand={brand} provider={provider} />
				<main className="done">
					{back.ok ? <span className="done-ic"><Ic n="TickCircle" v="Bold" size={39.5} /></span> : <span className="done-ic off"><Ic n="InfoCircle" size={39.5} /></span>}
					<h1>{back.ok ? 'Thank you' : 'Payment cancelled'}</h1>
					<p>{back.ok ? "We've received your payment. We'll confirm your booking by email and WhatsApp soon." : 'Nothing was charged. You can pay later with the same link.'}</p>
					<div className="ref"><small>Your reference</small><b className="mono">{back.ref}</b></div>
					<button type="button" className="btn-ghost" onClick={() => { setSent(null); setBack(null); setStep(1); window.scrollTo({ top: 0 }); }}><Ic n="Add" v="Linear" size={14.5} />Book a transfer</button>
				</main>
			</div>
		);
	}
	if (step === 'done' && sent) {
		const first = who.name.trim().split(/\s+/)[0];
		const paid = back?.kind === 'paid' ? back.state : null;
		const savedPay = paid ? paidSaved.current : null;
		if (paid === 'wait' || paid === 'failed') {
			return (
				<div className="tf">
					<Top step={null} phone={phone} brand={brand} provider={provider} />
					<main className="done">
						{paid === 'wait' ? <span className="spin" aria-hidden /> : <span className="done-ic off"><Ic n="CloseCircle" size={39.5} /></span>}
						<h1>{paid === 'wait' ? 'Confirming your payment…' : 'Payment not completed'}</h1>
						<p>{paid === 'wait' ? 'This takes a few seconds. Please keep this page open.' : 'The time to pay ran out, or the payment did not go through. Nothing was charged. You can book again.'}</p>
						<div className="ref"><small>Your reference</small><b className="mono">{sent.reference}</b></div>
						{paid === 'failed' && <button type="button" className="btn-main" onClick={() => { setBack(null); setSent(null); setStep(savedPay ? 3 : 1); try { sessionStorage.removeItem(PAY_KEY); sessionStorage.removeItem(DONE_KEY); } catch { /* ignore */ } }}><Ic n="ArrowLeft" v="Linear" size={16} />Try again</button>}
					</main>
				</div>
			);
		}
		const booked = paid === 'ok' || paid === 'late';
		const paidAmount = savedPay?.amount ?? amountNow;
		return (
			<div className="tf">
				<Top step="done" phone={phone} brand={brand} provider={provider} />
				<main className="done">
					<span className="done-ic"><Ic n="TickCircle" v="Bold" size={39.5} /></span>
					{/* Owner, 23 Dec: never "Booked" or "confirmed": the team confirms the request. */}
					<h1>Request received</h1>
					<p>
						{booked
							? `Thank you${first ? `, ${first}` : ''}. We've received your request and your payment${paidAmount != null ? ` of ${eur(paidAmount)}` : ''}. We'll confirm your booking by email and WhatsApp soon.`
							: S.texts.thankYou || `Thank you${first ? `, ${first}` : ''}. We've received your request. We'll confirm it by email and WhatsApp soon.`}
					</p>
					<div className="ref"><small>Your reference</small><b className="mono">{sent.reference}</b>{sent.returnReference && <><small>Return</small><b className="mono">{sent.returnReference}</b></>}</div>
					<div className="d-card">
						<Route big />
						<ul className="ilines">
							<li><Ic n="Calendar" size={14.5} />{trip.date && dayText(trip.date)} · {trip.time}{trip.type === 'airport' && trip.flight.trim() ? ` · ${trip.flight.trim()}` : ''}</li>
							{trip.round && trip.retDate && <li><Ic n="ArrowSwapHorizontal" size={14.5} />Return {dayText(trip.retDate)} · {trip.retTime}</li>}
							<li><Ic n="Car" size={14.5} />{car?.name} · {peopleText}</li>
							<li><Ic n="Wallet2" size={14.5} />{booked && paidAmount != null ? <>Paid {eur(paidAmount)}{total != null && total - paidAmount > 0 ? ` · ${eur(Math.round((total - paidAmount) * 100) / 100)} on the day` : ''}</> : <>{total != null && eur(total)} · nothing paid yet</>}</li>
						</ul>
						<div className="d-next"><b>What happens next</b><ol><li>We check your request and confirm it.</li><li>The day before, you get your driver's name and phone.</li><li>Your driver waits for you{atAirport ? ' with a name sign' : ''}.</li></ol></div>
					</div>
					<button type="button" className="btn-ghost" onClick={() => { setSent(null); setBack(null); setStep(1); setCarId(null); setExtras({}); setTried(false); setTried3(false); window.scrollTo({ top: 0 }); }}><Ic n="Add" v="Linear" size={14.5} />Book another transfer</button>
				</main>
			</div>
		);
	}

	const stepBody = step === 1 ? tripStep : step === 2 ? carStep : detailsStep;
	return (
		<div className="tf">
			<Top step={step} phone={phone} brand={brand} onGo={go} provider={provider} lang={{ value: who.lang, onChange: (c) => setWho((w) => ({ ...w, lang: c })) }} />
			{phone && step !== 1 && (
				<div className="ph-sum">
					<span className="two"><b className="ell">{trip.from?.label} → {trip.to?.label}</b><small>{trip.date && dayText(trip.date)} · {trip.time} · {people} {people === 1 ? 'person' : 'people'}</small></span>
					<button type="button" className="lnk" onClick={() => go(1)}>Edit</button>
				</div>
			)}
			<div className="wrap">
				<div className="col">
					{step !== 1 && !phone && <button type="button" className="back" onClick={() => go(step === 2 ? 1 : 2)}><Ic n="ArrowLeft" v="Linear" size={14.5} />{step === 2 ? 'Trip' : 'Car'}</button>}
					{stepBody}
				</div>
				{!phone && (
					<div ref={sideRef} className="side" style={sideTop != null ? { top: sideTop } : undefined}>
						{summary}
						{step === 1 && <div className="side-map">{map()}</div>}
					</div>
				)}
			</div>
			{phone && (
				<div className="pbar">
					<span className="two"><small>{step === 1 ? (golfPrice != null ? 'Fixed price' : 'From') : 'Total'}</small><b className="num">{step === 1 && golfPrice != null ? eur(afterPromo(golfPrice, promo)) : step === 1 ? (fromShown != null ? <>{promo && fromShown !== fromPrice && <s>{eur(fromPrice!)}</s>}{eur(fromShown)}</> : '—') : total != null ? <>{promo && total0 != null && total !== total0 && <s>{eur(total0)}</s>}{eur(total)}</> : '—'}</b></span>
					<button type="button" className="btn-main" onClick={next} disabled={sending || (step === 2 && !car)}>
						{step === 1 ? 'Choose your car' : step === 2 ? 'Next: your details' : sending ? (pay ? 'Opening…' : 'Sending…') : pay && amountNow != null ? `Pay ${eur(amountNow)}` : 'Send request'}
						<Ic n={step === 3 ? (pay ? 'Lock1' : 'Send2') : 'ArrowRight'} v={step === 3 ? 'Bulk' : 'Linear'} size={16} />
					</button>
				</div>
			)}
			{pop && <div className="pop-bd" onClick={() => setPop('')} />}
		</div>
	);
}
