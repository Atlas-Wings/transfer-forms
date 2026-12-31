// Local dev only (PUBLIC_USE_MOCK=true): a fake back office that follows api-contract.md.
// Distances are the straight line × 1.3 at 60 km/h (the backend's no-key estimate). Example fares, not real ones.
// ?mock_off=1 shows the "form is off" page (?mock_off=later: the next hold, promo or send is refused). Payment (batch 11): ?mock_pay=none | fixed (default: 30 % deposit + full
// allowed). "Pay" goes straight to ?paid=REF (a stand-in for Stripe's page); the status turns CONFIRMED on the 3rd ask.
import type { End, FormOff, Hold, HoldBody, HoldError, LoadResult, PaymentRule, PaymentState, Promo, PromoCheck, PromoError, Quote, QuoteBody, QuoteResult, Reasons, RequestBody, RoadAnswer, SendResult, TransferProduct, TransferSettings, TransferType, ZoneAnswer } from './types';
import { encodePolyline } from './polyline';
import { KIND_TYPE, zoneAnswerOf, zoneSides } from './zones';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Casablanca' });

// Owner, 25 Dec: plain car drawings (the form draws the accent panel behind them, as the back office does).
const svgUrl = (x: string) => `data:image/svg+xml,${encodeURIComponent(x)}`;
const IMG_CAR = svgUrl("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 150'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#d9efe7'/><stop offset='1' stop-color='#a9d8c6'/></linearGradient></defs><g transform='translate(0 22)'><ellipse cx='120' cy='100' rx='108' ry='6' fill='#000' opacity='.18'/><path d='M14 78c0-12 6-19 18-21l38-6 30-22c6-4 12-6 20-6h46c9 0 16 3 22 9l20 20 16 3c8 2 12 7 12 15v10c0 4-3 7-7 7H21c-4 0-7-3-7-7z' fill='#f4f5f7' stroke='#c7ccd3' stroke-width='2'/><path d='M80 52l26-19c4-3 9-4 14-4h22v23zM150 29h18c6 0 11 2 15 6l17 17h-50z' fill='#2b3440'/><circle cx='62' cy='88' r='16' fill='#23272e'/><circle cx='62' cy='88' r='7' fill='#aab1bb'/><circle cx='186' cy='88' r='16' fill='#23272e'/><circle cx='186' cy='88' r='7' fill='#aab1bb'/><rect x='214' y='62' width='10' height='6' rx='2' fill='#f2c94c'/></g></svg>");
const IMG_VAN = svgUrl("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 150'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#d9efe7'/><stop offset='1' stop-color='#a9d8c6'/></linearGradient></defs><g transform='translate(0 22)'><ellipse cx='120' cy='100' rx='110' ry='6' fill='#000' opacity='.18'/><path d='M12 84V30c0-9 6-15 15-15h132c8 0 14 3 19 9l26 30 16 4c7 2 10 7 10 14v12c0 4-3 7-7 7H19c-4 0-7-3-7-7z' fill='#f4f5f7' stroke='#c7ccd3' stroke-width='2'/><path d='M26 26h34v24H26zM68 26h34v24H68zM110 26h34v24h-34zM152 26h10c5 0 9 2 12 6l17 18h-39z' fill='#2b3440'/><circle cx='58' cy='88' r='15' fill='#23272e'/><circle cx='58' cy='88' r='6.5' fill='#aab1bb'/><circle cx='190' cy='88' r='15' fill='#23272e'/><circle cx='190' cy='88' r='6.5' fill='#aab1bb'/><rect x='216' y='64' width='10' height='6' rx='2' fill='#f2c94c'/></g></svg>");

