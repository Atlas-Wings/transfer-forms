// The back-office calls (design/transfer-form/api-contract.md):
//   GET  /api/public/transfer/settings?brand=…
//   POST /api/public/transfer/quote?brand=…
//   POST /api/public/transfer/requests?brand=…
// Local dev without a back office: PUBLIC_USE_MOCK=true uses src/lib/mock.ts (a production build never does).
import { mockFormOff, mockCancelPayment, mockCheckPromo, mockCreateHold, mockGetHold, mockPaymentStatus, mockQuote, mockProduct, mockReleaseHold, mockRoad, mockSend, mockSettings, mockZoneCheck } from './mock';
import type { End, FormOff, Hold, HoldBody, HoldError, LoadResult, PaymentState, Promo, PromoCheck, PromoError, Quote, QuoteBody, QuoteResult, Reasons, RequestBody, RoadAnswer, SendError, SendResult, TransferProduct, TransferType, ZoneAnswer } from './types';

export const USE_MOCK = import.meta.env.DEV && import.meta.env.PUBLIC_USE_MOCK === 'true';
// Empty (the default): same-origin /api, which vercel.json rewrites to api.atlaswings.ma (no CORS needed).
const API = (import.meta.env.PUBLIC_BACKOFFICE_API_URL ?? '').replace(/\/$/, '');
const TIMEOUT_MS = 15000;

/** A path on the API ("/api/public/...") gets the API's address (as the logo and the product cover): with
 *  PUBLIC_BACKOFFICE_API_URL set it must not point at the form's own server. Empty: same-origin /api (Vercel rewrite). */
export const onApi = (u: unknown): string | null => (typeof u === 'string' && u ? (u.startsWith('/') ? `${API}${u}` : u) : null);
/** Owner, 30 Dec: the car photos of a quote, on the API base. Dev mock: ?mock_car_img=rel = relative paths (a 404 here). */
function carImages(q: Quote): Quote {
	const rel = USE_MOCK && new URLSearchParams(location.search).get('mock_car_img') === 'rel';
	return { ...q, vehicles: q.vehicles.map((v) => ({ ...v, imageUrl: onApi(rel ? `/api/public/vehicle-classes/${v.vehicleClassId}/image` : v.imageUrl) })) };
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
	const ctrl = new AbortController();
	const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
	try {
		// No cookies: the public API is anonymous (no CSRF token needed).
		return await fetch(`${API}${path}`, { ...init, credentials: 'omit', signal: ctrl.signal, headers: { Accept: 'application/json', ...init.headers } });
	} finally {
		clearTimeout(t);
	}
}
const json = (res: Response) => res.json().catch(() => null) as Promise<Record<string, unknown> | null>;
const brandQ = (brand: string | null) => (brand ? `?brand=${encodeURIComponent(brand)}` : '');
const reasonsOf = (b: Record<string, unknown> | null): Reasons => {
	const r = b?.reasons;
	return r && typeof r === 'object' && !Array.isArray(r) ? (r as Reasons) : {};
};

