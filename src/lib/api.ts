// The back-office calls (design/transfer-form/api-contract.md):
//   GET  /api/public/transfer/settings?brand=…
//   POST /api/public/transfer/quote?brand=…
//   POST /api/public/transfer/requests?brand=…
// Local dev without a back office: PUBLIC_USE_MOCK=true uses src/lib/mock.ts (a production build never does).
import { mockCancelPayment, mockCheckPromo, mockPaymentStatus, mockQuote, mockProduct, mockSend, mockSettings, mockZoneCheck } from './mock';
import type { LoadResult, PaymentState, Promo, PromoCheck, PromoError, QuoteBody, QuoteResult, Reasons, RequestBody, SendError, SendResult, TransferProduct, ZoneAnswer } from './types';

export const USE_MOCK = import.meta.env.DEV && import.meta.env.PUBLIC_USE_MOCK === 'true';
// Empty (the default): same-origin /api, which vercel.json rewrites to api.atlaswings.ma (no CORS needed).
const API = (import.meta.env.PUBLIC_BACKOFFICE_API_URL ?? '').replace(/\/$/, '');
const TIMEOUT_MS = 15000;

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

/** The form's settings, or why it can't show (off / unknown brand / error). */
export async function getSettings(brand: string | null): Promise<LoadResult> {
	if (USE_MOCK) return mockSettings(brand);
	try {
		const res = await call(`/api/public/transfer/settings${brandQ(brand)}`);
		const b = await json(res);
		if (res.ok && b) return { status: 'ok', settings: b as never };
		const code = String(b?.error ?? '');
		if (code === 'transfer_form_off') return { status: 'off', message: String(b?.message ?? '') };
		if (code.startsWith('brand')) return { status: 'inactive' };
		return { status: 'error' };
	} catch {
		return { status: 'error' };
	}
}

/** Prices for every offered car (saves nothing). 400 → the field reasons. Throws on a network/server failure. */
export async function getQuote(brand: string | null, body: QuoteBody): Promise<QuoteResult> {
	if (USE_MOCK) return mockQuote(body);
	const res = await call(`/api/public/transfer/quote${brandQ(brand)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	const b = await json(res);
	if (res.ok && b) return { ok: true, quote: b as never };
	if (res.status === 400) return { ok: false, reasons: reasonsOf(b) };
	throw new Error(`quote ${res.status}`);
}

/** The transfer product of the link (?p=slug): GET /api/public/transfer/products/{slug} (planned, backend-contract §6).
 *  null = not found / not published / not built yet: the form then works as today, without a product. */
export async function getProduct(brand: string | null, slug: string): Promise<TransferProduct | null> {
	if (USE_MOCK) return mockProduct(slug);
	try {
		const res = await call(`/api/public/transfer/products/${encodeURIComponent(slug)}${brandQ(brand)}`);
		const b = await json(res);
		return res.ok && b && typeof b.kind === 'string' ? ({ ...b, slug } as unknown as TransferProduct) : null;
	} catch {
		return null;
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
	if (USE_MOCK) return mockSend(body);
	let res: Response;
	try {
		res = await call(`/api/public/transfer/requests${brandQ(brand)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	} catch {
		throw { kind: 'failed' } satisfies SendError;
	}
	const b = await json(res);
	if (res.ok && typeof b?.reference === 'string') {
		const p = b.payment as SendResult['payment'] | undefined;
		return { reference: b.reference, returnReference: typeof b.returnReference === 'string' ? b.returnReference : null, payment: p && typeof p.checkoutUrl === 'string' ? p : null };
	}
	if (res.status === 429) {
		const header = Number(res.headers.get('Retry-After'));
		const extra = Number(b?.retryAfterSeconds);
		throw { kind: 'rateLimited', retryAfterSeconds: extra > 0 ? extra : header > 0 ? header : null } satisfies SendError;
	}
	if (b?.error === 'transfer_form_off') throw { kind: 'off', message: String(b.message ?? '') } satisfies SendError;
	if (b?.error === 'payment_unavailable') throw { kind: 'paymentUnavailable' } satisfies SendError;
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
	if (USE_MOCK) return mockCheckPromo(body);
	let res: Response;
	try {
		res = await call(`/api/public/promo/check${brandQ(brand)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	} catch {
		return { ok: false, error: { reason: 'failed', code: body.code } };
	}
	const b = await json(res);
	if (res.ok && b && (b.type === 'percent' || b.type === 'fixed') && Number(b.value) > 0) return { ok: true, promo: { code: String(b.code ?? body.code).toUpperCase(), type: b.type, value: Number(b.value), ...(Number.isFinite(Number(b.discount)) ? { discount: Number(b.discount), forTotal: body.total } : {}) } };
	if (res.status === 429) return { ok: false, error: { reason: 'too_many', code: body.code } };
	if (res.status === 409 || res.status === 400 || res.status === 404) return { ok: false, error: promoError(b, body.code, body.email) };
	return { ok: false, error: { reason: 'failed', code: body.code } };
}