const SETTINGS: TransferSettings = {
	brand: { name: 'Atlas Wings', websiteUrl: 'https://atlaswings.ma' },
	currency: 'EUR',
	types: ['airport', 'cityToCity', 'inCity', 'golf'],
	roundTrip: true,
	roundTripDiscountPercent: 0, // owner, 31 Dec: the general round trip discount is gone (server 4de479d sends 0)
	window: { minNoticeHours: 6, maxMonthsAhead: 12, serviceHours: { from: '00:00', to: '23:59' }, today: todayIso() },
	airports: [
		{ id: 'ap-rak', code: 'RAK', name: 'Marrakech Menara Airport', lat: 31.6069, lng: -8.0363 },
		{ id: 'ap-cmn', code: 'CMN', name: 'Casablanca Mohammed V Airport', lat: 33.3675, lng: -7.5898 },
	],
	golfCourses: [
		{ id: 'gc-royal', name: 'Royal Golf Marrakech', lat: 31.5947, lng: -7.9705 },
		{ id: 'gc-amelkis', name: 'Amelkis Golf Club', lat: 31.5876, lng: -7.9502 },
	],
	serviceArea: [
		{ name: 'Marrakech', lat: 31.63, lng: -8.0, radiusKm: 40 },
		{ name: 'Essaouira', lat: 31.51, lng: -9.77, radiusKm: 20 },
		{ name: 'Casablanca', lat: 33.57, lng: -7.59, radiusKm: 30 },
	],
	vehicleClasses: [
		{ id: 'vc-sedan', name: 'Sedan', description: 'Toyota Corolla or similar', capacity: 3, maxBags: 3, imageUrl: IMG_CAR },
		{ id: 'vc-premium', name: 'Premium sedan', description: 'Mercedes E-Class or similar', capacity: 3, maxBags: 3, imageUrl: IMG_CAR },
		{ id: 'vc-van', name: 'Van', description: 'Mercedes Vito or similar', capacity: 7, maxBags: 7, imageUrl: IMG_VAN },
		{ id: 'vc-minibus', name: 'Minibus', description: 'Mercedes Sprinter or similar', capacity: 14, minCapacity: 8, maxBags: 16, imageUrl: null }, // owner, 31 Dec: from 8 people
	],
	extras: [
		{ id: 'ex-seat', name: 'Child seat', price: 5, maxQuantity: 3 },
		{ id: 'ex-sign', name: 'Name sign', price: 0, maxQuantity: 1 },
		{ id: 'ex-stop', name: 'Extra stop', price: 10, maxQuantity: 2 },
		{ id: 'ex-wait', name: 'Waiting time (15 min)', price: 5, maxQuantity: 8 },
	],
	rules: { flightRequiredForAirportPickup: true, freeCancellationHours: 24 },
	// Owner, 30 Dec: old hub texts the live settings may still hold; the form must show none of them (checks look for aaaa).
	texts: { intro: 'aaaa', infoBox: 'aaaa', thankYou: 'aaaa', termsUrl: 'https://aaaa.example/terms', trustLine: 'aaaa' },
};
// Fares per class: base + km × perKm, at least the minimum (example values).
const FARES: Record<string, { base: number; perKm: number; min: number }> = {
	'vc-sedan': { base: 10, perKm: 1.1, min: 25 },
	'vc-premium': { base: 20, perKm: 1.6, min: 49 },
	'vc-van': { base: 15, perKm: 1.4, min: 39 },
	'vc-minibus': { base: 30, perKm: 2.2, min: 79 },
};

function payRule(): PaymentRule {
	let m = new URLSearchParams(location.search).get('mock_pay');
	try { m ??= sessionStorage.getItem('mock_pay'); if (m) sessionStorage.setItem('mock_pay', m); } catch { /* storage blocked */ }
	if (m === 'none') return { available: true, timeToPayMinutes: 30, depositType: 'none', depositValue: null, allowFullPayment: false };
	if (m === 'fixed') return { available: true, timeToPayMinutes: 30, depositType: 'fixed', depositValue: 20, allowFullPayment: false };
	return { available: true, timeToPayMinutes: 30, depositType: 'percent', depositValue: 30, allowFullPayment: true };
}
const depositOf = (r: PaymentRule, total: number) => (r.depositType === 'none' ? null : r.depositType === 'fixed' ? Math.min(total, r.depositValue ?? 0) : Math.round(total * (r.depositValue ?? 0)) / 100);

/** The mock brands (as the booking form's mock): brd_M4TR81 = "Marrakech Transfers", any other = "Atlas Wings". */
const MOCK_BRANDS: Record<string, string> = { brd_M4TR81: 'Marrakech Transfers' };

/** Owner, 30 Dec (form off): ?mock_off=1 = off from the start; ?mock_off=later = loads, then the next hold, promo or
 *  send is refused; ?mock_off=hold = off right after the client's first hold: a call with a live hold token (promo
 *  check, request) still goes through, everything else is refused (as the booking form's mock). ?mock_wa=0: no help
 *  number saved. */
