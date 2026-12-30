// Maps: Google first, OpenStreetMap (Leaflet) as the fallback (owner, 30 Dec: "use Google instead, keeping OpenStreetMap
// as the fallback when the Google API runs out of credit"). Shared with the booking form: keep this file free of
// form-only code (no texts, no form state); it only needs PUBLIC_BACKOFFICE_API_URL and React.
//
// The key, asked only when a map or an address search needs it (never at page load):
//   1. GET {API}/api/public/keys → mapsBrowserKey (set in the hub, never in git);
//   2. the server answered without one → PUBLIC_GOOGLE_MAPS_KEY (build time, optional);
//   3. no key, or the server failed or took longer than 3 s → OpenStreetMap.
// Google is dropped for the rest of the visit (this tab) when: the script fails or never calls back (10 s),
// gm_authFailure (bad or blocked key), Google's own error box shows in a map (quota, billing, referrer: watchGoogleErrors),
// or Places answers with a quota / denied error. What the client typed stays; only the map and the search change.
// Cost (Places API New): one AutocompleteSessionToken per search, a pause while typing, at least 3 letters, and the
// place details ask only location + formattedAddress (Essentials; displayName would make it a Pro call). The name
// comes from the suggestion. Never log or store the key.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';

const API = (import.meta.env.PUBLIC_BACKOFFICE_API_URL ?? '').replace(/\/$/, '');
const BUILD_KEY: string = import.meta.env.PUBLIC_GOOGLE_MAPS_KEY ?? '';
const KEY_WAIT_MS = 3000;
const SCRIPT_WAIT_MS = 10000;
/** At least this many letters before a search is sent. */
export const MIN_SEARCH = 3;
/** The pause after the last key before a search is sent (ms). */
export const SEARCH_PAUSE = 350;

/** null = not decided yet (the key is being asked), true = Google, false = OpenStreetMap. */
export type MapsMode = boolean | null;

const OFF_KEY = 'aw_maps_osm';
const offAtStart = () => { try { return sessionStorage.getItem(OFF_KEY) === '1'; } catch { return false; } };
let mode: MapsMode = typeof window !== 'undefined' && offAtStart() ? false : null;
let key = '';
let asking: Promise<boolean> | null = null;
const listeners = new Set<(m: MapsMode) => void>();
const setMode = (m: boolean) => { if (mode === m) return; mode = m; for (const fn of listeners) fn(m); };

/** The current choice: null while the key is asked, then true (Google) or false (OpenStreetMap). */
export const mapsMode = (): MapsMode => mode;
/** True while the form uses Google. */
export const usingGoogle = () => mode === true;
/** Called on every change (decided, or dropped to OpenStreetMap). Returns the unsubscribe. */
export function onMapsChange(fn: (m: MapsMode) => void): () => void {
	listeners.add(fn);
	return () => { listeners.delete(fn); };
}

async function askKey(): Promise<string | null> {
	const ctrl = new AbortController();
	const t = setTimeout(() => ctrl.abort(), KEY_WAIT_MS);
	try {
		const res = await fetch(`${API}/api/public/keys`, { credentials: 'omit', signal: ctrl.signal, headers: { Accept: 'application/json' } });
		if (!res.ok) return null;
		const b = (await res.json().catch(() => null)) as { mapsBrowserKey?: unknown } | null;
		if (!b || typeof b !== 'object') return null;
		const k = typeof b.mapsBrowserKey === 'string' ? b.mapsBrowserKey.trim() : '';
		return k || BUILD_KEY.trim(); // the server answered without a key: the build's key, if any
	} catch {
		return null; // failed or slower than 3 s: OpenStreetMap
	} finally {
		clearTimeout(t);
	}
}

/** Decides once whether this visit uses Google (true) or OpenStreetMap (false). Asks the key the first time only. */
export function mapsReady(): Promise<boolean> {
	if (mode !== null) return Promise.resolve(mode);
	asking ??= askKey().then((k) => {
		if (mode === null) { if (k) { key = k; setMode(true); } else setMode(false); }
		return mode === true;
	});
	return asking;
}

/** Google failed: use OpenStreetMap until the tab is closed. */
export function dropGoogle(why: string) {
	if (mode === false) return;
	try { sessionStorage.setItem(OFF_KEY, '1'); } catch { /* storage blocked: this page only */ }
	console.warn(`[maps] Google Maps off (${why}): using OpenStreetMap`);
	setMode(false);
}

