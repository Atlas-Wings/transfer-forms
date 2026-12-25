// Local dev only (PUBLIC_USE_MOCK=true): a fake back office that follows api-contract.md.
// Distances are the straight line × 1.3 at 60 km/h (the backend's no-key estimate). Example fares, not real ones.
// ?mock_off=1 shows the "form paused" answer. Payment (batch 11): ?mock_pay=none | fixed (default: 30 % deposit + full
// allowed). "Pay" goes straight to ?paid=REF (a stand-in for Stripe's page); the status turns CONFIRMED on the 3rd ask.
import type { End, LoadResult, PaymentRule, PaymentState, Promo, PromoCheck, PromoError, Quote, QuoteBody, QuoteResult, Reasons, RequestBody, SendResult, TransferSettings, ZoneAnswer, ZoneCheck } from './types';
import { zoneAt, zonesFor } from './zones';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Casablanca' });

const SETTINGS: TransferSettings = {
	brand: { name: 'Atlas Wings', websiteUrl: 'https://atlaswings.ma' },
	currency: 'EUR',
	types: ['airport', 'cityToCity', 'inCity', 'golf'],
	roundTrip: true,
	roundTripDiscountPercent: 10,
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
	// Example zones (made-up shapes). City to city has none: it uses the serviceArea rings above.
	zones: {
		airport: [
			{ id: 'z-rak-city', name: 'Marrakech city', shape: 'polygon', points: [[31.700, -8.085], [31.712, -8.010], [31.690, -7.955], [31.640, -7.925], [31.585, -7.945], [31.560, -8.010], [31.575, -8.075], [31.625, -8.110]] },
			{ id: 'z-palmeraie', name: 'Palmeraie', shape: 'polygon', points: [[31.712, -8.010], [31.742, -7.975], [31.728, -7.905], [31.690, -7.895], [31.690, -7.955]] },
		],
		inCity: [
			{ id: 'z-medina', name: 'Medina, Gueliz and Hivernage', shape: 'polygon', points: [[31.665, -8.035], [31.668, -7.990], [31.645, -7.968], [31.615, -7.975], [31.603, -8.005], [31.618, -8.040], [31.642, -8.048]] },
		],
		golf: [
			{ id: 'z-golf', name: 'Marrakech golf area', shape: 'circle', lat: 31.61, lng: -7.98, radiusKm: 22 },
		],
	},
	vehicleClasses: [
		{ id: 'vc-sedan', name: 'Sedan', description: 'Toyota Corolla or similar', capacity: 3, maxBags: 3, imageUrl: null },
		{ id: 'vc-premium', name: 'Premium sedan', description: 'Mercedes E-Class or similar', capacity: 3, maxBags: 3, imageUrl: null },
		{ id: 'vc-van', name: 'Van', description: 'Mercedes Vito or similar', capacity: 7, maxBags: 7, imageUrl: null },
		{ id: 'vc-minibus', name: 'Minibus', description: 'Mercedes Sprinter or similar', capacity: 16, maxBags: 16, imageUrl: null },
	],
	extras: [
		{ id: 'ex-seat', name: 'Child seat', price: 5, maxQuantity: 3 },
		{ id: 'ex-sign', name: 'Name sign', price: 0, maxQuantity: 1 },
		{ id: 'ex-stop', name: 'Extra stop', price: 10, maxQuantity: 2 },
		{ id: 'ex-wait', name: 'Waiting time (15 min)', price: 5, maxQuantity: 8 },
	],
	rules: { flightRequiredForAirportPickup: true, freeCancellationHours: 24 },
	texts: { intro: '', infoBox: '', thankYou: '', termsUrl: 'https://atlaswings.ma/legal/terms', trustLine: 'Fixed price · Free cancellation · Meet & greet · Licensed drivers' },
};
// Fares per class: base + km × perKm, at least the minimum (example values).
const FARES: Record<string, { base: number; perKm: number; min: number }> = {
	'vc-sedan': { base: 10, perKm: 1.1, min: 25 },
	'vc-premium': { base: 20, perKm: 1.6, min: 49 },
	'vc-van': { base: 15, perKm: 1.4, min: 39 },
	'vc-minibus': { base: 30, perKm: 2.2, min: 79 },
};

function payRule(): PaymentRule {
	const m = new URLSearchParams(location.search).get('mock_pay') ?? sessionStorage.getItem('mock_pay');
	if (m) sessionStorage.setItem('mock_pay', m);
	if (m === 'none') return { available: true, timeToPayMinutes: 30, depositType: 'none', depositValue: null, allowFullPayment: false };
	if (m === 'fixed') return { available: true, timeToPayMinutes: 30, depositType: 'fixed', depositValue: 20, allowFullPayment: false };
	return { available: true, timeToPayMinutes: 30, depositType: 'percent', depositValue: 30, allowFullPayment: true };
}
const depositOf = (r: PaymentRule, total: number) => (r.depositType === 'none' ? null : r.depositType === 'fixed' ? Math.min(total, r.depositValue ?? 0) : Math.round(total * (r.depositValue ?? 0)) / 100);