let offLoaded = false;
let offHoldMade = false;
const mockHoldLive = (token: string | null | undefined) => { const h = token ? mockHolds.get(token) : null; return !!h && !h.released && h.expiresAt > Date.now(); };
export function mockFormOff(onLoad = false, holdToken: string | null = null): FormOff | null {
	const m = new URLSearchParams(location.search).get('mock_off');
	if (m === 'hold' && (onLoad || !offHoldMade || mockHoldLive(holdToken))) return null;
	if (m !== '1' && m !== 'hold' && !(m === 'later' && offLoaded && !onLoad)) return null;
	const brand = new URLSearchParams(location.search).get('aw_brand');
	return { brand: { id: brand, name: (brand && MOCK_BRANDS[brand]) || 'Atlas Wings', logoUrl: null }, appearance: null, ...{ offMessage: 'aaaa' } /* an old hub text: never shown */, languages: (new URLSearchParams(location.search).get('mock_langs') ?? 'en,fr,es,ar').split(',').filter(Boolean), helpWhatsapp: new URLSearchParams(location.search).get('mock_wa') === '0' ? null : '212600000000' };
}
export async function mockSettings(brand: string | null = null): Promise<LoadResult> {
	await wait(350);
	SETTINGS.payment = payRule();
	SETTINGS.brand = { ...SETTINGS.brand, name: (brand && MOCK_BRANDS[brand]) || 'Atlas Wings' };
	// ?mock_wa=1: a Help number (as the booking form's mock).
	SETTINGS.helpWhatsapp = new URLSearchParams(location.search).get('mock_wa') === '1' ? '+212600000000' : null;
	// ?mock_langs=fr,en: the languages switched on, in that order (as the hub sends them). Default: the four.
	SETTINGS.languages = (new URLSearchParams(location.search).get('mock_langs') ?? 'en,fr,es,ar').split(',').filter(Boolean);
	// Owner, 30 Dec (message pages): ?mock_load=error (loading failed / offline) | inactive (the page is not available).
	const ml = new URLSearchParams(location.search).get('mock_load');
	if (ml === 'error' || ml === 'inactive') return { status: ml };
	if (new URLSearchParams(location.search).get('mock_off') === '1') return { status: 'off', off: mockFormOff(true)! };
	if (new URLSearchParams(location.search).get('mock_off') === 'later') offLoaded = true;
	return { status: 'ok', settings: SETTINGS };
}

const pinOf = (e: End) =>
	e.kind === 'airport' ? SETTINGS.airports.find((a) => a.id === e.airportId) ?? null : e.kind === 'golf' ? SETTINGS.golfCourses.find((g) => g.id === e.golfCourseId) ?? null : { lat: e.lat, lng: e.lng };
function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
	const R = 6371, r = (d: number) => (d * Math.PI) / 180;
	const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
	return 2 * R * Math.asin(Math.sqrt(x));
}
const inArea = (p: { lat: number; lng: number }) => SETTINGS.serviceArea.some((s) => km(s, p) <= s.radiusKm);

// Transfer products (?p=slug). Zones are the zones-contract.md examples (draft 2); made-up names and prices.
const JEMAA = { lat: 31.6295, lng: -7.9811, label: 'Jemaa el-Fna' };
const MEDINA = [{ lat: 31.64, lng: -8.02 }, { lat: 31.64, lng: -7.97 }, { lat: 31.60, lng: -7.97 }, { lat: 31.60, lng: -8.02 }];
/** A paid zone next to it (owner, 27 Dec: in the city the higher of the pickup and drop-off zones is charged). */
const HIVERNAGE = [{ lat: 31.63, lng: -8.06 }, { lat: 31.63, lng: -8.02 }, { lat: 31.59, lng: -8.02 }, { lat: 31.59, lng: -8.06 }];
/** A sunset photo stand-in (the booking form's mock cover), for the receipt header of the airport product. */
const MOCK_IMG = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 400"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6c78e"/><stop offset="1" stop-color="#e98d5a"/></linearGradient></defs><rect width="800" height="400" fill="url(#s)"/><circle cx="600" cy="120" r="46" fill="#fde7b5"/><path d="M0 260 L140 150 L260 230 L400 110 L560 240 L700 160 L800 220 V400 H0Z" fill="#9b5a3c"/><path d="M0 310 L180 230 L340 300 L520 220 L800 300 V400 H0Z" fill="#5d7f6a"/><path d="M0 360 C200 330 420 380 800 340 V400 H0Z" fill="#3f5c4b"/></svg>`)}`;
const PRODUCTS: TransferProduct[] = [
	{ slug: 'marrakech-airport-hotel', name: 'Marrakech Airport ↔ Hotel transfer', kind: 'AIRPORT', imageUrl: MOCK_IMG, infoBox: 'Your driver waits in the arrivals hall with a sign with your name, even if your flight is late.', route: { airportId: 'ap-rak' }, zones: { mode: 'drawn', polygons: [
		{ id: 'z-medina', name: 'Medina and Gueliz', price: 0, points: MEDINA },
		{ id: 'z-palmeraie', name: 'Palmeraie', price: 15, points: [{ lat: 31.68, lng: -7.99 }, { lat: 31.68, lng: -7.93 }, { lat: 31.65, lng: -7.93 }] },
	] } },
	{ slug: 'marrakech-essaouira', name: 'Marrakech → Essaouira transfer', kind: 'CITY_TO_CITY', route: {}, zones: { mode: 'radius', center: JEMAA, rings: [
		{ id: 'r-5', radiusKm: 5, price: 0 }, { id: 'r-15', radiusKm: 15, price: 10 }, { id: 'r-30', radiusKm: 30, price: 25 },
	] } },
	{ slug: 'marrakech-in-city', name: 'Marrakech in-city ride', kind: 'IN_CITY', route: {}, zones: { mode: 'drawn', polygons: [{ id: 'z-medina', name: 'Medina and Gueliz', price: 0, points: MEDINA }, { id: 'z-hivernage', name: 'Hivernage', price: 5, points: HIVERNAGE }] } },
	{ slug: 'golf-day-royal', name: 'Golf day at Royal Golf Marrakech', kind: 'GOLF', shortDescription: 'From your hotel or riad to Royal Golf Marrakech and back. One fixed price.', route: { golfCourseId: 'gc-royal' }, fixedPrice: 120, zones: { mode: 'radius', center: JEMAA, rings: [{ id: 'r-golf', radiusKm: 25, price: null }] } },
];
// zones-contract draft 3 §6: what the public GET adds (type, cars, round-trip switches, rules). Made-up prices.
const CARS = (one: number) => [
	{ vehicleClassId: 'vc-sedan', name: 'Sedan', imageUrl: IMG_CAR, capacity: 3, maxBags: 3, oneWay: one, roundTrip: one * 2 - 5 },
	{ vehicleClassId: 'vc-van', name: 'Van', imageUrl: IMG_VAN, capacity: 7, maxBags: 7, oneWay: one + 15, roundTrip: (one + 15) * 2 - 5 },
	{ vehicleClassId: 'vc-minibus', name: 'Minibus', imageUrl: null, capacity: 14, minCapacity: 8, maxBags: 16, oneWay: one + 45, roundTrip: (one + 45) * 2 - 10 }, // owner, 31 Dec: from 8 people
];
for (const x of PRODUCTS) Object.assign(x, {
	type: KIND_TYPE[x.kind], nightExtraOn: true, roundTripOn: true, roundTripOnly: x.kind === 'GOLF',
	cars: x.kind === 'GOLF' ? [] : CARS(x.kind === 'CITY_TO_CITY' ? 95 : x.kind === 'AIRPORT' ? 25 : 15), fixedPrice: x.kind === 'GOLF' ? x.fixedPrice : null,
	rules: { serviceHours: SETTINGS.window.serviceHours, minNoticeHours: SETTINGS.window.minNoticeHours, freeCancellationHours: SETTINGS.rules.freeCancellationHours, flightRequired: true },
});
const productOf = (slug?: string) => (slug ? PRODUCTS.find((x) => x.slug === slug) ?? null : null);
/** §7: the zone extra of a product trip and its zone's name: the first checked end; in the city (owner, 27 Dec) the
 *  higher of the pickup and drop-off zones (golf: none). */
