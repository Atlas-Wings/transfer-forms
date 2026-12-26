// Arrival params, as on book.atlaswings.ma: ?aw_brand=…&utm_*=…&aw_ch=…
// Brand and channel are kept for 30 days (first-party localStorage). Owner, 26 Dec: the brand STAYS in the address (put
// back from this visit when the link had none) next to ?p=, so a copied address opens the same transfer on any device;
// only the channel (utm_*, aw_ch) is removed.
import type { Channel } from './types';

const KEY = 'aw_transfer_arrival';
const TTL_DAYS = 30;
const CHANNEL_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'aw_ch'] as const;
/** Removed from the address once read (not needed to open the form). */
const DROP_KEYS = [...CHANNEL_KEYS];

interface Saved {
	brand: string | null;
	channel: Channel;
	expires: number;
}
export interface Arrival {
	brand: string | null;
	channel: Channel;
}

function read(): Saved | null {
	try {
		const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
		return s && s.expires > Date.now() ? s : null;
	} catch {
		return null;
	}
}

export function captureArrival(): Arrival {
	const url = new URL(location.href);
	const p = url.searchParams;
	const saved = read();
	const newBrand = p.get('aw_brand');
	const newChannel: Channel = {};
	for (const k of CHANNEL_KEYS) {
		const v = p.get(k);
		if (v) newChannel[k] = v.slice(0, 200);
	}
	const hasNewChannel = Object.keys(newChannel).length > 0;
	// No aw_brand in the link (or saved): PUBLIC_BRAND_ID (empty = the server answers brand_required).
	const brand = newBrand ?? saved?.brand ?? (import.meta.env.PUBLIC_BRAND_ID || null);
	const channel: Channel = hasNewChannel ? { ...newChannel, firstSeenAt: new Date().toISOString() } : saved?.channel ?? {};
	if (newBrand || hasNewChannel) {
		try {
			localStorage.setItem(KEY, JSON.stringify({ brand, channel, expires: Date.now() + TTL_DAYS * 864e5 } satisfies Saved));
		} catch {
			/* storage blocked: the values still work for this visit */
		}
	}
	let changed = false;
	for (const k of DROP_KEYS) if (p.has(k)) { p.delete(k); changed = true; }
	// The brand of this visit (not the site's default, which needs no parameter) goes back in the address.
	const own = newBrand ?? saved?.brand ?? null;
	if (own && !p.has('aw_brand')) { p.set('aw_brand', own); changed = true; }
	if (changed) history.replaceState(history.state, '', url.pathname + (p.toString() ? `?${p}` : '') + url.hash);
	return { brand, channel };
}