export async function mockSettings(): Promise<LoadResult> {
	await wait(350);
	SETTINGS.payment = payRule();
	if (new URLSearchParams(location.search).get('mock_off') === '1') return { status: 'off', message: 'We are not taking new transfer requests online right now. Write to us on WhatsApp and we will help you.' };
	return { status: 'ok', settings: SETTINGS };
}

const pinOf = (e: End) =>
	e.kind === 'airport' ? SETTINGS.airports.find((a) => a.id === e.airportId) ?? null : e.kind === 'golf' ? SETTINGS.golfCourses.find((g) => g.id === e.golfCourseId) ?? null : { lat: e.lat, lng: e.lng };
function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
	const R = 6371, r = (d: number) => (d * Math.PI) / 180;
	const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
	return 2 * R * Math.asin(Math.sqrt(x));
}
const inArea = (type: QuoteBody['type'], p: { lat: number; lng: number }) => !!zoneAt(zonesFor(type, SETTINGS), p);
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

function check(b: QuoteBody): Reasons {
	const r: Reasons = {};
	const ends = [b.from, b.to];
	if (b.type === 'airport' && ends.filter((e) => e.kind === 'airport').length !== 1) r.to = 'airport_required';
	if (b.type === 'golf' && ends.filter((e) => e.kind === 'golf').length !== 1) r.to = 'golf_required';
	for (const k of ['from', 'to'] as const) {
		const e = b[k];
		if (e.kind === 'address' && !inArea(b.type, e)) r[k] = 'outside_area';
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

export async function mockQuote(b: QuoteBody): Promise<QuoteResult> {
	await wait(300);
	const reasons = check(b);
	if (Object.keys(reasons).length) return { ok: false, reasons };
	const a = pinOf(b.from)!, z = pinOf(b.to)!;
	const k = Math.max(1, Math.round(km(a, z) * 1.3 * 10) / 10);
	const leg = { km: k, minutes: Math.max(5, Math.round(k)), source: 'estimate' as const };
	const round = b.tripType === 'roundTrip';
	const people = b.adults + b.children, bags = b.bags + b.golfBags;
	const airportLeg = b.from.kind === 'airport' || b.to.kind === 'airport';
	const night = (t: string) => minutesOf(t) >= 22 * 60 || minutesOf(t) < 6 * 60;
	const extras = (b.extras ?? []).reduce((s, x) => s + (SETTINGS.extras.find((e) => e.id === x.id)?.price ?? 0) * x.quantity, 0);
	const vehicles = SETTINGS.vehicleClasses.map((v) => {
		const f = FARES[v.id];
		const legPrice = (time: string) => {
			const base = Math.round(Math.max(f.min, f.base + k * f.perKm));
			const n = night(time) ? Math.round(base * 0.2) : 0;
			const fee = airportLeg ? 0 : 0;
			return { base, night: n, airportFee: fee, total: base + n + fee };
		};
		// As built: on a round trip the discount comes off EACH leg (the leg totals are net).
		const net = (l: ReturnType<typeof legPrice>) => (round ? { ...l, total: l.total - Math.round((l.total * SETTINGS.roundTripDiscountPercent) / 100) } : l);
		const gross = [legPrice(b.pickup.time), round && b.return ? legPrice(b.return.time) : null];
		const out = net(gross[0]!);
		const ret = gross[1] ? net(gross[1]) : null;
		const legs = out.total + (ret?.total ?? 0);
		const discount = (gross[0]!.total + (gross[1]?.total ?? 0)) - legs;
		const tooSmall = people > v.capacity ? 'people' : v.maxBags != null && bags > v.maxBags ? 'bags' : null;
		const total = legs + extras;
		const rule = payRule();
		return { vehicleClassId: v.id, name: v.name, capacity: v.capacity, maxBags: v.maxBags, imageUrl: v.imageUrl, fits: !tooSmall, tooSmall, price: { outbound: out, return: ret, discount, extras, total, payNow: { deposit: depositOf(rule, total), full: total } } } as Quote['vehicles'][number];
	}).sort((x, y) => x.price.total - y.price.total);
	const hours = SETTINGS.rules.freeCancellationHours;
	const until = hours == null ? null : new Date(new Date(`${b.pickup.date}T${b.pickup.time}:00`).getTime() - hours * 3600e3).toISOString();
	return { ok: true, quote: { currency: 'EUR', route: { outbound: leg, return: round ? leg : null }, vehicles, freeCancellationUntil: until } };
}

/** The zone check (draft contract): is this pin served for this type? */
export async function mockZoneCheck(b: ZoneCheck): Promise<ZoneAnswer> {
	await wait(200);
	const z = zoneAt(zonesFor(b.type, SETTINGS), b);
	return { inside: !!z, zoneId: z?.id ?? null };
}

export async function mockSend(b: RequestBody): Promise<SendResult> {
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