const zoneExtraOf = (b: QuoteBody): { price: number; name: string | null } => {
	const prod = productOf(b.productSlug);
	if (!prod || prod.kind === 'GOLF') return { price: 0, name: null };
	let best: { price: number; name: string | null } = { price: 0, name: null };
	for (const k of zoneSides(prod.kind)) {
		const e = b[k];
		if (e.kind !== 'address') continue;
		const z = zoneAnswerOf(prod.zones, e, false).zone;
		const here = { price: z?.price ?? 0, name: z?.name ?? null };
		if (prod.kind !== 'IN_CITY') return here;
		if (here.price > best.price) best = here;
	}
	return best;
};
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

function check(b: QuoteBody): Reasons {
	const r: Reasons = {};
	const ends = [b.from, b.to];
	if (b.type === 'airport' && ends.filter((e) => e.kind === 'airport').length !== 1) r.to = 'airport_required';
	if (b.type === 'golf' && ends.filter((e) => e.kind === 'golf').length !== 1) r.to = 'golf_required';
	const prod = productOf(b.productSlug);
	// zones-contract draft 3 §7: the product's own type, golf course, airport and trip type.
	if (prod) {
		if (b.type !== KIND_TYPE[prod.kind]) r.type = 'product_mismatch';
		if (prod.kind === 'GOLF' && b.tripType !== 'roundTrip') r.tripType = 'round_trip_only';
		if (prod.roundTripOn === false && b.tripType === 'roundTrip') r.tripType = 'off';
		for (const k of ['from', 'to'] as const) {
			const e = b[k];
			if (prod.route.golfCourseId && e.kind === 'golf' && e.golfCourseId !== prod.route.golfCourseId) r[k] = 'golf_mismatch';
			if (prod.route.airportId && e.kind === 'airport' && e.airportId !== prod.route.airportId) r[k] = 'airport_mismatch';
		}
	}
	for (const k of ['from', 'to'] as const) {
		const e = b[k];
		if (e.kind !== 'address') continue;
		if (r[k]) continue;
		if (prod ? zoneSides(prod.kind).includes(k) && !zoneAnswerOf(prod.zones, e, prod.kind === 'GOLF').served : !inArea(e)) r[k] = 'outside_area';
	}
	const a = pinOf(b.from), z = pinOf(b.to);
	if (b.type === 'inCity' && a && z && km(a, z) * 1.3 > 25) r.to = 'too_far_for_in_city';
	const now = new Date();
	const pick = new Date(`${b.pickup.date}T${b.pickup.time}:00`);
	if (pick.getTime() - now.getTime() < SETTINGS.window.minNoticeHours * 3600e3) r.pickup = 'too_soon';
	if (b.return && b.tripType === 'roundTrip') {
		const back = new Date(`${b.return.date}T${b.return.time}:00`);
		const drive = a && z ? (km(a, z) * 1.3) : 0;
		if (back.getTime() <= pick.getTime() + drive * 60e3) r.return = 'before_arrival';
	}
	if (b.adults < 1) r.tickets = 'invalid';
	return r;
}