// Owner, 30 Dec (design/form-off): a call the client starts (settings, quote, hold, promo, send) refused with 410
// transfer_form_off shows the "not taking requests" page; TransferApp listens here. Payments already started finish.
// "side" = a background or side call (quote refresh, promo check): while the client's hold is active it does not switch
// the page (owner, 30 Dec: a client who is paying can finish); "block" = a refused new hold or request: it always does.
export type OffFrom = 'side' | 'block';
let offHook: ((off: FormOff, from: OffFrom) => void) | null = null;
export const onFormOff = (fn: ((off: FormOff, from: OffFrom) => void) | null) => { offHook = fn; };
const isOff = (res: Response, b: Record<string, unknown> | null) => res.status === 410 && /^(transfer_)?form_off$/.test(String(b?.error ?? b?.code ?? ''));
export function mapFormOff(b: Record<string, unknown> | null): FormOff {
	const br = b?.brand as { id?: unknown; publicId?: unknown; name?: unknown; logoUrl?: unknown } | undefined;
	const logo = typeof br?.logoUrl === 'string' && br.logoUrl ? (br.logoUrl.startsWith('/') ? `${API}${br.logoUrl}` : br.logoUrl) : null;
	const wa = String(b?.helpWhatsapp ?? '').replace(/\D/g, '');
	return {
		brand: br && typeof br.name === 'string' ? { id: String(br.publicId ?? br.id ?? '') || null, name: br.name, logoUrl: logo } : null,
		appearance: b?.appearance ?? null,
		languages: Array.isArray(b?.languages) ? (b!.languages as unknown[]).filter((x): x is string => typeof x === 'string') : [],
		helpWhatsapp: wa || null,
	};
}
const offNow = (b: Record<string, unknown> | null, from: OffFrom) => { offHook?.(mapFormOff(b), from); };
/** Mock: ?mock_off=1 (off from the start), later (the next hold, promo or send is refused) or hold (off right after the
 *  first hold; a live hold token still goes through), as the booking form's mock. */
const mockOff = (from: OffFrom, holdToken: string | null = null) => { const o = mockFormOff(false, holdToken); if (o) offHook?.(o, from); return !!o; };

/** The form's settings, or why it can't show (off / unknown brand / error). */
export async function getSettings(brand: string | null): Promise<LoadResult> {
	if (USE_MOCK) return mockSettings(brand);
	try {
		const res = await call(`/api/public/transfer/settings${brandQ(brand)}`);
		const b = await json(res);
		if (res.ok && b) {
			const vc = Array.isArray(b.vehicleClasses) ? (b.vehicleClasses as { imageUrl?: unknown }[]).map((c) => ({ ...c, imageUrl: onApi(c.imageUrl) })) : b.vehicleClasses;
			return { status: 'ok', settings: { ...b, vehicleClasses: vc } as never };
		}
		const code = String(b?.error ?? '');
		if (isOff(res, b) || code === 'transfer_form_off') return { status: 'off', off: mapFormOff(b) };
		if (code.startsWith('brand')) return { status: 'inactive' };
		return { status: 'error' };
	} catch {
		return { status: 'error' };
	}
}

/** Prices for every offered car (saves nothing). 400 → the field reasons. Throws on a network/server failure. */
/** Owner, 31 Dec (real roads): the road between the two ends, before the date, time and car (no price). null = no road
 *  (an estimate, an error, the form off, a slow or failed answer): the map then shows the two pins only. */
