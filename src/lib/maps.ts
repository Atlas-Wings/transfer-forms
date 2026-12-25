// Maps (SPEC §5.1: Google Maps). The browser key comes from PUBLIC_GOOGLE_MAPS_KEY (set on Vercel by the owner,
// never in git). Without a key (dev), the address is plain text and the client drops a pin on an OpenStreetMap
// (Leaflet) map, so the form still works. Distances and prices always come from the server's quote.
// Runtime fallback: when Google fails (the script does not load, gm_authFailure = bad or blocked key, or a quota /
// denied answer from Places), the form switches to OpenStreetMap for the rest of the visit (this tab). What the
// client typed stays: only the map and the address search change.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
export const GOOGLE_KEY: string = import.meta.env.PUBLIC_GOOGLE_MAPS_KEY ?? '';
export const HAS_GOOGLE = GOOGLE_KEY.length > 0;

const OFF_KEY = 'aw_maps_osm';
const offAtStart = () => { try { return sessionStorage.getItem(OFF_KEY) === '1'; } catch { return false; } };
let googleOn = HAS_GOOGLE && (typeof window === 'undefined' || !offAtStart());
const listeners = new Set<(on: boolean) => void>();
/** True while the form uses Google (a key is set and Google has not failed in this visit). */
export const usingGoogle = () => googleOn;
/** Called on every switch to OpenStreetMap. Returns the unsubscribe. */
export function onMapsChange(fn: (on: boolean) => void): () => void {
	listeners.add(fn);
	return () => { listeners.delete(fn); };
}
/** Google failed: use OpenStreetMap until the tab is closed. */
export function dropGoogle(why: string) {
	if (!googleOn) return;
	googleOn = false;
	try { sessionStorage.setItem(OFF_KEY, '1'); } catch { /* storage blocked: this page only */ }
	console.warn(`[maps] Google Maps off (${why}): using OpenStreetMap`);
	for (const fn of listeners) fn(false);
}
/** Quota / key answers that won't get better by trying again. */
const FATAL = /OVER_QUERY_LIMIT|OVER_DAILY_LIMIT|RESOURCE_EXHAUSTED|REQUEST_DENIED|PERMISSION_DENIED|quota|ApiNotActivated|InvalidKey|RefererNotAllowed|BillingNotEnabled/i;
const fatal = (e: unknown) => FATAL.test(String((e as { code?: unknown })?.code ?? '') + ' ' + String((e as { message?: unknown })?.message ?? e));
if (typeof window !== 'undefined' && HAS_GOOGLE) {
	// Google calls this on a bad, blocked or over-quota key (the map then shows its grey error page).
	(window as any).gm_authFailure = () => dropGoogle('auth failure');
}

export interface Suggestion {
	id: string;
	name: string;
	sub: string;
	/** hotel | riad | street | place (for the icon) */
	kind: 'hotel' | 'house' | 'street' | 'place';
	raw?: unknown;
}
export interface Picked {
	label: string;
	sub: string;
	lat: number;
	lng: number;
	placeId?: string;
}

let loading: Promise<any> | null = null;
/** Loads the Google Maps JS API once (places + marker). */
export function loadGoogle(): Promise<any> {
	if (!googleOn) return Promise.reject(new Error('google off'));
	const w = window as any;
	if (w.google?.maps?.places) return Promise.resolve(w.google);
	loading ??= new Promise((resolve, reject) => {
		const cb = `__awMaps${Date.now()}`;
		w[cb] = () => resolve(w.google);
		const s = document.createElement('script');
		s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_KEY)}&libraries=places&v=weekly&loading=async&callback=${cb}`;
		s.async = true;
		s.onerror = () => {
			loading = null;
			dropGoogle('script did not load');
			reject(new Error('google maps failed'));
		};
		document.head.appendChild(s);
	});
	return loading;
}

const kindOf = (types: string[] = []): Suggestion['kind'] =>
	types.includes('lodging') ? 'hotel' : types.some((t) => t === 'route' || t === 'street_address') ? 'street' : types.includes('premise') ? 'house' : 'place';

/** Address search (hotels, riads, streets) near the service area. Empty without a Google key. */
export async function searchPlaces(query: string, near: { lat: number; lng: number; radiusKm: number } | null): Promise<Suggestion[]> {
	const q = query.trim();
	if (!googleOn || q.length < 2) return [];
	const g = await loadGoogle();
	const req: any = { input: q, includedRegionCodes: ['ma'] };
	if (near) req.locationBias = { center: { lat: near.lat, lng: near.lng }, radius: Math.min(50000, near.radiusKm * 1000) };
	let suggestions: any[];
	try {
		({ suggestions } = await g.maps.places.AutocompleteSuggestion.fetchAutocompleteSuggestions(req));
	} catch (e) {
		if (fatal(e)) dropGoogle('places quota or key');
		throw e;
	}
	return (suggestions ?? [])
		.map((s: any) => s.placePrediction)
		.filter(Boolean)
		.slice(0, 6)
		.map((p: any) => ({ id: p.placeId, name: p.mainText?.text ?? p.text?.text ?? '', sub: p.secondaryText?.text ?? '', kind: kindOf(p.types), raw: p }));
}

/** The pin of a Google suggestion. */
export async function resolvePlace(s: Suggestion): Promise<Picked | null> {
	if (!googleOn || !s.raw) return null;
	const place = (s.raw as any).toPlace();
	try {
		await place.fetchFields({ fields: ['location', 'displayName', 'formattedAddress'] });
	} catch (e) {
		if (fatal(e)) dropGoogle('place details quota or key');
		throw e;
	}
	const loc = place.location;
	if (!loc) return null;
	return { label: place.displayName ?? s.name, sub: place.formattedAddress ?? s.sub, lat: loc.lat(), lng: loc.lng(), placeId: s.id };
}

/** React: true while Google is used; turns false (once) when the form falls back to OpenStreetMap. */
export function useGoogle(): boolean {
	const [on, setOn] = useState(googleOn);
	useEffect(() => { setOn(googleOn); return onMapsChange(setOn); }, []);
	return on;
}