// Owner, 31 Dec (real roads), dev mock only. Two roads drawn by hand along the main roads (no road service can be reached
// from here, so they are close, not exact): Marrakech airport → the medina, and Marrakech → Essaouira (N8/R207 via
// Chichaoua). Any other pair: a gently bent road. ?mock_road=slow (2.5 s) | fail (no answer) | none (an estimate: no road).
const ROAD_RAK_MEDINA: [number, number][] = [[31.6069, -8.0363], [31.6085, -8.0322], [31.6108, -8.0291], [31.6122, -8.0236], [31.6141, -8.0183], [31.6163, -8.0129], [31.6181, -8.0074], [31.6196, -8.0023], [31.6213, -7.9975], [31.6229, -7.9936], [31.6244, -7.9908], [31.6258, -7.9891]];
const ROAD_MARRAKECH_ESSAOUIRA: [number, number][] = [[31.6258, -7.9891], [31.6301, -8.0105], [31.6312, -8.0478], [31.6287, -8.1102], [31.6215, -8.2013], [31.6146, -8.2961], [31.6098, -8.3874], [31.5961, -8.5129], [31.5848, -8.6314], [31.5652, -8.7613], [31.5456, -8.8758], [31.5336, -8.9829], [31.5262, -9.0954], [31.5186, -9.2167], [31.5122, -9.3298], [31.5098, -9.4436], [31.5089, -9.5594], [31.5101, -9.6583], [31.5085, -9.7595]];
function mockRoadPts(a: { lat: number; lng: number }, z: { lat: number; lng: number }): [number, number][] {
	const near = (p: { lat: number; lng: number }, q: [number, number]) => Math.abs(p.lat - q[0]) < 0.02 && Math.abs(p.lng - q[1]) < 0.02;
	for (const r of [ROAD_RAK_MEDINA, ROAD_MARRAKECH_ESSAOUIRA]) {
		if (near(a, r[0]) && near(z, r[r.length - 1])) return r;
		if (near(z, r[0]) && near(a, r[r.length - 1])) return [...r].reverse();
	}
	const n = 10, dLat = z.lat - a.lat, dLng = z.lng - a.lng;
	return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, bend = Math.sin(Math.PI * t) * 0.12; return [a.lat + dLat * t - dLng * bend, a.lng + dLng * t + dLat * bend] as [number, number]; });
}
const mockRoadAsked = new Set<string>();
const mockRoadTries = new Map<string, number>();
const mockRoadMode = () => new URLSearchParams(location.search).get('mock_road');
export async function mockRoad(b: { type: TransferType; from: End; to: End }): Promise<RoadAnswer | null> {
	const m = mockRoadMode();
	await wait(m === 'slow' ? 2500 : 300);
	if (m === 'fail') throw new Error('road failed');
	// busy2: the first TWO answers have no road (different km each time), the third (the quiet ask after ~15 s) has it.
	if (m === 'busy2') { const k = JSON.stringify(b); const n = (mockRoadTries.get(k) ?? 0) + 1; mockRoadTries.set(k, n); if (n < 3) { const a0 = pinOf(b.from), z0 = pinOf(b.to); return a0 && z0 ? { geometry: null, km: n === 1 ? 5.1 : 6.2, minutes: n === 1 ? 9 : 11, source: 'google' } : null; } }
	// busy: the first answer has no road (the road service is busy), the next one has it.
	if (m === 'busy' && !mockRoadAsked.has(JSON.stringify(b))) { mockRoadAsked.add(JSON.stringify(b)); const a0 = pinOf(b.from), z0 = pinOf(b.to); return a0 && z0 ? { geometry: null, km: 1, minutes: 5, source: 'google' } : null; }
	const a = pinOf(b.from), z = pinOf(b.to);
	if (!a || !z) return null;
	const k = Math.max(1, Math.round(km(a, z) * 1.3 * 10) / 10);
	return m === 'none' ? { geometry: null, km: k, minutes: Math.max(5, Math.round(k)), source: 'estimate' } : { geometry: encodePolyline(mockRoadPts(a, z)), km: k, minutes: Math.max(5, Math.round(k)), source: 'osrm' };
}
export async function mockQuote(b: QuoteBody): Promise<QuoteResult> {
	await wait(new URLSearchParams(location.search).get('mock_quote') === 'slow' ? 1500 : 300); // ?mock_quote=slow: 1.5 s
	const reasons = check(b);
	if (Object.keys(reasons).length) return { ok: false, reasons };
	const a = pinOf(b.from)!, z = pinOf(b.to)!;
	const k = Math.max(1, Math.round(km(a, z) * 1.3 * 10) / 10);
	const leg = mockRoadMode() === 'none' || mockRoadMode() === 'fail' ? { km: k, minutes: Math.max(5, Math.round(k)), source: 'estimate' as const, geometry: null } : { km: k, minutes: Math.max(5, Math.round(k)), source: 'osrm' as const, geometry: encodePolyline(mockRoadPts(a, z)) };
	const round = b.tripType === 'roundTrip';
	const people = b.adults + b.children, bags = (b.bags ?? 0) + (b.golfBags ?? 0);
	const airportLeg = b.from.kind === 'airport' || b.to.kind === 'airport';
	const night = (t: string) => minutesOf(t) >= 22 * 60 || minutesOf(t) < 6 * 60;
	const extras = (b.extras ?? []).reduce((s, x) => s + (SETTINGS.extras.find((e) => e.id === x.id)?.price ?? 0) * x.quantity, 0);
	const vehicles = SETTINGS.vehicleClasses.map((v) => {
		const f = FARES[v.id];
		const legPrice = (time: string) => {
			const base = Math.round(Math.max(f.min, f.base + k * f.perKm));
			const n = night(time) ? Math.round(base * 0.2) : 0;
			const fee = airportLeg ? 0 : 0;
			return { base, night: n, airportFee: fee, zone: 0, total: base + n + fee };
		};
		// As built: on a round trip the discount comes off EACH leg (the leg totals are net).
		const net = (l: ReturnType<typeof legPrice>) => (round ? { ...l, total: l.total - Math.round((l.total * SETTINGS.roundTripDiscountPercent) / 100) } : l);
		const gross = [legPrice(b.pickup.time), round && b.return ? legPrice(b.return.time) : null];
		const out = net(gross[0]!);
		const ret = gross[1] ? net(gross[1]) : null;
		const legs = out.total + (ret?.total ?? 0);
		const discount = (gross[0]!.total + (gross[1]?.total ?? 0)) - legs;
		const tooSmall = people > v.capacity ? 'people' : v.maxBags != null && bags > v.maxBags ? 'bags' : null;
		// A golf product (zones-contract draft 2): ONE fixed price for the whole trip, there and back (not per km, not per car).
		const golf = productOf(b.productSlug);
		if (golf?.kind === 'GOLF' && golf.fixedPrice) {
			// §7: split in two legs (outbound.base + return.base), no km, night, fee or zone.
			const fp = golf.fixedPrice, rule = payRule(), t = fp + extras, half = Math.round(fp * 50) / 100;
			const lo = { base: half, night: 0, airportFee: 0, zone: 0, total: half }, lr = { ...lo, base: fp - half, total: fp - half };
			return { vehicleClassId: v.id, name: v.name, capacity: v.capacity, maxBags: v.maxBags, imageUrl: v.imageUrl, fits: !tooSmall, tooSmall, price: { outbound: lo, return: lr, discount: 0, extras, total: t, payNow: { deposit: depositOf(rule, t), full: t } } } as Quote['vehicles'][number];
		}
		// §7: another kind: the product's own car prices per leg (+ night, + the zone extra), not the km fares.
		if (golf?.cars?.length) {
			const c = golf.cars.find((x) => x.vehicleClassId === v.id);
			if (!c) return null;
			const zo = zoneExtraOf(b), zx = zo.price, rule = payRule();
			const legOf = (time: string, base: number) => { const n = golf.nightExtraOn && night(time) ? Math.round(base * 0.2) : 0; return { base, night: n, airportFee: 0, zone: zx, zoneName: zx ? zo.name : null, total: base + n + zx }; };
			const lo = legOf(b.pickup.time, round ? Math.round(c.roundTrip * 50) / 100 : c.oneWay);
			const lr = round && b.return ? legOf(b.return.time, c.roundTrip - lo.base) : null;
			const t = lo.total + (lr?.total ?? 0) + extras;
			return { vehicleClassId: v.id, name: c.name, capacity: c.capacity, maxBags: c.maxBags, imageUrl: c.imageUrl, fits: !tooSmall, tooSmall, price: { outbound: lo, return: lr, discount: 0, extras, total: t, payNow: { deposit: depositOf(rule, t), full: t } } } as Quote['vehicles'][number];
		}
		const total = legs + extras;
		const rule = payRule();
		return { vehicleClassId: v.id, name: v.name, capacity: v.capacity, maxBags: v.maxBags, imageUrl: v.imageUrl, fits: !tooSmall, tooSmall, price: { outbound: out, return: ret, discount, extras, total, payNow: { deposit: depositOf(rule, total), full: total } } } as Quote['vehicles'][number];
	}).filter((x): x is Quote['vehicles'][number] => !!x).map((x) => ({ ...x, minCapacity: SETTINGS.vehicleClasses.find((c) => c.id === x.vehicleClassId)?.minCapacity ?? null })).sort((x, y) => x.price.total - y.price.total);
	// Owner, 31 Dec (min passengers), as the server: a car under its minimum is LEFT OUT; no car left only because of a
	// minimum = minPeopleNeeded (the smallest minimum). ?mock_cars=minibus: a product whose only car is the minibus.
	const onlyMini = new URLSearchParams(location.search).get('mock_cars') === 'minibus';
	const all = onlyMini ? vehicles.filter((v) => v.vehicleClassId === 'vc-minibus') : vehicles;
	const offered = all.filter((v) => v.minCapacity == null || people >= v.minCapacity);
	const blocked = all.filter((v) => v.minCapacity != null && people < v.minCapacity && people <= v.capacity);
	const minPeopleNeeded = !offered.some((v) => v.fits) && blocked.length ? Math.min(...blocked.map((v) => v.minCapacity!)) : null;
	const hours = SETTINGS.rules.freeCancellationHours;
	const until = hours == null ? null : new Date(new Date(`${b.pickup.date}T${b.pickup.time}:00`).getTime() - hours * 3600e3).toISOString();
	return { ok: true, quote: { currency: 'EUR', route: { outbound: leg, return: round ? leg : null }, vehicles: offered, freeCancellationUntil: until, minPeopleNeeded } };
}

