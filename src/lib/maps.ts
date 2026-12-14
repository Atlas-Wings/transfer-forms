// Maps (SPEC §5.1: Google Maps). The browser key comes from PUBLIC_GOOGLE_MAPS_KEY (set on Vercel by the owner,
// never in git). Without a key (dev), the address is plain text and the client drops a pin on an OpenStreetMap
// (Leaflet) map, so the form still works. Distances and prices always come from the server's quote.

/* eslint-disable @typescript-eslint/no-explicit-any */
export const GOOGLE_KEY: string = import.meta.env.PUBLIC_GOOGLE_MAPS_KEY ?? '';
export const HAS_GOOGLE = GOOGLE_KEY.length > 0;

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
	if (!HAS_GOOGLE) return Promise.reject(new Error('no key'));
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
	if (!HAS_GOOGLE || q.length < 2) return [];
	const g = await loadGoogle();
	const req: any = { input: q, includedRegionCodes: ['ma'] };
	if (near) req.locationBias = { center: { lat: near.lat, lng: near.lng }, radius: Math.min(50000, near.radiusKm * 1000) };
	const { suggestions } = await g.maps.places.AutocompleteSuggestion.fetchAutocompleteSuggestions(req);
	return (suggestions ?? [])
		.map((s: any) => s.placePrediction)
		.filter(Boolean)
		.slice(0, 6)
		.map((p: any) => ({ id: p.placeId, name: p.mainText?.text ?? p.text?.text ?? '', sub: p.secondaryText?.text ?? '', kind: kindOf(p.types), raw: p }));
}

/** The pin of a Google suggestion. */
export async function resolvePlace(s: Suggestion): Promise<Picked | null> {
	if (!HAS_GOOGLE || !s.raw) return null;
	const place = (s.raw as any).toPlace();
	await place.fetchFields({ fields: ['location', 'displayName', 'formattedAddress'] });
	const loc = place.location;
	if (!loc) return null;
	return { label: place.displayName ?? s.name, sub: place.formattedAddress ?? s.sub, lat: loc.lat(), lng: loc.lng(), placeId: s.id };
}
