// Owner, 22 Dec: pay on the form's own page (Stripe Payment Element), no trip to Stripe's checkout page.
// Batch 14 (design/batch-14/onpage-payment-contract.md): the publishable key comes from the API
// (GET /api/public/transfer/settings → payment.publishableKey, design/transfer-hold-pay/contract.md), never from the repo or a build variable.
// Without a key the form keeps the old way (the server's checkoutUrl, Stripe's page). The dev mock has a
// lookalike card form instead (no Stripe at all).
import type { Stripe } from '@stripe/stripe-js';
import { USE_MOCK } from './api';
import type { TransferSettings } from './types';

/** The card fields on the page: the server gave a publishable key (or the dev mock). */
export const onPagePay = (s: TransferSettings | null | undefined): boolean => !!s?.payment?.available && (!!s.payment.publishableKey || USE_MOCK);

const loading = new Map<string, Promise<Stripe | null>>();
/** Stripe.js, loaded once per key, only when the card fields are shown. */
export function getStripe(key: string): Promise<Stripe | null> {
	if (!key) return Promise.resolve(null);
	let p = loading.get(key);
	if (!p) {
		p = import('@stripe/stripe-js').then((m) => m.loadStripe(key)).catch(() => { loading.delete(key); return null; });
		loading.set(key, p);
	}
	return p;
}