/** GET /api/public/transfer/products/{slug} (planned): null = 404 product_not_found. */
export async function mockProduct(slug: string): Promise<TransferProduct | null> {
	await wait(250);
	const prod = productOf(slug);
	// ?mock_rt=off: the product's own round trip is off (one way only, no switch).
	return prod && new URLSearchParams(location.search).get('mock_rt') === 'off' ? { ...prod, roundTripOn: false } : prod;
}
/** POST /api/public/transfer/products/{slug}/zone (zones-contract.md §3b). null = 404. */
export async function mockZoneCheck(slug: string, p: { lat: number; lng: number }): Promise<ZoneAnswer | null> {
	await wait(200);
	const prod = productOf(slug);
	return prod ? zoneAnswerOf(prod.zones, p, prod.kind === 'GOLF') : null;
}

export async function mockSend(b: RequestBody): Promise<SendResult> {
	console.info('[mock request]', JSON.stringify(b)); // dev checks: what the form sends
	await wait(600);
	const ref = () => 'AW-' + Math.random().toString(36).slice(2, 7).toUpperCase();
	const reference = ref();
	const returnReference = b.tripType === 'roundTrip' ? ref() : null;
	if (!b.payment) return { reference, returnReference, payment: null };
	// The real server opens Stripe Checkout; here we go straight to the success return URL.
	sessionStorage.setItem(`mock_status_${reference}`, '0');
	const q = await mockQuote(b);
	const pay = q.ok ? q.quote.vehicles.find((v) => v.vehicleClassId === b.vehicleClassId)?.price.payNow : null;
	const amount = (b.payment === 'full' ? pay?.full : pay?.deposit) ?? 0;
	// With a hold token (owner, 26 Dec): the payment is made on the page (a PaymentIntent's client secret).
	if (b.holdToken) return { reference, returnReference, payment: { clientSecret: `mock_pi_${reference}_secret`, mode: 'test', amount, currency: 'EUR', choice: b.payment, expiresAt: new Date(Date.now() + 15 * 60e3).toISOString() } };
	// sessionStorage.mock_stripe = "cancel": come back as if the client pressed "back" on Stripe's page.
	const back = sessionStorage.getItem('mock_stripe') === 'cancel' ? `?cancelled=${reference}&token=mock-token` : `?paid=${reference}`;
	return { reference, returnReference, payment: { checkoutUrl: `${location.origin}${location.pathname}${back}`, amount, currency: 'EUR', choice: b.payment, expiresAt: new Date(Date.now() + 30 * 60e3).toISOString() } };
}