export async function getRoad(brand: string | null, body: { type: TransferType; from: End; to: End }): Promise<RoadAnswer | null> {
	if (USE_MOCK) return mockRoad(body).catch(() => null);
	try {
		const res = await call(`/api/public/transfer/route${brandQ(brand)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
		if (!res.ok) return null;
		const b = await json(res);
		if (!b) return null;
		return { geometry: typeof b.geometry === 'string' && b.geometry ? b.geometry : null, km: Number(b.km) || 0, minutes: Number(b.minutes) || 0, source: String(b.source ?? '') };
	} catch {
		return null;
	}
}
export async function getQuote(brand: string | null, body: QuoteBody): Promise<QuoteResult> {
	if (USE_MOCK) { if (/^(1|hold)$/.test(new URLSearchParams(location.search).get('mock_off') ?? '') && mockOff('side')) throw new Error('quote 410'); const m = await mockQuote(body); return m.ok ? { ok: true, quote: carImages(m.quote) } : m; }
	const res = await call(`/api/public/transfer/quote${brandQ(brand)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	const b = await json(res);
	if (res.ok && b) return { ok: true, quote: carImages(b as unknown as Quote) };
	if (isOff(res, b)) { offNow(b, 'side'); throw new Error('quote 410'); }
	if (res.status === 400) return { ok: false, reasons: reasonsOf(b) };
	throw new Error(`quote ${res.status}`);
}

/** The transfer product of the link (?p=slug): GET /api/public/transfer/products/{slug} (planned, backend-contract §6).
 *  null = not found / not published / not built yet: the form then works as today, without a product. */
/** null = the server doesn't know this product (or it is off): the calm "choose your transfer" page. 'error' = it could
 *  not be loaded (network, server error): the error page with Try again (pilot, 31 Dec). */
export async function getProduct(brand: string | null, slug: string): Promise<TransferProduct | null | 'error'> {
	if (USE_MOCK) { if (new URLSearchParams(location.search).get('mock_prod') === 'error') return 'error'; return mockProduct(slug); }
	try {
		const res = await call(`/api/public/transfer/products/${encodeURIComponent(slug)}${brandQ(brand)}`);
		const b = await json(res);
		if (res.status >= 500 || res.status === 429) return 'error';
		if (!res.ok || !b || typeof b.kind !== 'string') return null;
		// The cover photo (owner, 27 Dec): a path on the API ("/api/public/...") gets the API's address.
		const img = onApi(b.imageUrl);
		// The product's own cars (owner, 30 Dec): their photos on the API base too.
		const cars = Array.isArray(b.cars) ? (b.cars as { imageUrl?: unknown }[]).map((c) => ({ ...c, imageUrl: onApi(c.imageUrl) })) : b.cars;
		return { ...b, slug, imageUrl: img, cars } as unknown as TransferProduct;
	} catch {
		return 'error';
	}
}

/** Is this pin served by the product? POST /api/public/transfer/products/{slug}/zone {lat, lng} (zones-contract §3b).
 *  null = no answer (404, 429, offline…): then the quote's reasons say it, as before. */
export async function checkZone(brand: string | null, slug: string, p: { lat: number; lng: number }): Promise<ZoneAnswer | null> {
	if (USE_MOCK) return mockZoneCheck(slug, p);
	try {
		const res = await call(`/api/public/transfer/products/${encodeURIComponent(slug)}/zone${brandQ(brand)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lat: p.lat, lng: p.lng }) });
		const b = await json(res);
		if (!res.ok || !b || typeof b.served !== 'boolean') return null;
		const z = b.zone as ZoneAnswer['zone'];
		return { served: b.served, zone: z && typeof z === 'object' ? { id: String(z.id), name: typeof z.name === 'string' ? z.name : null, radiusKm: typeof z.radiusKm === 'number' ? z.radiusKm : null, price: Number(z.price) || 0 } : null };
	} catch {
		return null;
	}
}

/** Send the request. Resolves with the reference(s) (+ the Stripe Checkout when paying), or throws a SendError. */
export async function sendRequest(brand: string | null, body: RequestBody): Promise<SendResult> {
	if (USE_MOCK) { if (mockOff('block', body.holdToken ?? null)) throw { kind: 'off' } satisfies SendError; return mockSend(body); }
	let res: Response;
	try {
		res = await call(`/api/public/transfer/requests${brandQ(brand)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	} catch {
		throw { kind: 'failed' } satisfies SendError;
	}
	const b = await json(res);
	if (res.ok && typeof b?.reference === 'string') {
		const p = b.payment as SendResult['payment'] | undefined;
		return { reference: b.reference, returnReference: typeof b.returnReference === 'string' ? b.returnReference : null, payment: p && (typeof p.checkoutUrl === 'string' || typeof p.clientSecret === 'string') ? p : null };
	}
	if (res.status === 429) {
		const header = Number(res.headers.get('Retry-After'));
		const extra = Number(b?.retryAfterSeconds);
		throw { kind: 'rateLimited', retryAfterSeconds: extra > 0 ? extra : header > 0 ? header : null } satisfies SendError;
	}
	if (isOff(res, b) || b?.error === 'transfer_form_off') { offNow(b, 'block'); throw { kind: 'off' } satisfies SendError; }
	if (b?.error === 'payment_unavailable') throw { kind: 'paymentUnavailable' } satisfies SendError;
	if (res.status === 409 && b?.error === 'hold_expired') throw { kind: 'holdExpired' } satisfies SendError;
	if (res.status === 409 && b?.error === 'hold_mismatch') throw { kind: 'holdMismatch' } satisfies SendError;
	// Batch 17: the promo code no longer works (the server checks it again).
	if (b?.error === 'promo_invalid') throw { kind: 'promo', error: promoError(b, body.promoCode ?? '', body.email) } satisfies SendError;
	if (res.status === 400) throw { kind: 'validation', reasons: reasonsOf(b) } satisfies SendError;
	throw { kind: 'failed' } satisfies SendError;
}

/** The booking's status, for the "Booked" page (waits for Stripe's webhook). Throws on any failure. */
export async function getPaymentStatus(reference: string): Promise<PaymentState> {
	if (USE_MOCK) return mockPaymentStatus(reference);
	const res = await call(`/api/public/payments/status?reference=${encodeURIComponent(reference)}`);
	const b = await json(res);
	if (!res.ok || !b) throw new Error(`status ${res.status}`);
	return b as unknown as PaymentState;
}

/** The client came back from Stripe with "cancel": free the held booking now. True when it was cancelled. */
export async function cancelPayment(reference: string, token: string): Promise<boolean> {
	if (USE_MOCK) return mockCancelPayment(reference, token);
	try {
		const res = await call('/api/public/payments/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reference, token }) });
		return res.ok;
	} catch {
		return false;
	}
}

export const isSendError = (e: unknown): e is SendError => typeof e === 'object' && e !== null && 'kind' in e;

/** Batch 17: the server's reason a code doesn't work ({error: reason} or {error: "promo_invalid", reason}). */
export function promoError(b: Record<string, unknown> | null, code: string, email?: string | null): PromoError {
	const REASONS = ['unknown', 'inactive', 'not_started', 'expired', 'used_up', 'not_for_this_trip', 'minimum_not_reached', 'already_used'] as const;
	const raw = String(b?.error === 'promo_invalid' ? b?.reason : b?.error ?? '');
	const reason = (REASONS as readonly string[]).includes(raw) ? (raw as PromoError['reason']) : raw ? 'unknown' : 'failed';
	const min = Number(b?.min ?? b?.minimum ?? b?.minOrderTotal);
	// Final API (23 Dec): {reason, min?}; validUntil / validFrom when Backend adds them.
	const until = typeof (b?.validUntil ?? b?.until) === 'string' ? String(b?.validUntil ?? b?.until) : null;
	const from = typeof (b?.validFrom ?? b?.from) === 'string' ? String(b?.validFrom ?? b?.from) : null;
	const appliesTo = typeof b?.appliesTo === 'string' ? String(b.appliesTo).slice(0, 80) : null;
	return { reason, code: String(b?.code ?? code).toUpperCase(), min: Number.isFinite(min) && min > 0 ? min : null, until, from, appliesTo, email: email ?? null };
}

/** Batch 17: POST /api/public/promo/check?brand=… (kind "transfer") → the promo or why it doesn't work. */
export async function checkPromo(brand: string | null, body: PromoCheck): Promise<{ ok: true; promo: Promo } | { ok: false; error: PromoError }> {
	if (USE_MOCK) { if (mockOff('side', body.holdToken ?? null)) return { ok: false, error: { reason: 'failed', code: body.code } }; return mockCheckPromo(body); }
	let res: Response;
	try {
		res = await call(`/api/public/promo/check${brandQ(brand)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	} catch {
		return { ok: false, error: { reason: 'failed', code: body.code } };
	}
	const b = await json(res);
	if (res.ok && b && (b.type === 'percent' || b.type === 'fixed') && Number(b.value) > 0) return { ok: true, promo: { code: String(b.code ?? body.code).toUpperCase(), type: b.type, value: Number(b.value), ...(Number.isFinite(Number(b.discount)) ? { discount: Number(b.discount), forTotal: body.total } : {}) } };
	if (isOff(res, b)) { offNow(b, 'side'); return { ok: false, error: { reason: 'failed', code: body.code } }; }
	if (res.status === 429) return { ok: false, error: { reason: 'too_many', code: body.code } };
	if (res.status === 409 || res.status === 400 || res.status === 404) return { ok: false, error: promoError(b, body.code, body.email) };
	return { ok: false, error: { reason: 'failed', code: body.code } };
}

// ---- Owner, 26 Dec: the hold on the last step (design/transfer-hold-pay/contract.md), as the booking form's. ----

const body0 = (res: Response) => res.json().catch(() => null) as Promise<Record<string, unknown> | null>;

/** POST /api/public/transfer/holds?brand=…: holds the car, the price, the trip and the promo. Throws a HoldError. */
export async function createHold(brand: string, body: HoldBody): Promise<Hold> {
	if (USE_MOCK) { if (mockOff('block')) throw { kind: 'off' } satisfies HoldError; return mockCreateHold(body); }
	let res: Response;
	try {
		res = await call(`/api/public/transfer/holds${brandQ(brand || null)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	} catch {
		throw { kind: 'failed' } satisfies HoldError;
	}
	const b = await body0(res);
	if (res.ok) {
		const token = typeof b?.token === 'string' ? b.token : '';
		const exp = typeof b?.expiresAt === 'string' ? b.expiresAt : '';
		if (!token || !Number.isFinite(Date.parse(exp))) throw { kind: 'failed' } satisfies HoldError;
		const now = typeof b?.serverNow === 'string' && Number.isFinite(Date.parse(b.serverNow)) ? b.serverNow : new Date().toISOString();
		const mins = typeof b?.holdMinutes === 'number' && b.holdMinutes > 0 ? b.holdMinutes : 15;
		const pt = (b?.price as { total?: unknown } | undefined)?.total;
		const total = typeof pt === 'number' ? pt : null;
		return { token, expiresAt: exp, serverNow: now, holdMinutes: mins, seatsLeft: null, total };
	}
	if (isOff(res, b)) { offNow(b, 'block'); throw { kind: 'off' } satisfies HoldError; }
	if (res.status === 429 && String(b?.error ?? '') === 'too_many_holds') throw { kind: 'tooMany' } satisfies HoldError;
	// A 400 with reasons (e.g. flight "required", vehicle "too_few_people"): said where it belongs, not as "failed".
	if (res.status === 400 && b?.reasons && typeof b.reasons === 'object') throw { kind: 'validation', reasons: b.reasons as Reasons } satisfies HoldError;
	throw { kind: 'failed' } satisfies HoldError;
}
/** GET /api/public/transfer/holds/{token} (when the countdown reaches 0). Throws on any failure. */
export async function getHold(token: string): Promise<{ status: string; expiresAt: string; serverNow: string }> {
	if (USE_MOCK) return mockGetHold(token);
	const res = await call(`/api/public/transfer/holds/${encodeURIComponent(token)}`);
	const b = await body0(res);
	if (!res.ok || !b) throw new Error(`hold ${res.status}`);
	return { status: String(b.status ?? ''), expiresAt: String(b.expiresAt ?? ''), serverNow: String(b.serverNow ?? new Date().toISOString()) };
}
/** Frees a hold (leaving the page: sendBeacon, so it still goes out while the page closes). */
export function releaseHold(token: string): void {
	if (USE_MOCK) { mockReleaseHold(token); return; }
	const url = `${API}/api/public/transfer/holds/${encodeURIComponent(token)}/release`;
	try {
		if (!navigator.sendBeacon?.(url)) void fetch(url, { method: 'POST', credentials: 'omit', keepalive: true });
	} catch { /* the hold ends on its own */ }
}