/** Quota / key answers that won't get better by trying again. */
const FATAL = /OVER_QUERY_LIMIT|OVER_DAILY_LIMIT|RESOURCE_EXHAUSTED|REQUEST_DENIED|PERMISSION_DENIED|quota|ApiNotActivated|InvalidKey|RefererNotAllowed|BillingNotEnabled/i;
const fatal = (e: unknown) => FATAL.test(String((e as { code?: unknown })?.code ?? '') + ' ' + String((e as { message?: unknown })?.message ?? e));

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
/** Loads the Google Maps JS API once (places). Rejects, and drops Google, on a script error or no callback in 10 s. */
export async function loadGoogle(): Promise<any> {
	if (!(await mapsReady())) throw new Error('google off');
	const w = window as any;
	if (w.google?.maps?.places) return w.google;
	// Google calls this on a bad or blocked key (and shows its grey error page in the map).
	w.gm_authFailure = () => dropGoogle('auth failure');
	loading ??= new Promise((resolve, reject) => {
		const cb = `__awMaps${Date.now()}`;
		const fail = (why: string) => { clearTimeout(timer); loading = null; dropGoogle(why); reject(new Error(why)); };
		const timer = setTimeout(() => fail('script did not answer'), SCRIPT_WAIT_MS);
		w[cb] = () => { clearTimeout(timer); if (mode === false) { reject(new Error('google off')); return; } resolve(w.google); };
		const s = document.createElement('script');
		s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&libraries=places&v=weekly&loading=async&callback=${cb}`;
		s.async = true;
		s.onerror = () => fail('script did not load');
		document.head.appendChild(s);
	});
	return loading;
}

/** Watches a Google map's element for Google's own error box (quota, billing, referrer: Google does not call
 *  gm_authFailure for those). Returns the stop function. */
export function watchGoogleErrors(el: HTMLElement): () => void {
	const check = () => { if (el.querySelector('.gm-err-container, .gm-err-content, .gm-err-message')) { stop(); dropGoogle('error box in the map'); } };
	const mo = new MutationObserver(check);
	const stop = () => mo.disconnect();
	mo.observe(el, { childList: true, subtree: true });
	check();
	return stop;
}

const kindOf = (types: string[] = []): Suggestion['kind'] =>
	types.includes('lodging') ? 'hotel' : types.some((t) => t === 'route' || t === 'street_address') ? 'street' : types.includes('premise') ? 'house' : 'place';

// One session per search: from the first letters to the pick (Google bills the suggestions and the pick as one).
let token: any = null;
/** A new search starts (the field opens): the next suggestions start a new session. */
export function newSearch() { token = null; }

/** Address search (hotels, riads, streets) near the service area. Empty on OpenStreetMap or under 3 letters. */
export async function searchPlaces(query: string, near: { lat: number; lng: number; radiusKm: number } | null): Promise<Suggestion[]> {
	const q = query.trim();
	if (mode === false || q.length < MIN_SEARCH) return [];
	const g = await loadGoogle();
	token ??= new g.maps.places.AutocompleteSessionToken();
	const req: any = { input: q, includedRegionCodes: ['ma'], sessionToken: token };
	if (near) req.locationBias = { center: { lat: near.lat, lng: near.lng }, radius: Math.min(50000, near.radiusKm * 1000) };
	let suggestions: any[];
	try {
		({ suggestions } = await g.maps.places.AutocompleteSuggestion.fetchAutocompleteSuggestions(req));
	} catch (e) {
		if (fatal(e)) dropGoogle('places quota or key');
		throw e;
	}
	if (mapsMode() === false) return []; // dropped while waiting: never show Google results on the OpenStreetMap map
	return (suggestions ?? [])
		.map((s: any) => s.placePrediction)
		.filter(Boolean)
		.slice(0, 6)
		.map((p: any) => ({ id: p.placeId, name: p.mainText?.text ?? p.text?.text ?? '', sub: p.secondaryText?.text ?? '', kind: kindOf(p.types), raw: p }));
}

/** The pin of a Google suggestion: location + address only (the name is the suggestion's). Ends the search session. */
export async function resolvePlace(s: Suggestion): Promise<Picked | null> {
	if (mode !== true || !s.raw) return null;
	const place = (s.raw as any).toPlace();
	try {
		await place.fetchFields({ fields: ['location', 'formattedAddress'] });
	} catch (e) {
		if (fatal(e)) dropGoogle('place details quota or key');
		throw e;
	} finally {
		token = null;
	}
	const loc = place.location;
	if (!loc || mapsMode() !== true) return null; // dropped while waiting
	return { label: s.name, sub: place.formattedAddress ?? s.sub, lat: loc.lat(), lng: loc.lng(), placeId: s.id };
}

/** React: null while deciding, then true (Google) or false (OpenStreetMap; also after a drop). `ask` = this view
 *  needs a map or a search now (asks the key once). */
export function useMapsMode(ask = true): MapsMode {
	const [m, setM] = useState<MapsMode>(mode);
	useEffect(() => { setM(mode); const off = onMapsChange(setM); if (ask) void mapsReady(); return off; }, [ask]);
	return m;
}