export async function mockPaymentStatus(reference: string): Promise<PaymentState> {
	await wait(400);
	const k = `mock_status_${reference}`;
	const n = Number(sessionStorage.getItem(k) ?? '2') + 1;
	sessionStorage.setItem(k, String(n));
	return { reference, status: n >= 3 ? 'CONFIRMED' : 'AWAITING_PAYMENT', paymentStatus: n >= 3 ? 'DEPOSIT_PAID' : 'UNPAID' };
}

export async function mockCancelPayment(_reference: string, _token: string): Promise<boolean> {
	await wait(400);
	return true;
}

/** Batch 17 (dev mock): the design's codes, as on the booking form. SUMMER10 = −10 %, TENOFF = −€10; WINTER5 unknown,
 *  XMAS25 expired, DESERT15 not for this trip, BIG20 minimum €100, WELCOME10 already used (with an email), FULL used
 *  up, PAUSED off. ?mock_promo=<reason> makes every code fail with that reason. */
export async function mockCheckPromo(b: PromoCheck): Promise<{ ok: true; promo: Promo } | { ok: false; error: PromoError }> {
	await wait(400);
	const code = b.code.trim().toUpperCase();
	const fail = (reason: PromoError['reason'], x: Partial<PromoError> = {}) => ({ ok: false as const, error: { reason, code, ...x } });
	const forced = new URLSearchParams(location.search).get('mock_promo');
	if (forced) return fail(forced as PromoError['reason'], { until: '2026-12-26', min: 100, appliesTo: 'desert tours', email: b.email ?? null });
	if (code === 'WINTER5') return fail('unknown');
	if (code === 'XMAS25') return fail('expired', { until: '2026-12-26' });
	if (code === 'DESERT15') return fail('not_for_this_trip', { appliesTo: 'desert tours' });
	if (code === 'BIG20' && b.total < 100) return fail('minimum_not_reached', { min: 100 });
	if (code === 'WELCOME10' && b.email) return fail('already_used', { email: b.email });
	if (code === 'FULL') return fail('used_up');
	if (code === 'PAUSED') return fail('inactive');
	if (code === 'NOTYET') return fail('not_started');
	// Like the server: the discount on the total sent (half-up to cents; a fixed amount at most the total).
	if (code === 'TENOFF') return { ok: true, promo: { code, type: 'fixed', value: 10, discount: Math.min(10, b.total), forTotal: b.total } };
	if (['SUMMER10', 'BIG20', 'WELCOME10'].includes(code)) return { ok: true, promo: { code, type: 'percent', value: 10, discount: Math.round(b.total * 10 + 1e-6) / 100, forTotal: b.total } };
	return fail('unknown');
}

// ---- Owner, 26 Dec: transfer holds (the server keeps them; here in memory), as the booking form's mock.
//   ?mock_hold=short (2:10 left), =ending (3 s left: "Your time ran out"), =toomany, =failed.
// Kept in sessionStorage so a reload finds the hold again, as on the real server (dev mock only).
const MOCK_HOLDS_KEY = 'aw_mock_holds';
const mockHolds = new Map<string, { expiresAt: number; released: boolean }>((() => { try { return JSON.parse(sessionStorage.getItem(MOCK_HOLDS_KEY) ?? '[]'); } catch { return []; } })());
const saveMockHolds = () => { try { sessionStorage.setItem(MOCK_HOLDS_KEY, JSON.stringify([...mockHolds])); } catch { /* ignore */ } };
export async function mockCreateHold(body: HoldBody): Promise<Hold> {
	const m = new URLSearchParams(location.search).get('mock_hold');
	await wait(m === 'slow' ? 8000 : 450); // ?mock_hold=slow: "Holding your spot…" for 8 s
	if (m === 'toomany') throw { kind: 'tooMany' } satisfies HoldError;
	// ?mock_hold=flight: the server wants the flight number (reasons.flight "required"), as Backend will turn on.
	if (m === 'flight') throw { kind: 'validation', reasons: { flight: 'required' } } satisfies HoldError;
	if (m === 'failed') throw { kind: 'failed' } satisfies HoldError;
	if (body.replaceToken) mockReleaseHold(body.replaceToken);
	const mins = 15;
	const left = m === 'short' && !body.replaceToken ? 130_000 : m === 'ending' && !body.replaceToken ? 3_000 : mins * 60_000;
	const token = `thold_${Math.random().toString(36).slice(2, 12)}`;
	mockHolds.set(token, { expiresAt: Date.now() + left, released: false });
	saveMockHolds();
	if (new URLSearchParams(location.search).get('mock_off') === 'hold') offHoldMade = true;
	return { token, expiresAt: new Date(Date.now() + left).toISOString(), serverNow: new Date().toISOString(), holdMinutes: mins, seatsLeft: null };
}
export async function mockGetHold(token: string): Promise<{ status: string; expiresAt: string; serverNow: string }> {
	await wait(250);
	const h = mockHolds.get(token);
	const status = !h ? 'EXPIRED' : h.released ? 'RELEASED' : h.expiresAt <= Date.now() ? 'EXPIRED' : 'ACTIVE';
	return { status, expiresAt: new Date(h?.expiresAt ?? Date.now()).toISOString(), serverNow: new Date().toISOString() };
}
export function mockReleaseHold(token: string): void {
	const h = mockHolds.get(token);
	if (h) { h.released = true; saveMockHolds(); }
}
